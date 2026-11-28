import { describe, expect, it } from 'vitest'
import { FitDB, SYNCED_TABLES, ensureSeed } from '../src/db/db'
import { DEVICE_ONLY } from '../src/state/settings'
import {
  CHUNK_CHARS, MAX_CHUNKS, SyncDataError, changedRows, decodeSnapshot, dedupeUnique, differs, emptySnapshot, encodeSnapshot, importKey,
  isSyncableSetting, mergeRows, mergeSettings, mergeSnapshots, newKeyString, nextRev, pickRow, revConflict, sanitizeSnapshot, splitChunks,
  stable, stampSettings, type Row, type Snapshot,
} from '../src/sync/core'
import {
  LOCAL_SETTINGS, buildSnapshot, clearSyncedData, cryptoContext, markOwnTransaction, mergeIntoLocal, readMeta, syncOnce, syncableSetting,
  watchLocalChanges, type Remote, type RemoteHead, type Session,
} from '../src/sync/local'

const row = (id: number, mt: number, extra: Record<string, unknown> = {}): Row => ({ id, mt, ...extra })
const snap = (tables: Snapshot['tables'] = {}, settings: Snapshot['settings'] = {}): Snapshot => ({ v: 1, tables, settings })

describe('merge: rows', () => {
  it('the newer edit wins', () => {
    const old = row(1, 100, { ml: 250 })
    const edit = row(1, 200, { ml: 500 })
    expect(mergeRows([old], [edit])).toEqual([edit])
    expect(mergeRows([edit], [old])).toEqual([edit])
  })
  it('a delete wins when it is newer', () => {
    const live = row(1, 100, { ml: 250 })
    const gone = row(1, 200, { ml: 250, del: 1 })
    expect(mergeRows([live], [gone])).toEqual([gone])
    expect(mergeRows([gone], [live])).toEqual([gone])
  })
  it('a delete loses to a newer edit (the row comes back)', () => {
    const gone = row(1, 100, { del: 1 })
    const edit = row(1, 200, { ml: 300 })
    expect(mergeRows([gone], [edit])).toEqual([edit])
    expect(mergeRows([edit], [gone])).toEqual([edit])
  })
  it('keeps tombstones and rows only one side has', () => {
    const a = [row(1, 10), row(2, 20, { del: 1 })]
    const b = [row(3, 30)]
    expect(mergeRows(a, b).map((r) => r.id)).toEqual([1, 2, 3])
    expect(mergeRows(a, b)[1].del).toBe(1)
  })
  it('same time on both sides: every device still picks the same copy', () => {
    const x = row(1, 100, { name: 'Push' })
    const y = row(1, 100, { name: 'Pull' })
    expect(pickRow(x, y)).toBe(pickRow(y, x))
    const dead = row(1, 100, { name: 'Push', del: 1 })
    expect(pickRow(x, dead)).toBe(dead)
    expect(pickRow(dead, x)).toBe(dead)
  })
  it('is idempotent', () => {
    const a = [row(1, 10, { n: 1 }), row(2, 20, { del: 1 })]
    const b = [row(1, 15, { n: 2 }), row(3, 5)]
    const once = mergeRows(a, b)
    expect(mergeRows(once, b)).toEqual(once)
    expect(mergeRows(once, a)).toEqual(once)
    expect(mergeRows(once, once)).toEqual(once)
  })
})

describe('merge: two devices', () => {
  const phone = snap(
    { water: [row(11, 100, { ml: 250 }), row(12, 300, { ml: 500 })], workouts: [row(21, 50, { name: 'Legs' })], steps: [row(31, 100, { day: '2026-11-28', steps: 4000 })] },
    { weightUnit: { v: 'kg', mt: 10 }, restSeconds: { v: 120, mt: 500 } },
  )
  const laptop = snap(
    { water: [row(11, 200, { ml: 250, del: 1 }), row(13, 150, { ml: 330 })], workouts: [row(21, 60, { name: 'Leg day' })], steps: [row(32, 200, { day: '2026-11-28', steps: 9000 })] },
    { weightUnit: { v: 'lb', mt: 20 }, restSeconds: { v: 90, mt: 400 }, stepsGoal: { v: 10000, mt: 5 } },
  )
  const unique = { steps: 'day' }

  it('is commutative: both devices end up identical', () => {
    const a = mergeSnapshots(phone, laptop, unique)
    const b = mergeSnapshots(laptop, phone, unique)
    expect(a).toEqual(b)
    expect(stable(a)).toBe(stable(b))
  })
  it('is idempotent and stable when merged again with either side', () => {
    const m = mergeSnapshots(phone, laptop, unique)
    expect(mergeSnapshots(m, m, unique)).toEqual(m)
    expect(mergeSnapshots(m, phone, unique)).toEqual(m)
    expect(mergeSnapshots(laptop, m, unique)).toEqual(m)
    expect(differs(m, mergeSnapshots(m, phone, unique))).toBe(false)
  })
  it('takes the right copy of everything', () => {
    const m = mergeSnapshots(phone, laptop, unique)
    expect(m.tables.water).toEqual([row(11, 200, { ml: 250, del: 1 }), row(12, 300, { ml: 500 }), row(13, 150, { ml: 330 })])
    expect(m.tables.workouts[0].name).toBe('Leg day')
    expect(m.settings).toEqual({ weightUnit: { v: 'lb', mt: 20 }, restSeconds: { v: 120, mt: 500 }, stepsGoal: { v: 10000, mt: 5 } })
  })
  it('one steps row per day survives; the other becomes a bare tombstone', () => {
    const m = mergeSnapshots(phone, laptop, unique)
    expect(m.tables.steps).toEqual([{ id: 31, mt: 100, del: 1 }, row(32, 200, { day: '2026-11-28', steps: 9000 })])
    expect(dedupeUnique(m.tables.steps, 'day')).toEqual(m.tables.steps)
  })
  it('three devices agree whatever the order', () => {
    const watch = snap({ water: [row(12, 400, { ml: 750 })], steps: [row(33, 150, { day: '2026-11-28', steps: 7000 })] }, { restSeconds: { v: 60, mt: 600 } })
    const m = (x: Snapshot, y: Snapshot) => mergeSnapshots(x, y, unique)
    const abc = m(m(phone, laptop), watch)
    expect(m(phone, m(laptop, watch))).toEqual(abc)
    expect(m(m(watch, phone), laptop)).toEqual(abc)
    expect(abc.tables.steps.filter((r) => !r.del).map((r) => r.id)).toEqual([32])
  })
  it('knows what has to be written and whether an upload is needed', () => {
    const m = mergeSnapshots(phone, laptop, unique)
    expect(changedRows(phone.tables.water, m.tables.water).map((r) => r.id)).toEqual([11, 13])
    expect(differs(phone, m)).toBe(true)
    expect(differs(m, m)).toBe(false)
    expect(differs(emptySnapshot(), emptySnapshot())).toBe(false)
  })
})

describe('settings', () => {
  it('last writer wins per key, with a fixed tie-break', () => {
    const a = { goal: { v: 'muscle', mt: 5 }, glassMl: { v: 250, mt: 9 } }
    const b = { goal: { v: 'lose', mt: 7 }, glassMl: { v: 300, mt: 9 } }
    expect(mergeSettings(a, b)).toEqual(mergeSettings(b, a))
    expect(mergeSettings(a, b).goal.v).toBe('lose')
  })
  it('device-only settings, the PIN and seen badges never leave', () => {
    for (const k of [...DEVICE_ONLY, 'pin', 'badgesSeen', 'sync.meta', 'sync.settingsMt']) expect(syncableSetting(k)).toBe(false)
    for (const k of ['weightUnit', 'goals', 'restSeconds', 'weeklyTarget', 'waterGoalMl']) expect(syncableSetting(k)).toBe(true)
    const rows = [
      { key: 'theme', value: 'light' }, { key: 'palette', value: 'ocean' }, { key: 'style', value: 'solid' }, { key: 'haptics', value: false },
      { key: 'hideNumbers', value: true }, { key: 'pin', value: { salt: 's', hash: 'h' } }, { key: 'badgesSeen', value: ['first'] },
      { key: 'sync.meta', value: { owner: 'u' } }, { key: 'weightUnit', value: 'lb' },
    ]
    const { settings, stamps } = stampSettings(rows, {}, 1000, LOCAL_SETTINGS)
    expect(Object.keys(settings)).toEqual(['weightUnit'])
    expect(Object.keys(stamps)).toEqual(['weightUnit'])
  })
  it('device-only settings sent by another device are thrown away', () => {
    const hostile = { v: 1, tables: {}, settings: { pin: { v: null, mt: 9e15 }, theme: { v: 'light', mt: 9e15 }, 'sync.meta': { v: {}, mt: 9e15 }, glassMl: { v: 300, mt: 5 } } }
    expect(Object.keys(sanitizeSnapshot(hostile, SYNCED_TABLES, LOCAL_SETTINGS).settings)).toEqual(['glassMl'])
  })
  it('stamps a setting only when its value changes', () => {
    const first = stampSettings([{ key: 'glassMl', value: 250 }], {}, 1000, LOCAL_SETTINGS)
    expect(first.settings.glassMl.mt).toBe(1000)
    const same = stampSettings([{ key: 'glassMl', value: 250 }], first.stamps, 2000, LOCAL_SETTINGS)
    expect(same.settings.glassMl.mt).toBe(1000)
    const changed = stampSettings([{ key: 'glassMl', value: 300 }], first.stamps, 3000, LOCAL_SETTINGS)
    expect(changed.settings.glassMl.mt).toBe(3000)
    // a clock that went backwards still counts as a newer change
    expect(stampSettings([{ key: 'glassMl', value: 350 }], changed.stamps, 10, LOCAL_SETTINGS).settings.glassMl.mt).toBe(3001)
  })
  it('on a first sync, values this device never synced are the oldest', () => {
    expect(stampSettings([{ key: 'goal', value: 'fit' }], {}, 5000, LOCAL_SETTINGS, true).settings.goal.mt).toBe(0)
  })
  it('isSyncableSetting refuses odd keys', () => {
    expect(isSyncableSetting('', new Set())).toBe(false)
    expect(isSyncableSetting('x'.repeat(65), new Set())).toBe(false)
    expect(isSyncableSetting('weightUnit', new Set(['weightUnit']))).toBe(false)
  })
})

describe('sanitize', () => {
  it('drops unknown tables and malformed rows', () => {
    const raw = {
      v: 1,
      tables: { water: [row(1, 5), { id: 'x', mt: 1 }, { id: 2 }, { id: 3, mt: -1 }, { id: 4, mt: 1, del: 2 }, null, [1], row(1.5, 1)], photos: [row(9, 9)], notices: [row(8, 8)] },
      settings: { glassMl: { v: 300, mt: 5 }, bad: { mt: 5 }, worse: 'nope' },
    }
    const s = sanitizeSnapshot(raw, SYNCED_TABLES, LOCAL_SETTINGS)
    expect(s.tables).toEqual({ water: [row(1, 5)] })
    expect(s.settings).toEqual({ glassMl: { v: 300, mt: 5 } })
  })
  it('refuses a copy from a newer format', () => {
    expect(() => sanitizeSnapshot({ v: 2, tables: {}, settings: {} }, SYNCED_TABLES, LOCAL_SETTINGS)).toThrow(SyncDataError)
    expect(() => sanitizeSnapshot(null, SYNCED_TABLES, LOCAL_SETTINGS)).toThrow(SyncDataError)
  })
})

describe('revisions', () => {
  it('go up by one from nothing', () => {
    expect(nextRev(null)).toBe(1)
    expect(nextRev(undefined)).toBe(1)
    expect(nextRev(7)).toBe(8)
  })
  it('spot an upload we have not merged yet', () => {
    expect(revConflict(null, 0)).toBe(false)
    expect(revConflict(3, 3)).toBe(false)
    expect(revConflict(4, 3)).toBe(true)
    expect(revConflict(null, 3)).toBe(true)
  })
})

describe('encode → decode', () => {
  const big = (): Snapshot => {
    let seed = 42
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
    return snap(
      { sets: Array.from({ length: 4000 }, (_, i) => row(1000 + i, 1 + i, { workoutId: i % 50, exerciseId: i % 170, order: i % 6, kg: Math.round(rnd() * 2000) / 10, reps: Math.ceil(rnd() * 12), done: 1, at: i, note: rnd().toString(36) })) },
      { goals: { v: [{ id: 'g1', emoji: '🏋️', title: 'Squat 140 kg' }], mt: 9 } },
    )
  }

  it('round-trips, with emoji and nested values intact', async () => {
    const key = await importKey(newKeyString())
    const s = snap({ plans: [row(1, 2, { name: 'Push 💪', days: [{ name: 'A', items: [{ exerciseId: 3, sets: 3, reps: 8, rest: 90 }] }] })] }, { goals: { v: [{ t: 'Ünïcödé ✓' }], mt: 4 } })
    const chunks = await encodeSnapshot(s, key, 'ctx')
    expect(chunks).toHaveLength(1)
    expect(chunks[0]).toMatch(/^[A-Za-z0-9+/]+=*$/)
    expect(await decodeSnapshot(chunks, key, 'ctx')).toEqual(s)
  })
  it('never contains readable data', async () => {
    const key = await importKey(newKeyString())
    const chunks = await encodeSnapshot(snap({ workouts: [row(1, 2, { name: 'SECRETWORKOUTNAME' })] }), key)
    expect(atob(chunks.join(''))).not.toContain('SECRETWORKOUTNAME')
  })
  it('is different every time (fresh IV) yet decodes to the same data', async () => {
    const key = await importKey(newKeyString())
    const s = snap({ water: [row(1, 2, { ml: 250 })] })
    const [a, b] = [await encodeSnapshot(s, key), await encodeSnapshot(s, key)]
    expect(a.join('')).not.toBe(b.join(''))
    expect(await decodeSnapshot(b, key)).toEqual(await decodeSnapshot(a, key))
  })
  it('round-trips a large copy split into many chunks', async () => {
    const key = await importKey(newKeyString())
    const s = big()
    const chunks = await encodeSnapshot(s, key, 'ctx', 20_000)
    expect(chunks.length).toBeGreaterThan(3)
    expect(chunks.length).toBeLessThanOrEqual(MAX_CHUNKS)
    expect(chunks.slice(0, -1).every((c) => c.length === 20_000)).toBe(true)
    expect(chunks.every((c) => c.length <= CHUNK_CHARS)).toBe(true)
    expect(await decodeSnapshot(chunks, key, 'ctx')).toEqual(s)
    // years of training still fit in one normal-sized chunk
    expect(await encodeSnapshot(s, key, 'ctx')).toHaveLength(1)
  })
  it('refuses to upload more chunks than the server accepts', async () => {
    const key = await importKey(newKeyString())
    await expect(encodeSnapshot(big(), key, '', 2000)).rejects.toMatchObject({ code: 'too-big' })
  })
  it('splitChunks cuts and joins cleanly', () => {
    expect(splitChunks('abcdefg', 3)).toEqual(['abc', 'def', 'g'])
    expect(splitChunks('abcdef', 3)).toEqual(['abc', 'def'])
    expect(splitChunks('', 3)).toEqual([''])
  })
  it('the wrong key fails to decrypt', async () => {
    const chunks = await encodeSnapshot(snap({ water: [row(1, 2)] }), await importKey(newKeyString()))
    await expect(decodeSnapshot(chunks, await importKey(newKeyString()))).rejects.toMatchObject({ code: 'decrypt' })
  })
  it("another account's copy fails to decrypt even with the same key", async () => {
    const key = await importKey(newKeyString())
    const chunks = await encodeSnapshot(snap({ water: [row(1, 2)] }), key, cryptoContext('alice'))
    await expect(decodeSnapshot(chunks, key, cryptoContext('bob'))).rejects.toMatchObject({ code: 'decrypt' })
  })
  it('a tampered or cut-off copy is refused', async () => {
    const key = await importKey(newKeyString())
    const text = (await encodeSnapshot(big(), key)).join('')
    const flipped = text.slice(0, 100) + (text[100] === 'A' ? 'B' : 'A') + text.slice(101)
    await expect(decodeSnapshot([flipped], key)).rejects.toBeInstanceOf(SyncDataError)
    await expect(decodeSnapshot([text.slice(0, 400)], key)).rejects.toBeInstanceOf(SyncDataError)
    await expect(decodeSnapshot(['AAAA'], key)).rejects.toMatchObject({ code: 'corrupt' })
    await expect(decodeSnapshot(['not base64 !!'], key)).rejects.toMatchObject({ code: 'corrupt' })
  })
  it('keys are 256-bit and random', async () => {
    const [a, b] = [newKeyString(), newKeyString()]
    expect(a).toMatch(/^[A-Za-z0-9+/]{43}=$/)
    expect(a).not.toBe(b)
    await expect(importKey('c2hvcnQ=')).rejects.toBeInstanceOf(SyncDataError)
  })
})

// ───────── whole loop: two devices and a pretend server ─────────
class FakeServer implements Remote {
  current: { head: RemoteHead; chunks: string[] } | null = null
  writes = 0
  reads = 0
  /** runs once just before the next write is checked (to simulate another device getting in first) */
  beforeWrite: (() => Promise<void>) | null = null
  async head() { return this.current ? { ...this.current.head } : null }
  async read(head: RemoteHead) {
    this.reads++
    return this.current && this.current.head.id === head.id ? [...this.current.chunks] : null
  }
  async write(base: RemoteHead | null, chunks: string[]) {
    const hook = this.beforeWrite
    this.beforeWrite = null
    await hook?.()
    const cur = this.current?.head ?? null
    if (revConflict(cur?.rev, base?.rev ?? 0) || (cur?.id ?? null) !== (base?.id ?? null)) return null
    const head = { rev: nextRev(cur?.rev), id: 'u' + ++this.writes, chunks: chunks.length }
    this.current = { head, chunks }
    return { ...head }
  }
}

let n = 0
async function device(server: FakeServer, key: CryptoKey, uid = 'alice') {
  const d = new FitDB('sync-test-' + n++)
  await ensureSeed(d)
  const session: Session = { uid, key, remote: server, cache: null }
  return { d, session, sync: () => syncOnce(d, session) }
}
const liveWater = async (d: FitDB) => (await d.water.toArray()).filter((w) => !w.del).map((w) => w.ml).sort((a, b) => a - b)

describe('sync loop (pull → merge → write local → push)', () => {
  it('moves data between two devices and settles', async () => {
    const server = new FakeServer()
    const key = await importKey(newKeyString())
    const phone = await device(server, key)
    const laptop = await device(server, key)

    await phone.d.water.add({ id: 5_000_001, at: 1, ml: 250, mt: 1000 })
    await phone.d.settings.put({ key: 'weightUnit', value: 'lb' })
    await phone.d.settings.put({ key: 'theme', value: 'light' })
    await phone.d.settings.put({ key: 'pin', value: { salt: 's', hash: 'h' } })
    expect(await phone.sync()).toEqual({ pulled: 0, pushed: true })
    expect(server.current?.head.rev).toBe(1)

    await laptop.d.water.add({ id: 5_000_002, at: 2, ml: 500, mt: 2000 })
    expect(await laptop.sync()).toEqual({ pulled: 2, pushed: true }) // one water row + one setting came in
    expect(await liveWater(laptop.d)).toEqual([250, 500])
    expect((await laptop.d.settings.get('weightUnit'))?.value).toBe('lb')
    expect(await laptop.d.settings.get('theme')).toBeUndefined()
    expect(await laptop.d.settings.get('pin')).toBeUndefined()

    expect(await phone.sync()).toEqual({ pulled: 1, pushed: false })
    expect(await liveWater(phone.d)).toEqual([250, 500])

    // nothing new anywhere → no downloads of the copy, no uploads
    const [writes, reads] = [server.writes, server.reads]
    expect(await phone.sync()).toEqual({ pulled: 0, pushed: false })
    expect(await laptop.sync()).toEqual({ pulled: 0, pushed: false })
    expect([server.writes, server.reads]).toEqual([writes, reads])
    expect((await readMeta(phone.d)).owner).toBe('alice')
    expect((await readMeta(phone.d)).rev).toBe(2)
  })

  it('a delete on one device removes the row on the other; a newer edit brings it back', async () => {
    const server = new FakeServer()
    const key = await importKey(newKeyString())
    const phone = await device(server, key)
    const laptop = await device(server, key)
    await phone.d.water.add({ id: 5_000_010, at: 1, ml: 250, mt: 1000 })
    await phone.sync()
    await laptop.sync()

    await laptop.d.water.update(5_000_010, { del: 1, mt: 2000 })
    await laptop.sync()
    await phone.sync()
    expect(await liveWater(phone.d)).toEqual([])
    expect((await phone.d.water.get(5_000_010))?.del).toBe(1)

    // the phone was offline and edited the row before (mt 1500) → the delete (2000) still wins
    const tablet = await device(server, key)
    await tablet.d.water.add({ id: 5_000_010, at: 1, ml: 999, mt: 1500 })
    await tablet.sync()
    expect(await liveWater(tablet.d)).toEqual([])

    // an edit after the delete brings it back everywhere
    await phone.d.water.put({ id: 5_000_010, at: 1, ml: 300, mt: 3000 })
    await phone.sync()
    await laptop.sync()
    expect(await liveWater(laptop.d)).toEqual([300])
  })

  it('never overwrites an upload it has not seen (revision conflict → merge again)', async () => {
    const server = new FakeServer()
    const key = await importKey(newKeyString())
    const phone = await device(server, key)
    const laptop = await device(server, key)
    await phone.d.water.add({ id: 5_000_020, at: 1, ml: 250, mt: 1000 })
    await laptop.d.water.add({ id: 5_000_021, at: 2, ml: 500, mt: 2000 })

    // the laptop uploads while the phone is between its download and its upload
    server.beforeWrite = async () => { await laptop.sync() }
    const res = await phone.sync()
    expect(res.pushed).toBe(true)
    expect(server.current?.head.rev).toBe(2)
    expect(await liveWater(phone.d)).toEqual([250, 500])
    await laptop.sync()
    expect(await liveWater(laptop.d)).toEqual([250, 500])
  })

  it('built-in exercises stay out until they are changed', async () => {
    const server = new FakeServer()
    const key = await importKey(newKeyString())
    const phone = await device(server, key)
    const laptop = await device(server, key)
    expect((await buildSnapshot(phone.d)).tables.exercises).toEqual([])
    expect(await phone.sync()).toEqual({ pulled: 0, pushed: false })
    expect(server.current).toBeNull()

    await phone.d.exercises.update(1, { fav: 1, mt: 5000 })
    expect((await buildSnapshot(phone.d)).tables.exercises.map((e) => e.id)).toEqual([1])
    await phone.sync()
    await laptop.sync()
    expect((await laptop.d.exercises.get(1))?.fav).toBe(1)
    expect(await laptop.d.exercises.count()).toBe(await phone.d.exercises.count())
  })

  it('the same day of steps logged on two devices does not break the unique index', async () => {
    const server = new FakeServer()
    const key = await importKey(newKeyString())
    const phone = await device(server, key)
    const laptop = await device(server, key)
    await phone.d.steps.add({ id: 5_000_030, day: '2026-11-28', steps: 4000, mt: 1000 })
    await laptop.d.steps.add({ id: 5_000_031, day: '2026-11-28', steps: 9000, mt: 2000 })
    await phone.sync()
    await laptop.sync()
    await phone.sync()
    for (const d of [phone.d, laptop.d]) {
      expect((await d.steps.toArray()).filter((s) => !s.del).map((s) => s.steps)).toEqual([9000])
      expect((await d.steps.where('day').equals('2026-11-28').toArray()).map((s) => s.id)).toEqual([5_000_031])
    }
  })

  it("a new device's onboarding answers don't overwrite the account's settings", async () => {
    const server = new FakeServer()
    const key = await importKey(newKeyString())
    const phone = await device(server, key)
    await phone.d.settings.bulkPut([{ key: 'goal', value: 'strength' }, { key: 'weightUnit', value: 'lb' }])
    await phone.sync()
    await phone.d.settings.put({ key: 'goal', value: 'muscle' })
    await phone.sync()

    const fresh = await device(server, key)
    await fresh.d.settings.bulkPut([{ key: 'goal', value: 'fit' }, { key: 'weightUnit', value: 'kg' }, { key: 'onboarded', value: true }])
    await fresh.sync()
    expect((await fresh.d.settings.get('goal'))?.value).toBe('muscle')
    expect((await fresh.d.settings.get('weightUnit'))?.value).toBe('lb')

    // but a change made after that first sync does win
    await fresh.d.settings.put({ key: 'weightUnit', value: 'kg' })
    await fresh.sync()
    await phone.sync()
    expect((await phone.d.settings.get('weightUnit'))?.value).toBe('kg')
    expect((await phone.d.settings.get('onboarded'))?.value).toBe(true)
  })

  it('applies a whole merge or nothing', async () => {
    const d = new FitDB('sync-test-' + n++)
    await d.steps.add({ id: 5_000_040, day: '2026-11-27', steps: 100, mt: 5000 })
    // two live rows for one day can only come from a damaged copy; the unique index refuses it
    const bad = snap({ water: [row(5_000_041, 10, { at: 1, ml: 250 })], steps: [row(5_000_042, 10, { day: '2026-11-27', steps: 1 })] })
    const noDedupe = mergeSnapshots(await buildSnapshot(d), bad)
    expect(noDedupe.tables.steps.filter((r) => !r.del)).toHaveLength(2)
    // through the real path the duplicate is resolved and everything lands together
    const res = await mergeIntoLocal(d, bad, 'alice', 1)
    expect(res.pulled).toBe(2)
    expect(await d.water.count()).toBe(1)
    expect((await d.steps.toArray()).filter((s) => !s.del).map((s) => s.id)).toEqual([5_000_040])
  })

  it('notices changes made here, but not its own writes or device-only settings', async () => {
    const server = new FakeServer()
    const key = await importKey(newKeyString())
    const phone = await device(server, key)
    const other = await device(server, key)
    phone.session.onTx = markOwnTransaction
    let seen = 0
    const stop = watchLocalChanges(phone.d, () => { seen++ })
    const expectSeen = (min: number) => { expect(seen).toBeGreaterThanOrEqual(min); seen = 0 }

    await phone.d.water.add({ id: 5_000_060, at: 1, ml: 250, mt: 1000 })
    expectSeen(1)
    await phone.d.water.update(5_000_060, { ml: 300, mt: 1100 })
    expectSeen(1)
    await phone.d.workouts.bulkPut([{ id: 5_000_061, name: 'Legs', startedAt: 1, order: [], mt: 1200 }])
    expectSeen(1)
    await phone.d.settings.put({ key: 'weightUnit', value: 'lb' })
    expectSeen(1)
    await phone.d.settings.put({ key: 'weightUnit', value: 'kg' })
    expectSeen(1)

    await phone.d.settings.put({ key: 'theme', value: 'light' })
    await phone.d.settings.put({ key: 'theme', value: 'dark' })
    await phone.d.settings.put({ key: 'pin', value: null })
    await phone.d.notices.add({ id: 1, at: 1, emoji: '🔔', text: 'hi', read: 0 })
    expect(seen).toBe(0)

    // a merge coming from another device is the engine's own write
    await other.d.water.add({ id: 5_000_062, at: 2, ml: 500, mt: 2000 })
    await other.d.settings.put({ key: 'glassMl', value: 300 })
    await other.sync()
    expect((await phone.sync()).pulled).toBeGreaterThan(0)
    expect(seen).toBe(0)

    stop()
    await phone.d.water.add({ id: 5_000_063, at: 3, ml: 100, mt: 3000 })
    expect(seen).toBe(0)
  })

  it('clearSyncedData keeps device-only things and puts the built-ins back', async () => {
    const d = new FitDB('sync-test-' + n++)
    await ensureSeed(d)
    const builtIns = await d.exercises.count()
    await d.water.add({ id: 5_000_050, at: 1, ml: 250, mt: 1 })
    await d.exercises.update(1, { fav: 1, mt: 9 })
    await d.settings.bulkPut([{ key: 'theme', value: 'light' }, { key: 'pin', value: { salt: 's', hash: 'h' } }, { key: 'goal', value: 'lose' }, { key: 'sync.meta', value: { owner: 'bob' } }])
    await clearSyncedData(d)
    expect(await d.water.count()).toBe(0)
    expect(await d.exercises.count()).toBe(builtIns)
    expect((await d.exercises.get(1))?.fav).toBeUndefined()
    expect((await d.settings.toCollection().primaryKeys()).sort()).toEqual(['pin', 'theme'])
  })
})

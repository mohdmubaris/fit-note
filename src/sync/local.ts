/**
 * Sync — the device side: reads this device's data, merges the account copy into it (one Dexie
 * transaction: all or nothing) and decides whether an upload is needed.
 *
 * The network is hidden behind the small `Remote` interface, so the whole
 * pull → merge → write local → push loop runs in unit tests without Firebase.
 */
import Dexie, { type Transaction } from 'dexie'
import { SYNCED_TABLES, db, ensureSeed, type FitDB } from '../db/db'
import { BUILTIN_MAX_ID } from '../db/ids'
import { DEVICE_ONLY } from '../state/settings'
import {
  changedRows, changedSettings, decodeSnapshot, differs, emptySnapshot, encodeSnapshot, isSyncableSetting, mergeSnapshots,
  sanitizeSnapshot, stable, stampSettings, type Row, type SettingStamps, type Snapshot, type UniqueFields,
} from './core'

/** Settings that never leave this device (look & feel, the PIN lock, which badges were already celebrated). */
export const LOCAL_SETTINGS: ReadonlySet<string> = new Set<string>([...DEVICE_ONLY, 'pin', 'badgesSeen'])
export const syncableSetting = (key: string): boolean => isSyncableSetting(key, LOCAL_SETTINGS)

/** One steps row per day (unique index `&day`): see `dedupeUnique`. */
const UNIQUE: UniqueFields = { steps: 'day' }

/** Our own rows in the settings table (never synced: the `sync.` prefix is reserved). */
const STAMPS_KEY = 'sync.settingsMt'
const META_KEY = 'sync.meta'

export interface LocalMeta {
  /** account this device's data was last merged with */
  owner?: string
  /** revision of the account copy at that moment */
  rev?: number
  /** when that was */
  at?: number
}

export async function readMeta(d: FitDB = db): Promise<LocalMeta> {
  const row = await d.settings.get(META_KEY)
  return row && typeof row.value === 'object' && row.value ? (row.value as LocalMeta) : {}
}

/** Lets the data on this device join whichever account syncs next (it will be merged, not replaced). */
export async function forgetOwner(d: FitDB = db): Promise<void> {
  await d.settings.bulkDelete([META_KEY, STAMPS_KEY])
}

/**
 * Removes everything that syncs from this device (used when a different account takes over the
 * device). Device-only settings, the PIN and photos stay. Built-in exercises are put back.
 */
export async function clearSyncedData(d: FitDB = db, onTx?: (tx: Transaction) => void): Promise<void> {
  await d.transaction('rw', [...SYNCED_TABLES.map((t) => d.table(t)), d.settings], async () => {
    if (Dexie.currentTransaction) onTx?.(Dexie.currentTransaction)
    for (const t of SYNCED_TABLES) await d.table(t).clear()
    const keys = (await d.settings.toCollection().primaryKeys()).filter((k) => syncableSetting(k) || k === META_KEY || k === STAMPS_KEY)
    await d.settings.bulkDelete(keys)
  })
  await ensureSeed(d)
}

const mtOf = (r: { mt?: unknown }): number => (typeof r.mt === 'number' && Number.isFinite(r.mt) && r.mt > 0 ? r.mt : 0)

/** Everything on this device that syncs. Built-in rows nobody touched (mt 0) are the same everywhere and stay out. */
async function readLocal(d: FitDB, now: number, firstSync: boolean): Promise<{ snap: Snapshot; stamps: SettingStamps }> {
  const snap = emptySnapshot()
  for (const t of SYNCED_TABLES) {
    const rows = (await d.table(t).toArray()) as Row[]
    snap.tables[t] = rows
      .filter((r) => Number.isSafeInteger(r.id) && !(r.id <= BUILTIN_MAX_ID && mtOf(r) === 0))
      .map((r) => (r.mt === mtOf(r) ? r : { ...r, mt: mtOf(r) }))
  }
  const rows = await d.settings.toArray()
  const prevRow = rows.find((r) => r.key === STAMPS_KEY)
  const prev = (prevRow && typeof prevRow.value === 'object' && prevRow.value ? prevRow.value : {}) as SettingStamps
  const { settings, stamps } = stampSettings(rows, prev, now, LOCAL_SETTINGS, firstSync)
  snap.settings = settings
  return { snap, stamps }
}

/** What leaves this device (for tests and debugging; the real sync uses `syncOnce`). */
export async function buildSnapshot(d: FitDB = db, now: number = Date.now()): Promise<Snapshot> {
  return (await readLocal(d, now, false)).snap
}

/**
 * Merges the account copy into this device and remembers that it did.
 * Returns the merged data, how many things changed here, and whether the account copy is now behind.
 */
export async function mergeIntoLocal(
  d: FitDB, remote: Snapshot, uid: string, rev: number, now: number = Date.now(), onTx?: (tx: Transaction) => void,
): Promise<{ merged: Snapshot; pulled: number; dirty: boolean }> {
  return d.transaction('rw', [...SYNCED_TABLES.map((t) => d.table(t)), d.settings], async () => {
    if (Dexie.currentTransaction) onTx?.(Dexie.currentTransaction)
    const meta = await readMeta(d)
    const { snap: local } = await readLocal(d, now, meta.owner !== uid)
    const merged = mergeSnapshots(local, remote, UNIQUE)
    // first sync: settings only this device has (stamped 0 so the account's would win) now count as real
    for (const [k, s] of Object.entries(merged.settings)) if (s.mt < 1) merged.settings[k] = { v: s.v, mt: 1 }
    let pulled = 0
    for (const t of SYNCED_TABLES) {
      const puts = changedRows(local.tables[t] ?? [], merged.tables[t] ?? [])
      if (!puts.length) continue
      // tombstones first: they free a unique value (steps per day) before the surviving row takes it
      await d.table(t).bulkPut(puts.filter((r) => r.del))
      await d.table(t).bulkPut(puts.filter((r) => !r.del))
      pulled += puts.length
    }
    const keys = changedSettings(local.settings, merged.settings)
    if (keys.length) await d.settings.bulkPut(keys.map((key) => ({ key, value: merged.settings[key].v })))
    pulled += keys.filter((k) => !local.settings[k] || stable(local.settings[k].v) !== stable(merged.settings[k].v)).length
    const stamps: SettingStamps = {}
    for (const [k, s] of Object.entries(merged.settings)) stamps[k] = { mt: s.mt, s: stable(s.v) }
    await d.settings.bulkPut([
      { key: STAMPS_KEY, value: stamps },
      { key: META_KEY, value: { owner: uid, rev, at: now } satisfies LocalMeta },
    ])
    return { merged, pulled, dirty: differs(remote, merged) }
  })
}

// ───────── noticing changes made on this device (Dexie hooks) ─────────
const ours = new WeakSet<Transaction>()
/** Marks a database transaction as the sync engine's own, so it isn't mistaken for a change to upload. */
export const markOwnTransaction = (tx: Transaction): void => { ours.add(tx) }

/**
 * Calls `onChange` whenever something that syncs is added, edited or deleted on this device.
 * Writes from the sync engine itself and device-only settings are ignored. Returns a stop function.
 */
export function watchLocalChanges(d: FitDB, onChange: () => void): () => void {
  const undo: (() => void)[] = []
  for (const name of [...SYNCED_TABLES, 'settings'] as const) {
    const table = d.table(name)
    const relevant = (key: unknown, tx: Transaction) => !ours.has(tx) && (name !== 'settings' || (typeof key === 'string' && syncableSetting(key)))
    const creating = (pk: unknown, obj: { key?: unknown } | undefined, tx: Transaction) => { if (relevant(name === 'settings' ? obj?.key ?? pk : pk, tx)) onChange() }
    const updating = (_mods: object, pk: unknown, _obj: unknown, tx: Transaction) => { if (relevant(pk, tx)) onChange() }
    const deleting = (pk: unknown, _obj: unknown, tx: Transaction) => { if (relevant(pk, tx)) onChange() }
    table.hook('creating', creating)
    table.hook('updating', updating)
    table.hook('deleting', deleting)
    undo.push(() => {
      table.hook('creating').unsubscribe(creating)
      table.hook('updating').unsubscribe(updating)
      table.hook('deleting').unsubscribe(deleting)
    })
  }
  return () => undo.forEach((f) => f())
}

// ───────── the sync loop ─────────
export interface RemoteHead {
  rev: number
  /** random id of this upload (two copies with the same rev are still told apart) */
  id: string
  chunks: number
}
export interface Remote {
  /** `null` when the account has no copy yet */
  head(): Promise<RemoteHead | null>
  /** the chunks of that upload, or `null` if it was replaced while reading */
  read(head: RemoteHead): Promise<string[] | null>
  /** uploads only if the copy is still `base`; `null` = someone else uploaded first */
  write(base: RemoteHead | null, chunks: string[]): Promise<RemoteHead | null>
}

export interface Session {
  uid: string
  key: CryptoKey
  remote: Remote
  /** the account copy we merged with last (saves downloading it again) */
  cache: { head: RemoteHead | null; snap: Snapshot } | null
  /** called with our own database transaction, so change listeners can ignore it */
  onTx?: (tx: Transaction) => void
}

const sameHead = (a: RemoteHead | null, b: RemoteHead | null) => (a === null || b === null ? a === b : a.rev === b.rev && a.id === b.id)
/** bound into the encryption so a copy only opens for the account it belongs to */
export const cryptoContext = (uid: string) => `fitnote/1/${uid}`

export class SyncBusyError extends Error {
  constructor() { super('Sync is busy. It will try again in a moment.') }
}

/**
 * One full round: pull → merge → write local → push (only when this device has something new).
 * If another device uploads in between, it merges again; no copy is ever overwritten blindly.
 */
export async function syncOnce(d: FitDB, s: Session, now: () => number = Date.now): Promise<{ pulled: number; pushed: boolean }> {
  let pulled = 0
  for (let attempt = 0; attempt < 5; attempt++) {
    const head = await s.remote.head()
    let remote: Snapshot
    if (!head) remote = emptySnapshot()
    else if (s.cache && sameHead(s.cache.head, head)) remote = s.cache.snap
    else {
      const chunks = await s.remote.read(head)
      if (!chunks) continue // replaced while reading: start over
      remote = sanitizeSnapshot(await decodeSnapshot(chunks, s.key, cryptoContext(s.uid)), SYNCED_TABLES, LOCAL_SETTINGS)
    }
    s.cache = { head, snap: remote }
    const res = await mergeIntoLocal(d, remote, s.uid, head?.rev ?? 0, now(), s.onTx)
    pulled += res.pulled
    if (!res.dirty) return { pulled, pushed: false }
    const next = await s.remote.write(head, await encodeSnapshot(res.merged, s.key, cryptoContext(s.uid)))
    if (!next) continue // someone else uploaded first: merge with theirs
    s.cache = { head: next, snap: res.merged }
    return { pulled, pushed: true }
  }
  throw new SyncBusyError()
}

import { describe, expect, it } from 'vitest'
import { db } from '../src/db/db'
import {
  DEFAULT_REMINDERS, HORIZON_DAYS, inQuiet, isOurId, loadReminders, MAX_PLANNED, normalizeReminders, notifId, planNotifications,
  REST_ID, saveReminders, toneFile, TONES, waterSlots,
  type KindPref, type NotifKind, type NotifyContext, type Reminders,
} from '../src/platform/notify'

/** Thursday 26 Nov 2026, 12:00 local time. */
const now = new Date(2026, 10, 26, 12, 0)
const DAY = 86_400_000

const allOff = (): Reminders['kinds'] => {
  const k = {} as Reminders['kinds']
  for (const kind of Object.keys(DEFAULT_REMINDERS.kinds) as NotifKind[]) k[kind] = { ...DEFAULT_REMINDERS.kinds[kind], on: false }
  return k
}
/** Settings with only the given kinds switched on. */
const S = (on: NotifKind[], over: Partial<Omit<Reminders, 'kinds'>> = {}, prefs: Partial<Record<NotifKind, Partial<KindPref>>> = {}): Reminders => {
  const kinds = allOff()
  for (const k of on) kinds[k] = { ...kinds[k], on: true, ...prefs[k] }
  return { ...DEFAULT_REMINDERS, ...over, kinds }
}
const plan = (s: Reminders, ctx: NotifyContext = {}, at = now) => planNotifications(s, ctx, at)
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

describe('reminder settings', () => {
  it('defaults: Soft tone everywhere, rest is priority, quiet hours off', () => {
    const d = normalizeReminders(undefined)
    expect(d).toEqual(DEFAULT_REMINDERS)
    for (const k of Object.values(d.kinds)) expect(k.sound).toBe('soft')
    expect(d.kinds.rest).toMatchObject({ on: true, priority: true })
    expect(d.quiet.on).toBe(false)
  })

  it('repairs partial or broken stored values', () => {
    const r = normalizeReminders({
      kinds: { water: { on: true, sound: 'nope' }, workout: { sound: 'bell', priority: true } },
      workout: { at: '25:99', days: [6, 1, 1, 9, 'x'] },
      water: { start: '07:30', everyHours: 99 },
      weigh: { day: -3 },
      quiet: { on: true, end: '06:15' },
    })
    expect(r.kinds.water).toEqual({ on: true, priority: false, sound: 'soft' })
    expect(r.kinds.workout).toEqual({ on: true, priority: true, sound: 'bell' })
    expect(r.workout).toEqual({ at: '18:00', days: [1, 6] })
    expect(r.water).toEqual({ start: '07:30', end: '21:00', everyHours: 12 })
    expect(r.weigh.day).toBe(0)
    expect(r.quiet).toEqual({ on: true, start: '22:00', end: '06:15' })
  })

  it('is stored under the single "reminders" key', async () => {
    expect(await loadReminders()).toEqual(DEFAULT_REMINDERS)
    await saveReminders(S(['water'], { water: { start: '08:00', end: '20:00', everyHours: 3 } }))
    const rows = await db.settings.toArray()
    expect(rows.map((x) => x.key)).toEqual(['reminders'])
    const back = await loadReminders()
    expect(back.kinds.water.on).toBe(true)
    expect(back.kinds.workout.on).toBe(false)
    expect(back.water.everyHours).toBe(3)
    await db.settings.clear()
  })

  it('tone files are lower_snake_case and include Soft and Silent', () => {
    for (const t of TONES) expect(toneFile(t.key)).toMatch(/^fn_[a-z_]+\.wav$/)
    expect(TONES.map((t) => t.name)).toEqual(expect.arrayContaining(['Soft', 'Silent', 'Chime', 'Bell', 'Water drop', 'Pop', 'Coin', 'Cash register', 'Alert']))
  })
})

describe('quiet hours', () => {
  const q = (start: string, end: string, on = true) => ({ quiet: { on, start, end } })
  it('across midnight', () => {
    const s = q('22:00', '07:00')
    expect(inQuiet(s, new Date(2026, 10, 26, 22, 0))).toBe(true)
    expect(inQuiet(s, new Date(2026, 10, 26, 23, 30))).toBe(true)
    expect(inQuiet(s, new Date(2026, 10, 27, 6, 59))).toBe(true)
    expect(inQuiet(s, new Date(2026, 10, 27, 7, 0))).toBe(false)
    expect(inQuiet(s, new Date(2026, 10, 27, 21, 59))).toBe(false)
  })
  it('same day, off, and empty range', () => {
    expect(inQuiet(q('13:00', '15:00'), new Date(2026, 10, 26, 14, 0))).toBe(true)
    expect(inQuiet(q('13:00', '15:00'), new Date(2026, 10, 26, 15, 0))).toBe(false)
    expect(inQuiet(q('22:00', '07:00', false), new Date(2026, 10, 26, 23, 0))).toBe(false)
    expect(inQuiet(q('08:00', '08:00'), new Date(2026, 10, 26, 8, 0))).toBe(false)
  })
})

describe('planNotifications', () => {
  it('workout: chosen weekdays at the chosen time', () => {
    const list = plan(S(['workout'], { workout: { at: '18:30', days: [1, 3, 5] } }))
    expect(list.length).toBe(3) // Fri 27, Mon 30, Wed 2 (Thu today is not a training day)
    for (const n of list) {
      expect(n.kind).toBe('workout')
      expect([1, 3, 5]).toContain(n.at.getDay())
      expect(hm(n.at)).toBe('18:30')
    }
    expect(list.map((n) => n.at.getDate())).toEqual([27, 30, 2])
  })

  it('workout: names the planned day, friendly copy, no nudge once trained today', () => {
    const s = S(['workout'], { workout: { at: '18:00', days: [0, 1, 2, 3, 4, 5, 6] } })
    const list = plan(s, { upcoming: ['Push day', 'Pull day'] })
    expect(list[0].at.getDate()).toBe(26)
    expect(list[0].title).toBe('Push day today 💪')
    expect(list[0].body).toBe('Ready when you are')
    expect(list[1].title).toBe('Pull day today 💪')
    expect(list[2].title).toBe('Workout day 💪')
    const trained = plan(s, { trainedToday: true, upcoming: ['Pull day'] })
    expect(trained[0].at.getDate()).toBe(27)
    expect(trained[0].title).toBe('Pull day today 💪')
  })

  it('never plans anything in the past or at this very minute', () => {
    const s = S(['workout', 'water', 'weigh', 'streak'], { workout: { at: '12:00', days: [0, 1, 2, 3, 4, 5, 6] }, weigh: { day: 4, at: '08:00' }, streak: { at: '09:00' } })
    const list = plan(s, { streak: 4 })
    expect(list.length).toBeGreaterThan(0)
    for (const n of list) expect(n.at.getTime()).toBeGreaterThan(now.getTime())
    // today's 12:00 workout nudge is "now", not later → first one is tomorrow
    expect(list.find((n) => n.kind === 'workout')!.at.getDate()).toBe(27)
    // this morning's weigh-in is gone; next Thursday's is planned
    expect(list.filter((n) => n.kind === 'weigh').map((n) => n.at.getDate())).toEqual([3])
    // streak nudge time already passed today → nothing
    expect(list.some((n) => n.kind === 'streak')).toBe(false)
  })

  it('stays inside the 7-day horizon and is sorted by time', () => {
    const s = S(['workout', 'water', 'weigh'], { workout: { at: '06:00', days: [0, 1, 2, 3, 4, 5, 6] }, water: { start: '10:00', end: '16:00', everyHours: 3 } })
    const list = plan(s)
    const limit = now.getTime() + HORIZON_DAYS * DAY
    for (const n of list) expect(n.at.getTime()).toBeLessThanOrEqual(limit)
    const times = list.map((n) => n.at.getTime())
    expect(times).toEqual(times.toSorted((a, b) => a - b))
    // 06:00 daily: Fri 27 … Thu 3 Dec (7 nudges); 06:00 on day 8 is outside the window
    const w = list.filter((n) => n.kind === 'workout')
    expect(w.length).toBe(7)
    expect(w[w.length - 1].at.getDate()).toBe(3)
    // exactly now + 7 days is still inside
    const edge = plan(S(['workout'], { workout: { at: '12:00', days: [4] } }))
    expect(edge.map((n) => n.at.getTime())).toEqual([limit])
  })

  it('water: every N hours between start and end', () => {
    expect(waterSlots({ start: '09:00', end: '21:00', everyHours: 2 }).map((m) => m / 60)).toEqual([9, 11, 13, 15, 17, 19, 21])
    expect(waterSlots({ start: '08:30', end: '13:00', everyHours: 3 })).toEqual([510, 690])
    expect(waterSlots({ start: '20:00', end: '08:00', everyHours: 2 })).toEqual([]) // empty window

    const list = plan(S(['water'], { water: { start: '09:00', end: '21:00', everyHours: 4 } }))
    for (const n of list) expect(['09:00', '13:00', '17:00', '21:00']).toContain(hm(n.at))
    // today (12:00): 13, 17, 21 · six full days · last day: 09:00 only
    expect(list.filter((n) => n.at.getDate() === 26).map((n) => hm(n.at))).toEqual(['13:00', '17:00', '21:00'])
    expect(list.filter((n) => n.at.getDate() === 27).length).toBe(4)
    expect(list.filter((n) => n.at.getDate() === 3).map((n) => hm(n.at))).toEqual(['09:00'])
    expect(list.length).toBe(3 + 6 * 4 + 1)
    expect(list[0].title).toBe('Time for a glass of water 💧')
  })

  it("water: today's reminders stop once the goal is reached", () => {
    const s = S(['water'], { water: { start: '09:00', end: '21:00', everyHours: 4 } })
    const done = plan(s, { waterMl: 2100, waterGoalMl: 2000 })
    expect(done.some((n) => n.at.getDate() === 26)).toBe(false)
    expect(done.filter((n) => n.at.getDate() === 27).length).toBe(4)
    expect(plan(s, { waterMl: 500, waterGoalMl: 2000 }).some((n) => n.at.getDate() === 26)).toBe(true)
  })

  it('quiet hours across midnight hold back everything except rest', () => {
    const quiet = { on: true, start: '22:00', end: '07:00' }
    const s = S(['workout', 'water', 'weigh', 'streak', 'rest'], {
      quiet,
      workout: { at: '06:30', days: [0, 1, 2, 3, 4, 5, 6] },
      water: { start: '05:00', end: '23:00', everyHours: 3 }, // 05, 08, 11, 14, 17, 20, 23
      weigh: { day: 5, at: '23:15' },
      streak: { at: '22:30' },
    })
    const restEndsAt = new Date(2026, 10, 26, 23, 40).getTime()
    const list = plan(s, { streak: 3, restEndsAt }, new Date(2026, 10, 26, 21, 0))
    expect(list.some((n) => n.kind === 'workout')).toBe(false)
    expect(list.some((n) => n.kind === 'weigh')).toBe(false)
    expect(list.some((n) => n.kind === 'streak')).toBe(false)
    const water = list.filter((n) => n.kind === 'water')
    expect(water.length).toBeGreaterThan(0)
    for (const n of water) {
      expect(inQuiet(s, n.at)).toBe(false)
      expect(['08:00', '11:00', '14:00', '17:00', '20:00']).toContain(hm(n.at))
    }
    const rest = list.filter((n) => n.kind === 'rest')
    expect(rest.length).toBe(1)
    expect(rest[0].at.getTime()).toBe(restEndsAt)
    // with quiet hours off they all come back
    const loud = plan({ ...s, quiet: { ...quiet, on: false } }, { streak: 3 }, new Date(2026, 10, 26, 21, 0))
    expect(new Set(loud.map((n) => n.kind))).toEqual(new Set(['workout', 'water', 'weigh', 'streak']))
  })

  it('streak: a nudge only on the evening the streak would end', () => {
    const s = S(['streak'], { streak: { at: '20:00' } })
    // no streak → nothing to lose
    expect(plan(s, { streak: 0 })).toEqual([])
    expect(plan(s, {})).toEqual([])
    // streak alive, not trained yet → tonight only
    const tonight = plan(s, { streak: 5, trainedToday: false })
    expect(tonight.length).toBe(1)
    expect(tonight[0].at).toEqual(new Date(2026, 10, 26, 20, 0))
    expect(tonight[0].title).toBe('5 days in a row 🔥')
    expect(tonight[0].body).toMatch(/Ready when you are/)
    // already trained today → today is safe; tomorrow evening is the next risk
    const tomorrow = plan(s, { streak: 6, trainedToday: true })
    expect(tomorrow.length).toBe(1)
    expect(tomorrow[0].at).toEqual(new Date(2026, 10, 27, 20, 0))
    expect(plan(s, { streak: 1 })[0].title).toBe('1 day in a row 🔥')
    // after the nudge time has passed → nothing more today
    expect(plan(s, { streak: 5 }, new Date(2026, 10, 26, 20, 30))).toEqual([])
  })

  it('weigh-in: once a week on the chosen day, skipped when already logged today', () => {
    const s = S(['weigh'], { weigh: { day: 4, at: '19:00' } })
    const list = plan(s)
    expect(list.map((n) => n.at)).toEqual([new Date(2026, 10, 26, 19, 0)]) // next Thursday 19:00 is beyond 7 days
    expect(plan(s, { weighedToday: true })).toEqual([])
    const sat = plan(S(['weigh'], { weigh: { day: 6, at: '08:00' } }))
    expect(sat.map((n) => n.at)).toEqual([new Date(2026, 10, 28, 8, 0)])
  })

  it('rest: planned for when the timer ends, with its own fixed id', () => {
    const restEndsAt = now.getTime() + 90_000
    const list = plan(S(['rest']), { restEndsAt })
    expect(list).toEqual([{ id: REST_ID, kind: 'rest', at: new Date(restEndsAt), title: 'Rest done — go! 💪', body: 'Time for your next set.', sound: 'soft', priority: true }])
    expect(plan(S(['rest']), {})).toEqual([])
    expect(plan(S(['rest']), { restEndsAt: now.getTime() - 1000 })).toEqual([])
  })

  it('kinds that are switched off produce nothing', () => {
    const ctx: NotifyContext = { streak: 9, restEndsAt: now.getTime() + 60_000, upcoming: ['Leg day'] }
    expect(plan(S([]), ctx)).toEqual([])
    const all: NotifKind[] = ['workout', 'water', 'rest', 'streak', 'weigh']
    for (const offKind of all) {
      const list = plan(S(all.filter((k) => k !== offKind), { workout: { at: '18:00', days: [0, 1, 2, 3, 4, 5, 6] }, weigh: { day: 5, at: '08:00' } }), ctx)
      expect(list.some((n) => n.kind === offKind)).toBe(false)
      expect(new Set(list.map((n) => n.kind)).size).toBe(4)
    }
    // no training days chosen → no workout nudges
    expect(plan(S(['workout'], { workout: { at: '18:00', days: [] } }))).toEqual([])
  })

  it('each notification carries its kind’s sound and priority', () => {
    const s = S(['workout', 'water'], { workout: { at: '18:00', days: [4] } }, { workout: { sound: 'bell', priority: true }, water: { sound: 'silent' } })
    const list = plan(s)
    expect(list.find((n) => n.kind === 'workout')).toMatchObject({ sound: 'bell', priority: true })
    expect(list.find((n) => n.kind === 'water')).toMatchObject({ sound: 'silent', priority: false })
  })

  it('ids are unique, ours, and stable for the same kind / day / slot', () => {
    const s = S(['workout', 'water', 'weigh', 'streak', 'rest'], { workout: { at: '18:00', days: [0, 1, 2, 3, 4, 5, 6] }, water: { start: '09:00', end: '21:00', everyHours: 3 } })
    const ctx: NotifyContext = { streak: 2, restEndsAt: now.getTime() + 60_000 }
    const a = plan(s, ctx)
    expect(new Set(a.map((n) => n.id)).size).toBe(a.length)
    for (const n of a) {
      expect(Number.isInteger(n.id)).toBe(true)
      expect(isOurId(n.id)).toBe(true)
      expect(n.id).toBeLessThan(2 ** 31)
    }
    // planning again gives exactly the same ids
    expect(plan(s, ctx).map((n) => n.id)).toEqual(a.map((n) => n.id))
    // three hours later: whatever is still ahead keeps its id (so re-scheduling replaces, never duplicates)
    const later = plan(s, { streak: 2 }, new Date(now.getTime() + 3 * 3_600_000))
    const key = (n: { kind: string; at: Date }) => `${n.kind}@${n.at.getTime()}`
    const before = new Map(a.map((n) => [key(n), n.id]))
    let shared = 0
    for (const n of later) {
      const id = before.get(key(n))
      if (id != null) { expect(n.id).toBe(id); shared++ }
    }
    expect(shared).toBeGreaterThan(10)
    // changing the time of day keeps the id of that day's slot → the old one is replaced
    const moved = plan(S(['workout'], { workout: { at: '19:45', days: [5] } }))
    const orig = plan(S(['workout'], { workout: { at: '18:00', days: [5] } }))
    expect(moved[0].id).toBe(orig[0].id)
    expect(notifId('water', new Date(2026, 10, 27, 9, 0), 2)).toBe(notifId('water', new Date(2026, 10, 27, 23, 59), 2))
    expect(notifId('water', new Date(2026, 10, 27), 2)).not.toBe(notifId('water', new Date(2026, 10, 28), 2))
    expect(notifId('water', new Date(2026, 10, 27), 2)).not.toBe(notifId('water', new Date(2026, 10, 27), 3))
    expect(notifId('workout', new Date(2026, 10, 27))).not.toBe(notifId('weigh', new Date(2026, 10, 27)))
  })

  it('caps the plan below the iPhone limit, keeping the soonest', () => {
    const s = S(['water'], { water: { start: '00:00', end: '23:00', everyHours: 1 } })
    const list = plan(s)
    expect(list.length).toBe(MAX_PLANNED)
    expect(list[0].at).toEqual(new Date(2026, 10, 26, 13, 0))
    expect(list[list.length - 1].at.getTime() - now.getTime()).toBeLessThan(3 * DAY)
  })

  it('is pure: same input, same output, settings untouched', () => {
    const s = S(['workout', 'water', 'streak'])
    const copy = JSON.parse(JSON.stringify(s)) as Reminders
    const ctx: NotifyContext = { streak: 3, upcoming: ['Push day'] }
    expect(plan(s, ctx)).toEqual(plan(s, ctx))
    expect(s).toEqual(copy)
    expect(ctx).toEqual({ streak: 3, upcoming: ['Push day'] })
  })
})

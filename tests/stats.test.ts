import { describe, expect, it } from 'vitest'
import type { SetRow } from '../src/db/types'
import { bestWeekday, bucketSums, buckets, heatWeeks, muscleShare, pctChange, rangeStart, sessionSeries, strengthBoard } from '../src/logic/stats'
import { fmtBig } from '../src/logic/units'
import { groupLabel } from '../src/logic/stats'

const NOW = new Date(2026, 10, 28, 15).getTime() // Sat 28 Nov 2026
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
let id = 1
const set = (p: Partial<SetRow>): SetRow => ({ id: id++, mt: 0, workoutId: 1, exerciseId: 1, order: 0, done: 1, at: NOW, ...p })

describe('ranges and buckets', () => {
  it('starts ranges on whole days', () => {
    expect(rangeStart('all', NOW)).toBe(0)
    expect(rangeStart('week', NOW)).toBe(at(2026, 11, 22, 0))
    expect(rangeStart('month', NOW)).toBe(at(2026, 10, 30, 0))
  })
  it('makes 7 days, 5 weeks or 12 months ending now', () => {
    const w = buckets('week', NOW)
    expect(w).toHaveLength(7)
    expect(w[6].start).toBe(at(2026, 11, 28, 0))
    const m = buckets('month', NOW)
    expect(m).toHaveLength(5)
    expect(m[4].start).toBe(at(2026, 11, 23, 0)) // Monday of this week
    expect(m[0].start).toBe(at(2026, 10, 26, 0))
    const y = buckets('year', NOW)
    expect(y).toHaveLength(12)
    expect(y[11].start).toBe(at(2026, 11, 1, 0))
    expect(y[0].start).toBe(at(2025, 12, 1, 0))
  })
  it('sums values into the right bucket', () => {
    const b = buckets('week', NOW)
    expect(bucketSums(b, [{ at: NOW, value: 5 }, { at: at(2026, 11, 27), value: 2 }, { at: at(2026, 11, 27, 20), value: 1 }, { at: at(2026, 10, 1), value: 99 }])).toEqual([0, 0, 0, 0, 0, 3, 5])
  })
  it('gives a percent change only when there is a baseline', () => {
    expect(pctChange(112, 100)).toBe(12)
    expect(pctChange(50, 100)).toBe(-50)
    expect(pctChange(50, 0)).toBeNull()
  })
})

describe('muscles, strength, sessions', () => {
  const exById = new Map([[1, { id: 1, muscles: ['chest', 'triceps'] }], [2, { id: 2, muscles: ['back'] }]]) as never
  it('shares working sets by primary muscle', () => {
    const r = muscleShare([set({}), set({}), set({}), set({ exerciseId: 2 }), set({ warm: 1 }), set({ exerciseId: 99 })], exById)
    expect(r).toEqual([{ muscle: 'chest', sets: 3, pct: 75 }, { muscle: 'back', sets: 1, pct: 25 }])
  })
  it('ranks lifts and compares with before the range', () => {
    const since = at(2026, 11, 1, 0)
    const rows = strengthBoard([
      set({ kg: 80, reps: 8, at: at(2026, 10, 10), workoutId: 1 }),
      set({ kg: 82.5, reps: 8, at: at(2026, 11, 10), workoutId: 2 }),
      set({ kg: 80, reps: 8, at: at(2026, 11, 20), workoutId: 3 }),
      set({ exerciseId: 2, kg: 100, reps: 5, at: at(2026, 11, 12), workoutId: 2 }),
      set({ exerciseId: 3, reps: 20, at: at(2026, 11, 12), workoutId: 2 }), // bodyweight: not on the board
      set({ kg: 200, reps: 1, warm: 1, at: at(2026, 11, 12) }),
    ], since)
    expect(rows.map((r) => r.exerciseId)).toEqual([1, 2])
    expect(rows[0].sessions).toBe(2)
    expect(rows[0].best1RM).toBeCloseTo(104.5, 1)
    expect(rows[0].delta).toBeCloseTo(104.5 - 101.33, 1)
    expect(rows[1].delta).toBeNull()
  })
  it('builds one point per session, oldest first', () => {
    const s = sessionSeries([
      set({ kg: 80, reps: 8, workoutId: 2, at: 200 }), set({ kg: 82.5, reps: 8, workoutId: 2, at: 210 }), set({ kg: 77.5, reps: 8, workoutId: 1, at: 100 }),
    ])
    expect(s.map((p) => p.workoutId)).toEqual([1, 2])
    expect(s[1].best.kg).toBe(82.5)
  })
})

describe('calendar and labels', () => {
  it('lays out weeks Monday to Sunday ending this week', () => {
    const w = heatWeeks(['2026-11-28', '2026-11-28', '2026-11-23'], NOW, 12)
    expect(w).toHaveLength(12)
    expect(w[11].map((d) => d.key)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'])
    expect(w[11][5]).toMatchObject({ count: 2, future: false })
    expect(w[11][6].future).toBe(true)
    expect(w[11][0].count).toBe(1)
    expect(w[0][0].key).toBe('2026-09-07')
  })
  it('finds the favourite weekday once there is enough data', () => {
    expect(bestWeekday([NOW])).toBeNull()
    expect(bestWeekday([at(2026, 11, 23), at(2026, 11, 16), at(2026, 11, 25)])).toBe(0)
  })
  it('groups history by week then month', () => {
    expect(groupLabel(at(2026, 11, 24), NOW)).toBe('This week')
    expect(groupLabel(at(2026, 11, 18), NOW)).toBe('Last week')
    expect(groupLabel(at(2026, 11, 10), NOW)).toMatch(/November/)
    expect(groupLabel(at(2025, 3, 10), NOW)).toMatch(/2025/)
  })
  it('keeps big totals short', () => {
    expect(fmtBig(8420, 'kg')).toBe('8,420 kg')
    expect(fmtBig(24860, 'kg')).toBe('24.9 t')
    expect(fmtBig(0, 'kg')).toBe('0 kg')
  })
})

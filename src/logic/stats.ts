import type { Exercise, Muscle, SetRow } from '../db/types'
import { DAY, addDays, dayKey, startOfDay, startOfWeek } from './dates'
import { bestSet, epley1RM, perfKind, perfScore } from './pr'

export type Range = 'week' | 'month' | 'year' | 'all'
export const RANGE_DAYS: Record<Range, number> = { week: 7, month: 30, year: 365, all: 0 }

/** First moment included in the range (0 = everything). */
export function rangeStart(range: Range, now: number = Date.now()): number {
  return range === 'all' ? 0 : startOfDay(now) - (RANGE_DAYS[range] - 1) * DAY
}

export interface Bucket { start: number; end: number; label: string }

/** Chart columns: 7 days for a week, 5 weeks for a month, 12 months otherwise. */
export function buckets(range: Range, now: number = Date.now()): Bucket[] {
  if (range === 'week') {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(startOfDay(now))
      d.setDate(d.getDate() - (6 - i))
      const end = new Date(d)
      end.setDate(end.getDate() + 1)
      return { start: d.getTime(), end: end.getTime(), label: d.toLocaleDateString(undefined, { weekday: 'narrow' }) }
    })
  }
  if (range === 'month') {
    return Array.from({ length: 5 }, (_, i) => {
      const d = new Date(startOfWeek(now))
      d.setDate(d.getDate() - (4 - i) * 7)
      const end = new Date(d)
      end.setDate(end.getDate() + 7)
      return { start: d.getTime(), end: end.getTime(), label: `${d.getDate()}/${d.getMonth() + 1}` }
    })
  }
  const first = new Date(now)
  first.setHours(0, 0, 0, 0)
  first.setDate(1)
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(first.getFullYear(), first.getMonth() - (11 - i), 1)
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 1)
    return { start: d.getTime(), end: end.getTime(), label: d.toLocaleDateString(undefined, { month: 'narrow' }) }
  })
}

export function bucketSums(bs: Bucket[], items: { at: number; value: number }[]): number[] {
  return bs.map((b) => items.reduce((sum, it) => (it.at >= b.start && it.at < b.end ? sum + it.value : sum), 0))
}

/** Percent change, or null when there is nothing to compare with. */
export function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

type ExLite = Pick<Exercise, 'id' | 'muscles'>

/** Share of working sets per primary muscle, biggest first. */
export function muscleShare(sets: Pick<SetRow, 'exerciseId' | 'warm'>[], exById: Map<number, ExLite>): { muscle: Muscle; sets: number; pct: number }[] {
  const count = new Map<Muscle, number>()
  let total = 0
  for (const s of sets) {
    const m = exById.get(s.exerciseId)?.muscles[0]
    if (!m || s.warm) continue
    count.set(m, (count.get(m) ?? 0) + 1)
    total++
  }
  return [...count.entries()]
    .map(([muscle, n]) => ({ muscle, sets: n, pct: Math.round((n / total) * 100) }))
    .sort((a, b) => b.sets - a.sets)
}

export interface StrengthRow { exerciseId: number; best1RM: number; best: SetRow; delta: number | null; sessions: number }

/**
 * Weighted lifts ranked by how often they were trained in the range, with the best
 * estimated 1RM and how much it moved compared with everything before the range.
 */
export function strengthBoard(sets: SetRow[], since: number, limit = 5): StrengthRow[] {
  const byEx = new Map<number, SetRow[]>()
  for (const s of sets) {
    if (s.warm || perfKind(s) !== 'load') continue
    byEx.set(s.exerciseId, [...(byEx.get(s.exerciseId) ?? []), s])
  }
  const rows: StrengthRow[] = []
  for (const [exerciseId, all] of byEx) {
    const inRange = all.filter((s) => s.at >= since)
    const best = bestSet(inRange)
    if (!best) continue
    const before = bestSet(all.filter((s) => s.at < since))
    const best1RM = epley1RM(best.kg!, best.reps!)
    rows.push({
      exerciseId, best, best1RM,
      delta: before ? best1RM - epley1RM(before.kg!, before.reps!) : null,
      sessions: new Set(inRange.map((s) => s.workoutId)).size,
    })
  }
  return rows.sort((a, b) => b.sessions - a.sessions || b.best1RM - a.best1RM).slice(0, limit)
}

/** Best score per session for one exercise, oldest first (for the detail chart). */
export function sessionSeries(sets: SetRow[]): { at: number; workoutId: number; value: number; best: SetRow }[] {
  const byW = new Map<number, SetRow[]>()
  for (const s of sets) if (!s.warm && perfKind(s) !== 'none') byW.set(s.workoutId, [...(byW.get(s.workoutId) ?? []), s])
  return [...byW.entries()]
    .map(([workoutId, list]) => {
      const best = bestSet(list)!
      return { workoutId, at: Math.min(...list.map((s) => s.at)), value: perfScore(best), best }
    })
    .sort((a, b) => a.at - b.at)
}

/** Calendar grid: `weeks` columns (oldest first), each Monday..Sunday. */
export function heatWeeks(trainedDays: Iterable<string>, now: number = Date.now(), weeks = 12): { key: string; count: number; future: boolean }[][] {
  const count = new Map<string, number>()
  for (const d of trainedDays) count.set(d, (count.get(d) ?? 0) + 1)
  const today = dayKey(now)
  const monday = dayKey(startOfWeek(now))
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const key = addDays(monday, (w - (weeks - 1)) * 7 + d)
      return { key, count: count.get(key) ?? 0, future: key > today }
    }))
}

/** 0 = Monday … 6 = Sunday; the weekday with the most workouts, or null. */
export function bestWeekday(startTimes: number[]): number | null {
  if (startTimes.length < 3) return null
  const n = Array(7).fill(0) as number[]
  for (const t of startTimes) n[(new Date(t).getDay() + 6) % 7]++
  const max = Math.max(...n)
  return n.indexOf(max)
}

/** History section title: "This week", "Last week", then month names. */
export function groupLabel(t: number, now: number = Date.now()): string {
  const week = startOfWeek(now)
  if (t >= week) return 'This week'
  if (t >= week - 7 * DAY) return 'Last week'
  const d = new Date(t)
  return d.toLocaleDateString('en', { month: 'long', year: d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
}

import type { Plan, PlanDay, Workout } from '../db/types'

/**
 * Which plan day comes next: the one after the most recent finished workout
 * of this plan, wrapping around. A fresh plan starts at day 0.
 */
export function nextDayIndex(plan: Pick<Plan, 'id' | 'days'>, workouts: Pick<Workout, 'planId' | 'dayIndex' | 'startedAt' | 'endedAt' | 'del'>[]): number {
  const n = plan.days.length
  if (n === 0) return 0
  let last: (typeof workouts)[number] | undefined
  for (const w of workouts) {
    if (w.del || w.planId !== plan.id || w.endedAt == null || w.dayIndex == null) continue
    if (!last || w.startedAt > last.startedAt) last = w
  }
  if (!last || last.dayIndex == null) return 0
  return (last.dayIndex + 1) % n
}

/** Rough length of a plan day in minutes (~40 s per set + its rest). */
export function estimateMinutes(day: PlanDay): number {
  const seconds = day.items.reduce((sum, it) => sum + it.sets * (40 + it.rest), 0)
  return Math.max(5, Math.round(seconds / 60 / 5) * 5)
}

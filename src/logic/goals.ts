import type { SetRow } from '../db/types'
import { addDays, dayKey, startOfWeek } from './dates'
import { longestStreak } from './streak'

// ---------------------------------------------------------------- personal goals

export interface Goal {
  id: number
  kind: 'lift' | 'weight'
  /** lift goals: which exercise */
  exerciseId?: number
  /** kg — estimated 1RM for lifts, body weight for weight goals */
  target: number
  /** where you were when you set it (kg) */
  start: number
  createdAt: number
}

/** 0..1 towards the target; works for goals that go up or down. */
export function goalProgress(goal: Pick<Goal, 'start' | 'target'>, current: number | undefined): number {
  if (current == null) return 0
  if (goal.target === goal.start) return 1
  return Math.max(0, Math.min(1, (current - goal.start) / (goal.target - goal.start)))
}

export function goalReached(goal: Pick<Goal, 'start' | 'target'>, current: number | undefined): boolean {
  if (current == null) return false
  return goal.target >= goal.start ? current >= goal.target - 1e-9 : current <= goal.target + 1e-9
}

export function workoutsThisWeek(startTimes: number[], now: number = Date.now()): number {
  const week = startOfWeek(now)
  return startTimes.filter((t) => t >= week).length
}

// ---------------------------------------------------------------- badges

export interface BadgeInput {
  workouts: { startedAt: number }[]
  sets: Pick<SetRow, 'kg' | 'reps' | 'warm' | 'isPR' | 'at' | 'exerciseId'>[]
  /** ml of water per day (YYYY-MM-DD) */
  waterByDay: Map<string, number>
  waterGoalMl: number
}

export interface Badge { id: string; emoji: string; title: string; hint: string; value: number; target: number; earned: boolean }

/** Longest run of days in a row with the water goal met. */
export function waterStreak(byDay: Map<string, number>, goal: number): number {
  return longestStreak([...byDay.entries()].filter(([, ml]) => ml >= goal).map(([d]) => d))
}

export function computeBadges(input: BadgeInput): Badge[] {
  const { workouts, sets } = input
  const n = workouts.length
  const days = workouts.map((w) => dayKey(w.startedAt))
  const streak = longestStreak(days)
  const prs = sets.filter((s) => s.isPR).length
  const work = sets.filter((s) => !s.warm)
  const total = work.reduce((a, s) => a + (s.kg ?? 0) * (s.reps ?? 0), 0)
  const byWeek = new Map<number, number>()
  for (const s of work) {
    const w = startOfWeek(s.at)
    byWeek.set(w, (byWeek.get(w) ?? 0) + (s.kg ?? 0) * (s.reps ?? 0))
  }
  const bestWeek = Math.max(0, ...byWeek.values())
  const hour = (t: number) => new Date(t).getHours()
  const early = workouts.filter((w) => hour(w.startedAt) < 7).length
  const late = workouts.filter((w) => hour(w.startedAt) >= 21).length
  const variety = new Set(work.map((s) => s.exerciseId)).size
  const water = waterStreak(input.waterByDay, input.waterGoalMl)

  const b = (id: string, emoji: string, title: string, hint: string, value: number, target: number): Badge =>
    ({ id, emoji, title, hint, value: Math.min(value, target), target, earned: value >= target })

  return [
    b('first', '🎬', 'First workout', 'Finish 1 workout', n, 1),
    b('w10', '🔟', '10 workouts', 'Finish 10 workouts', n, 10),
    b('w50', '🏅', '50 workouts', 'Finish 50 workouts', n, 50),
    b('w100', '💯', '100 workouts', 'Finish 100 workouts', n, 100),
    b('s3', '🔥', '3-day streak', '3 days in a row', streak, 3),
    b('s7', '🔥', '7-day streak', '7 days in a row', streak, 7),
    b('s30', '🌋', '30-day streak', '30 days in a row', streak, 30),
    b('pr1', '🏆', 'First PR', 'Beat a personal best', prs, 1),
    b('pr10', '🥇', '10 PRs', 'Beat 10 personal bests', prs, 10),
    b('pr50', '👑', '50 PRs', 'Beat 50 personal bests', prs, 50),
    b('ton10', '🏋️', '10-ton week', 'Lift 10,000 kg in a week', Math.round(bestWeek), 10_000),
    b('ton100', '🚚', '100-ton club', 'Lift 100,000 kg in total', Math.round(total), 100_000),
    b('variety', '🧭', 'Explorer', 'Try 25 different exercises', variety, 25),
    b('early', '🌅', 'Early bird', '5 workouts before 7 am', early, 5),
    b('late', '🌙', 'Night owl', '5 workouts after 9 pm', late, 5),
    b('water7', '💧', 'Hydration hero', 'Hit your water goal 7 days in a row', water, 7),
  ]
}

/** Days this week (Mon..today) for a quick streak-style check. */
export function weekDaysSoFar(now: number = Date.now()): string[] {
  const mon = dayKey(startOfWeek(now))
  const today = dayKey(now)
  const out: string[] = []
  for (let d = mon; d <= today; d = addDays(d, 1)) out.push(d)
  return out
}

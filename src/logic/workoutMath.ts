import type { SetRow } from '../db/types'

type Done = Pick<SetRow, 'kg' | 'reps' | 'done' | 'warm' | 'del'>

/** Total weight moved: kg × reps over finished working sets. */
export function volumeKg(sets: Done[]): number {
  return sets.reduce((sum, s) => (s.done && !s.del && !s.warm ? sum + (s.kg ?? 0) * (s.reps ?? 0) : sum), 0)
}

/** Rough calories: MET × 3.5 × body weight / 200 per minute (strength ≈ 5 MET, cardio ≈ 8). */
export function estimateKcal(minutes: number, bodyKg = 75, cardio = false): number {
  return Math.round((minutes * (cardio ? 8 : 5) * 3.5 * bodyKg) / 200)
}

/**
 * Weight to aim for today: if every working set last time reached the target reps,
 * go up one step; otherwise stay where you were.
 */
export function suggestKg(prev: Pick<SetRow, 'kg' | 'reps' | 'warm'>[], targetReps: number, stepKg: number): number | undefined {
  const work = prev.filter((s) => !s.warm && (s.kg ?? 0) > 0)
  if (work.length === 0) return undefined
  const top = Math.max(...work.map((s) => s.kg!))
  const allHit = targetReps > 0 && work.every((s) => (s.reps ?? 0) >= targetReps)
  return allHit ? top + stepKg : top
}

type Clock = Pick<import('../db/types').Workout, 'clockStart' | 'clockMs'>

/** Time on the workout clock. The clock only runs between Start and Pause. */
export function workoutElapsedMs(w: Clock, now: number): number {
  return (w.clockMs ?? 0) + (w.clockStart != null ? Math.max(0, now - w.clockStart) : 0)
}

/** Has the clock ever been started? */
export const clockUsed = (w: Clock): boolean => w.clockStart != null || (w.clockMs ?? 0) > 0

/**
 * How long a finished workout lasted: the clock when it was used; otherwise the longer of
 * "first logged set → finish" and the time typed into timed sets (a 30-minute walk logged
 * afterwards is still 30 minutes).
 */
export function workoutDurationMs(w: Clock, firstSetAt: number | undefined, now: number, loggedMs = 0): number {
  if (clockUsed(w)) return workoutElapsedMs(w, now)
  return Math.max(firstSetAt != null ? Math.max(0, now - firstSetAt) : 0, loggedMs)
}

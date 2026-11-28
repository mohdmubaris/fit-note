import type { SetRow } from '../db/types'

export type Perf = Pick<SetRow, 'kg' | 'reps' | 'seconds' | 'meters' | 'warm'>

/** Estimated one-rep max (Epley). One rep is the weight itself. */
export function epley1RM(kg: number, reps: number): number {
  if (kg <= 0 || reps <= 0) return 0
  return reps === 1 ? kg : kg * (1 + reps / 30)
}

/** What kind of effort a set is, so only like is compared with like. */
export function perfKind(s: Perf): 'load' | 'reps' | 'distance' | 'time' | 'none' {
  if ((s.kg ?? 0) > 0 && (s.reps ?? 0) > 0) return 'load'
  if ((s.reps ?? 0) > 0) return 'reps'
  if ((s.meters ?? 0) > 0) return 'distance'
  if ((s.seconds ?? 0) > 0) return 'time'
  return 'none'
}

export function perfScore(s: Perf): number {
  switch (perfKind(s)) {
    case 'load': return epley1RM(s.kg!, s.reps!)
    case 'reps': return s.reps!
    case 'distance': return s.meters!
    case 'time': return s.seconds!
    default: return 0
  }
}

/**
 * A set is a personal record when it beats every earlier set of the same kind.
 * The very first time you do an exercise is a baseline, not a PR. Warm-ups never count.
 */
export function isPR(candidate: Perf, history: Perf[]): boolean {
  if (candidate.warm) return false
  const kind = perfKind(candidate)
  if (kind === 'none') return false
  const earlier = history.filter((h) => !h.warm && perfKind(h) === kind)
  if (earlier.length === 0) return false
  const best = Math.max(...earlier.map(perfScore))
  return perfScore(candidate) > best + 1e-9
}

/** The best set in a list (highest score of its kind), or undefined. */
export function bestSet<T extends Perf>(sets: T[]): T | undefined {
  let best: T | undefined
  for (const s of sets) {
    if (s.warm || perfKind(s) === 'none') continue
    if (!best || perfScore(s) > perfScore(best)) best = s
  }
  return best
}

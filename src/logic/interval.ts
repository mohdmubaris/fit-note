export interface IntervalConfig { work: number; rest: number; rounds: number; prepare: number }

export const INTERVAL_PRESETS: { id: string; name: string; emoji: string; config: IntervalConfig }[] = [
  { id: 'tabata', name: 'Tabata', emoji: '⚡', config: { work: 20, rest: 10, rounds: 8, prepare: 5 } },
  { id: 'emom', name: 'EMOM 10', emoji: '⏱', config: { work: 60, rest: 0, rounds: 10, prepare: 5 } },
  { id: 'hiit', name: 'HIIT 30/30', emoji: '🔥', config: { work: 30, rest: 30, rounds: 10, prepare: 5 } },
  { id: 'boxing', name: 'Rounds 3 min', emoji: '🥊', config: { work: 180, rest: 60, rounds: 6, prepare: 10 } },
]

export interface IntervalState {
  phase: 'prepare' | 'work' | 'rest' | 'done'
  /** 1-based round, 0 while preparing */
  round: number
  /** seconds left in this phase (rounded up) */
  left: number
  /** 0..1 through this phase */
  progress: number
}

/** The last round has no rest after it. */
export function totalSeconds(c: IntervalConfig): number {
  return c.prepare + c.rounds * c.work + Math.max(0, c.rounds - 1) * c.rest
}

/** Where the timer is after `elapsed` seconds. */
export function intervalState(c: IntervalConfig, elapsed: number): IntervalState {
  let t = Math.max(0, elapsed)
  const mk = (phase: IntervalState['phase'], round: number, len: number): IntervalState =>
    ({ phase, round, left: Math.max(0, Math.ceil(len - t)), progress: len > 0 ? Math.min(1, t / len) : 1 })
  if (t < c.prepare) return mk('prepare', 0, c.prepare)
  t -= c.prepare
  for (let r = 1; r <= c.rounds; r++) {
    if (t < c.work) return mk('work', r, c.work)
    t -= c.work
    if (r < c.rounds) {
      if (t < c.rest) return mk('rest', r, c.rest)
      t -= c.rest
    }
  }
  return { phase: 'done', round: c.rounds, left: 0, progress: 1 }
}

/** 1RM percentages with the reps you can usually do at each (Epley, rounded). */
export function percentTable(oneRm: number): { pct: number; weight: number; reps: number }[] {
  return [100, 95, 90, 85, 80, 75, 70, 65, 60].map((pct) => ({
    pct,
    weight: (oneRm * pct) / 100,
    reps: pct === 100 ? 1 : Math.max(1, Math.round(30 * (100 / pct - 1))),
  }))
}

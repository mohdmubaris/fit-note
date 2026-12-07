import type { Exercise, Muscle, PlanDay, SetRow } from '../db/types'
import { DAY, startOfWeek } from './dates'

/** Hours for a muscle to be fully fresh again after hard work. */
export const RECOVER_HOURS: Record<Muscle, number> = {
  chest: 72, back: 72, quads: 72, hamstrings: 72, glutes: 72,
  shoulders: 48, biceps: 48, triceps: 48, calves: 48,
  forearms: 36, core: 36, full: 60, cardio: 24,
}
/** Muscles shown on the recovery screen (cardio / full body are not single muscles). */
export const TRACKED: Muscle[] = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'core', 'quads', 'hamstrings', 'glutes', 'calves']

const HOUR = 3_600_000
const POINTS_PER_SET = 9
const READY_AT = 85
const WINDOW = 96 * HOUR

export interface Load { at: number; impact: number }
export interface MuscleState { muscle: Muscle; pct: number; hoursLeft: number; ready: boolean }
type ExLite = Pick<Exercise, 'id' | 'muscles'>

/** 100 = fresh. Each recent set takes points away that fade back linearly over the recovery time. */
export function readinessAt(loads: Load[], recoverHours: number, now: number): number {
  const span = recoverHours * HOUR
  const fatigue = loads.reduce((sum, l) => (l.at <= now ? sum + POINTS_PER_SET * l.impact * Math.max(0, 1 - (now - l.at) / span) : sum), 0)
  return Math.round(Math.max(0, Math.min(100, 100 - fatigue)))
}

/** Primary muscle takes the full set, secondary muscles half. */
export function muscleLoads(sets: Pick<SetRow, 'exerciseId' | 'at' | 'warm'>[], exById: Map<number, ExLite>, now: number): Map<Muscle, Load[]> {
  const out = new Map<Muscle, Load[]>()
  for (const s of sets) {
    if (s.warm || s.at > now || now - s.at > WINDOW) continue
    const muscles = exById.get(s.exerciseId)?.muscles
    if (!muscles) continue
    muscles.forEach((m, i) => out.set(m, [...(out.get(m) ?? []), { at: s.at, impact: i === 0 ? 1 : 0.5 }]))
  }
  return out
}

export function muscleReadiness(sets: Pick<SetRow, 'exerciseId' | 'at' | 'warm'>[], exById: Map<number, ExLite>, now: number = Date.now()): MuscleState[] {
  const loads = muscleLoads(sets, exById, now)
  return TRACKED.map((muscle) => {
    const mine = loads.get(muscle) ?? []
    const pct = readinessAt(mine, RECOVER_HOURS[muscle], now)
    let hoursLeft = 0
    if (pct < READY_AT) {
      for (hoursLeft = 1; hoursLeft < 96; hoursLeft++) if (readinessAt(mine, RECOVER_HOURS[muscle], now + hoursLeft * HOUR) >= READY_AT) break
    }
    return { muscle, pct, hoursLeft, ready: pct >= READY_AT }
  })
}

/** One number for the whole body. */
export function overallReadiness(states: MuscleState[]): number {
  if (states.length === 0) return 100
  return Math.round(states.reduce((a, s) => a + s.pct, 0) / states.length)
}

/** How fresh the muscles a plan day needs are (average of its primary muscles). */
export function dayReadiness(day: PlanDay, exById: Map<number, ExLite>, states: MuscleState[]): number {
  const pct = new Map(states.map((s) => [s.muscle, s.pct]))
  const vals = day.items.map((it) => pct.get(exById.get(it.exerciseId)?.muscles[0] as Muscle)).filter((v): v is number => v != null)
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 100
}

/** The plan day whose muscles are freshest; ties go to the day that is next anyway. */
export function freshestDay(days: PlanDay[], nextIndex: number, exById: Map<number, ExLite>, states: MuscleState[]): { index: number; pct: number } | null {
  if (days.length === 0) return null
  let best = { index: nextIndex, pct: dayReadiness(days[nextIndex] ?? days[0], exById, states) }
  days.forEach((d, index) => {
    const pct = dayReadiness(d, exById, states)
    if (pct > best.pct + 5) best = { index, pct }
  })
  return best
}

/** Weeks in a row (ending this week or last) with at least `min` workouts — a deload hint after 5+. */
export function hardWeeksInRow(startTimes: number[], now: number = Date.now(), min = 3): number {
  const perWeek = new Map<number, number>()
  for (const t of startTimes) {
    const w = startOfWeek(t)
    perWeek.set(w, (perWeek.get(w) ?? 0) + 1)
  }
  let week = startOfWeek(now)
  if ((perWeek.get(week) ?? 0) < min) week = startOfWeek(week - DAY) // this week may still be in progress
  let n = 0
  while ((perWeek.get(week) ?? 0) >= min) {
    n++
    week = startOfWeek(week - DAY)
  }
  return n
}

/** "Ready", "~6 h", "1 day", "2 days" */
export function waitLabel(s: MuscleState): string {
  if (s.ready) return 'Ready'
  if (s.hoursLeft < 12) return `~${s.hoursLeft} h`
  const days = Math.ceil(s.hoursLeft / 24)
  return days === 1 ? '1 day' : `${days} days`
}

// The small JSON the web app hands to widgets, tiles and the desktop bubble.
// Shape is fixed by docs/NATIVE-CONTRACT.md §2.

export interface RingValue { value: number; goal: number; unit: string }
export interface Summary {
  v: 1
  updatedAt: number
  date: string
  rings: { move: RingValue; workout: RingValue; steps: RingValue; water: RingValue }
  streak: number
  week: { done: number; target: number; days: boolean[] }
  next: { name: string; exercises: number; minutes: number } | null
  weight: { value: number; unit: 'kg' | 'lb'; trend: number[] } | null
  rest: { endsAt: number; total: number } | null
  glassMl: number
  hideNumbers: boolean
  // ---- v2 (contract §2b): all optional
  food?: { kcal: number; goal: number; protein: number; proteinGoal: number }
  meal?: { name: string; text: string; kcal: number } | null
  active?: { name: string; exercise: string; setsDone: number; setsTotal: number; startedAt: number | null; paused: boolean } | null
  last?: { name: string; date: string; minutes: number; volume: number; unit: 'kg' | 'lb' } | null
  prsWeek?: number
  bmi?: number | null
  distance?: { value: number; unit: 'km' | 'mi' }
}

/** The v2 extras, already in display units. */
export type SummaryExtra = Pick<Summary, 'food' | 'meal' | 'active' | 'last' | 'prsWeek' | 'bmi' | 'distance'>

/** Distance walked for a step count: stride is about 41.5 % of height (0.75 m when height is unknown). */
export function stepsDistance(steps: number, heightCm: number | null, unit: 'km' | 'mi'): { value: number; unit: 'km' | 'mi' } {
  const m = Math.max(0, steps) * (heightCm ? (heightCm / 100) * 0.415 : 0.75)
  return { value: Math.round((unit === 'mi' ? m / 1609.344 : m / 1000) * 10) / 10, unit }
}

export interface SummaryInput {
  now: number
  date: string
  kcal: number
  minutes: number
  steps: number
  waterMl: number
  goals: { move: number; workout: number; steps: number; water: number }
  streak: number
  weekDays: boolean[]
  weeklyTarget: number
  next: Summary['next']
  weightsKg: number[]
  weightUnit: 'kg' | 'lb'
  rest: Summary['rest']
  glassMl: number
  hideNumbers: boolean
  extra?: SummaryExtra
}

const LB = 2.2046226218
const r1 = (v: number) => Math.round(v * 10) / 10

export function buildSummary(i: SummaryInput): Summary {
  const conv = (kg: number) => r1(i.weightUnit === 'lb' ? kg * LB : kg)
  const trend = i.weightsKg.slice(-12).map(conv)
  return {
    v: 1,
    updatedAt: i.now,
    date: i.date,
    rings: {
      move: { value: Math.round(i.kcal), goal: i.goals.move, unit: 'kcal' },
      workout: { value: Math.round(i.minutes), goal: i.goals.workout, unit: 'min' },
      steps: { value: Math.round(i.steps), goal: i.goals.steps, unit: 'steps' },
      water: { value: Math.round(i.waterMl), goal: i.goals.water, unit: 'ml' },
    },
    streak: i.streak,
    week: { done: i.weekDays.filter(Boolean).length, target: i.weeklyTarget, days: i.weekDays.slice(0, 7) },
    next: i.next,
    weight: trend.length ? { value: trend[trend.length - 1], unit: i.weightUnit, trend } : null,
    rest: i.rest && i.rest.endsAt > i.now ? i.rest : null,
    glassMl: i.glassMl,
    hideNumbers: i.hideNumbers,
    ...i.extra,
  }
}

const OPEN = ['workout', 'water', 'progress', 'diet', 'body', 'today', 'steps'] as const
export type OpenScreen = (typeof OPEN)[number]

export type Action =
  | { type: 'start' }
  | { type: 'water'; ml: number }
  | { type: 'weight'; kg: number }
  | { type: 'rest'; delta: number }
  | { type: 'restSkip' }
  | { type: 'setDone' }
  | { type: 'clockToggle' }
  | { type: 'open'; screen: OpenScreen }

/**
 * Parses an action string from a widget, tile, shortcut or deep link (contract §3).
 * Anything unknown or out of range is ignored — these strings come from outside the app.
 */
export function parseAction(raw: string): Action | null {
  const s = raw.trim().replace(/^fitnote:\/\/action\//i, '')
  if (s === 'start') return { type: 'start' }
  if (s === 'set:done') return { type: 'setDone' }
  if (s === 'clock:toggle') return { type: 'clockToggle' }
  if (s === 'rest:skip') return { type: 'restSkip' }
  const [head, arg = ''] = s.split(':')
  if (!/^[+-]?\d+(\.\d+)?$/.test(arg) && head !== 'open') return null
  const n = Number(arg)
  if (head === 'water') return Number.isInteger(n) && n >= 10 && n <= 5000 ? { type: 'water', ml: n } : null
  if (head === 'weight') return n >= 20 && n <= 400 ? { type: 'weight', kg: n } : null
  if (head === 'rest') return Number.isInteger(n) && Math.abs(n) >= 5 && Math.abs(n) <= 300 ? { type: 'rest', delta: n } : null
  if (head === 'open' && (OPEN as readonly string[]).includes(arg)) return { type: 'open', screen: arg as OpenScreen }
  return null
}

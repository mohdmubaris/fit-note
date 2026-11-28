/**
 * One place for every Fit Note reminder:
 *  - each kind can be turned on/off, marked Priority (Android) / Time Sensitive (iPhone) and given its own tone
 *  - quiet hours and "Pause all" hold back everything except the rest timer
 *  - phones: reminders are scheduled ON the phone, so they arrive while the app is closed
 *  - website / Windows: a light in-page timer shows them while the app is open
 *
 * `planNotifications` is pure (easy to test); `applySchedule` hands the plan to the platform.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

// ───────── kinds ─────────
export type NotifKind = 'workout' | 'plan' | 'rest' | 'streak' | 'meals' | 'food' | 'water' | 'steps' | 'weigh' | 'summary'

export const NOTIF_KINDS: { kind: NotifKind; emoji: string; title: string; sub: string }[] = [
  { kind: 'workout', emoji: '🏋️', title: 'Workout days', sub: 'A nudge on the days you train' },
  { kind: 'plan', emoji: '🗓', title: "Today's plan", sub: 'In the morning: what is planned today' },
  { kind: 'rest', emoji: '⏱', title: 'Rest timer', sub: 'When your rest is over' },
  { kind: 'streak', emoji: '🔥', title: 'Streak', sub: 'Only on evenings your streak needs a workout' },
  { kind: 'meals', emoji: '🍽', title: 'Meals', sub: 'Breakfast, lunch, snack and dinner' },
  { kind: 'food', emoji: '📝', title: 'Food log', sub: 'In the evening, only if nothing is logged' },
  { kind: 'water', emoji: '💧', title: 'Water', sub: 'A sip now and then through the day' },
  { kind: 'steps', emoji: '👣', title: 'Steps', sub: 'Afternoon, only when under half your goal' },
  { kind: 'weigh', emoji: '⚖️', title: 'Weekly weigh-in', sub: 'Once a week, at your time' },
  { kind: 'summary', emoji: '📊', title: 'Weekly summary', sub: 'Your week in one line' },
]

// ───────── tones ─────────
/** Fit Note's own tones (bundled in the apps — iPhone can only play sounds that ship inside the app). */
export const TONES = [
  { key: 'soft', name: 'Soft', emoji: '🌙' },
  { key: 'chime', name: 'Chime', emoji: '🎐' },
  { key: 'bell', name: 'Bell', emoji: '🔔' },
  { key: 'drop', name: 'Water drop', emoji: '💧' },
  { key: 'pop', name: 'Pop', emoji: '🫧' },
  { key: 'coin', name: 'Coin', emoji: '🪙' },
  { key: 'cash', name: 'Cash register', emoji: '💵' },
  { key: 'alert', name: 'Alert', emoji: '⏰' },
  { key: 'silent', name: 'Silent', emoji: '🔕' },
] as const
export type ToneKey = (typeof TONES)[number]['key']
export const DEFAULT_TONE: ToneKey = 'soft'

const isTone = (v: unknown): v is ToneKey => TONES.some((t) => t.key === v)
export const toneName = (key: ToneKey): string => TONES.find((t) => t.key === key)?.name ?? 'Soft'
export const toneEmoji = (key: ToneKey): string => TONES.find((t) => t.key === key)?.emoji ?? '🌙'
/** File name shared by web (`tones/`), Android (`res/raw`) and iOS (app bundle). */
export const toneFile = (key: ToneKey): string => `fn_${key}.wav`

// ───────── settings ─────────
export interface KindPref {
  on: boolean
  /** Android high-importance channel / iOS Time Sensitive. */
  priority: boolean
  sound: ToneKey
}

export const MEALS = [
  { key: 'breakfast', label: 'Breakfast', emoji: '🍳' },
  { key: 'lunch', label: 'Lunch', emoji: '🍽' },
  { key: 'snack', label: 'Snack', emoji: '🍎' },
  { key: 'dinner', label: 'Dinner', emoji: '🍲' },
] as const
export type MealKey = (typeof MEALS)[number]['key']
export interface MealTime { on: boolean; at: string }

/** "Pause all" with no end date. */
export const PAUSE_FOREVER = Number.MAX_SAFE_INTEGER

export interface Reminders {
  kinds: Record<NotifKind, KindPref>
  /** `days`: 0 = Sunday … 6 = Saturday. */
  workout: { at: string; days: number[] }
  /** Morning-of reminder of today's planned workout (same training days as `workout`). */
  plan: { at: string }
  water: { start: string; end: string; everyHours: number }
  streak: { at: string }
  weigh: { day: number; at: string }
  meals: Record<MealKey, MealTime>
  food: { at: string }
  steps: { at: string }
  summary: { day: number; at: string }
  /** Nothing (except `rest`) is delivered before this time (ms). `null` = not paused, `PAUSE_FOREVER` = until switched back on. */
  pausedUntil: number | null
  /** May cross midnight. Holds back everything except `rest`. */
  quiet: { on: boolean; start: string; end: string }
}

export const DEFAULT_REMINDERS: Reminders = {
  kinds: {
    workout: { on: true, priority: false, sound: DEFAULT_TONE },
    water: { on: false, priority: false, sound: DEFAULT_TONE },
    rest: { on: true, priority: true, sound: DEFAULT_TONE },
    streak: { on: true, priority: false, sound: DEFAULT_TONE },
    weigh: { on: false, priority: false, sound: DEFAULT_TONE },
    plan: { on: false, priority: false, sound: DEFAULT_TONE },
    meals: { on: false, priority: false, sound: DEFAULT_TONE },
    food: { on: false, priority: false, sound: DEFAULT_TONE },
    steps: { on: false, priority: false, sound: DEFAULT_TONE },
    summary: { on: true, priority: false, sound: DEFAULT_TONE },
  },
  workout: { at: '18:00', days: [1, 2, 3, 4, 5] },
  plan: { at: '07:30' },
  water: { start: '09:00', end: '21:00', everyHours: 2 },
  streak: { at: '20:00' },
  weigh: { day: 1, at: '08:00' },
  meals: {
    breakfast: { on: true, at: '08:00' },
    lunch: { on: true, at: '13:00' },
    snack: { on: true, at: '16:30' },
    dinner: { on: true, at: '19:30' },
  },
  food: { at: '20:30' },
  steps: { at: '15:00' },
  summary: { day: 0, at: '18:00' },
  pausedUntil: null,
  quiet: { on: false, start: '22:00', end: '07:00' },
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const time = (v: unknown, fallback: string): string => (typeof v === 'string' && HHMM.test(v) ? v : fallback)
const int = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

/**
 * Turns whatever is stored (older version, partly filled, hand-edited backup) into valid settings.
 * Anything missing — e.g. kinds added in a later version — gets its default; nothing the user set is lost.
 */
export function normalizeReminders(raw: unknown): Reminders {
  const r = obj(raw)
  const d = DEFAULT_REMINDERS
  const kindsRaw = obj(r.kinds)
  const kinds = {} as Record<NotifKind, KindPref>
  for (const { kind } of NOTIF_KINDS) {
    const k = obj(kindsRaw[kind])
    kinds[kind] = {
      on: typeof k.on === 'boolean' ? k.on : d.kinds[kind].on,
      priority: typeof k.priority === 'boolean' ? k.priority : d.kinds[kind].priority,
      sound: isTone(k.sound) ? k.sound : d.kinds[kind].sound,
    }
  }
  const workout = obj(r.workout)
  const water = obj(r.water)
  const streak = obj(r.streak)
  const weigh = obj(r.weigh)
  const quiet = obj(r.quiet)
  const plan = obj(r.plan)
  const mealsRaw = obj(r.meals)
  const food = obj(r.food)
  const steps = obj(r.steps)
  const summary = obj(r.summary)
  const meals = {} as Record<MealKey, MealTime>
  for (const { key } of MEALS) {
    const m = obj(mealsRaw[key])
    meals[key] = { on: typeof m.on === 'boolean' ? m.on : d.meals[key].on, at: time(m.at, d.meals[key].at) }
  }
  const paused = typeof r.pausedUntil === 'number' && Number.isFinite(r.pausedUntil) && r.pausedUntil > 0 ? Math.min(r.pausedUntil, PAUSE_FOREVER) : null
  const days = Array.isArray(workout.days)
    ? [...new Set(workout.days.filter((x): x is number => Number.isInteger(x) && x >= 0 && x <= 6))].sort((a, b) => a - b)
    : d.workout.days
  return {
    kinds,
    workout: { at: time(workout.at, d.workout.at), days },
    plan: { at: time(plan.at, d.plan.at) },
    water: { start: time(water.start, d.water.start), end: time(water.end, d.water.end), everyHours: int(water.everyHours, 1, 12, d.water.everyHours) },
    streak: { at: time(streak.at, d.streak.at) },
    weigh: { day: int(weigh.day, 0, 6, d.weigh.day), at: time(weigh.at, d.weigh.at) },
    meals,
    food: { at: time(food.at, d.food.at) },
    steps: { at: time(steps.at, d.steps.at) },
    summary: { day: int(summary.day, 0, 6, d.summary.day), at: time(summary.at, d.summary.at) },
    pausedUntil: paused,
    quiet: { on: typeof quiet.on === 'boolean' ? quiet.on : d.quiet.on, start: time(quiet.start, d.quiet.start), end: time(quiet.end, d.quiet.end) },
  }
}

/** Everything lives under ONE key of the Dexie `settings` table. */
export const REMINDERS_KEY = 'reminders'

export async function loadReminders(): Promise<Reminders> {
  return normalizeReminders((await db.settings.get(REMINDERS_KEY))?.value)
}

export async function saveReminders(next: Reminders): Promise<void> {
  await db.settings.put({ key: REMINDERS_KEY, value: normalizeReminders(next) })
}

/** Live reminder settings; `undefined` while the first read is in flight. */
export function useReminders(): Reminders | undefined {
  return useLiveQuery(loadReminders, [])
}

// ───────── time helpers ─────────
const mins = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

/** Is this moment inside quiet hours (which may cross midnight)? */
export function inQuiet(s: Pick<Reminders, 'quiet'>, d: Date): boolean {
  if (!s.quiet.on) return false
  const t = d.getHours() * 60 + d.getMinutes()
  const a = mins(s.quiet.start)
  const b = mins(s.quiet.end)
  if (a === b) return false
  return a < b ? t >= a && t < b : t >= a || t < b
}

/** Are reminders paused at this moment? */
export function isPaused(s: Pick<Reminders, 'pausedUntil'>, at: Date | number = Date.now()): boolean {
  return s.pausedUntil != null && (typeof at === 'number' ? at : at.getTime()) < s.pausedUntil
}

/** The three "Pause all" choices → the `pausedUntil` value to store. */
export function pauseUntil(choice: 'tomorrow' | 'week' | 'forever', now: Date = new Date()): number {
  if (choice === 'forever') return PAUSE_FOREVER
  if (choice === 'week') return now.getTime() + 7 * 86_400_000
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() // tomorrow 00:00
}

/** Minutes after midnight of each water reminder (start, start + N h, … up to and including end). */
export function waterSlots(w: Reminders['water']): number[] {
  const out: number[] = []
  const end = mins(w.end)
  const step = Math.max(1, Math.round(w.everyHours)) * 60
  for (let t = mins(w.start); t <= end && out.length < 24; t += step) out.push(t)
  return out
}

// ───────── the plan (pure) ─────────
/** What the app knows right now. Everything is optional: with `{}` the plan is simply less personal. */
export interface NotifyContext {
  /** Names of the next planned workout days, soonest first ("Push day", "Pull day", …). */
  upcoming?: string[]
  /** A workout was logged today → no workout nudge and no streak nudge today. */
  trainedToday?: boolean
  /** Current streak in days (as shown on Today). */
  streak?: number
  /** Water logged today and the daily goal, in ml → today's water reminders stop once the goal is reached. */
  waterMl?: number
  waterGoalMl?: number
  /** A body weight was logged today → no weigh-in reminder today. */
  weighedToday?: boolean
  /** A rest timer is running and ends at this time (ms). */
  restEndsAt?: number
  /**
   * The active diet's meals. Matched to Breakfast / Lunch / Snack / Dinner by name (case-insensitive);
   * `text` is a short list of what's on the plate ("Rice, chicken, vegetables").
   */
  meals?: { name: string; text?: string; kcal?: number }[]
  /** Names of the meals already ticked today → no reminder for those today. */
  mealsTicked?: string[]
  /** Some food was logged today → no evening "log your food" nudge today. */
  foodLoggedToday?: boolean
  /** Steps so far today and the daily goal → afternoon nudge only when under half. Without both, no nudge. */
  steps?: number
  stepsGoal?: number
  /** This week's numbers for the weekly summary. `volume` is in `unit` (default "kg"). */
  week?: { workouts: number; volume?: number; unit?: string; prs?: number }
}

export interface PlannedNotification {
  id: number
  kind: NotifKind
  at: Date
  title: string
  body: string
  sound: ToneKey
  priority: boolean
}

/** How far ahead reminders are scheduled; opening the app tops the plan up again. */
export const HORIZON_DAYS = 7
/** iPhone keeps at most 64 pending notifications per app — stay under it (soonest first). */
export const MAX_PLANNED = 60

const ID_BASE = 7_000_000
const ID_END = 8_000_000
const KIND_CODE: Record<NotifKind, number> = { workout: 0, water: 1, streak: 2, weigh: 3, meals: 4, food: 5, steps: 6, summary: 7, plan: 8, rest: 9 }
export const REST_ID = ID_BASE + KIND_CODE.rest * 100_000
/** Test notifications: one fixed id per kind, next to the rest id. */
const testId = (kind: NotifKind): number => REST_ID + 1 + KIND_CODE[kind]

/** Same kind + same calendar day + same slot → same id, so scheduling again replaces instead of duplicating. */
export function notifId(kind: NotifKind, day: Date, slot = 0): number {
  if (kind === 'rest') return REST_ID
  const dayNo = Math.round(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86_400_000) % 1000
  return ID_BASE + KIND_CODE[kind] * 100_000 + dayNo * 100 + slot
}
export const isOurId = (id: number): boolean => id >= ID_BASE && id < ID_END

const WATER_LINES = [
  'A quick sip keeps you going.',
  'Small sips add up.',
  'Your muscles say thanks 🙌',
  'Tap to log it when you are done.',
]
const MEAL_LINES: Record<MealKey, string> = {
  breakfast: 'A good start to the day.',
  lunch: 'Time to refuel.',
  snack: 'A little something keeps you going.',
  dinner: 'Enjoy your evening meal.',
}
const REST_COPY = { title: 'Rest done — go! 💪', body: 'Time for your next set.' }
const num = (n: number): string => Math.round(n).toLocaleString('en-US')
const same = (a: string, key: MealKey): boolean => a.trim().toLowerCase().startsWith(key)

/** "Lunch time 🍽" + what the active diet says for that meal (or a plain friendly line). */
export function mealCopy(key: MealKey, context: NotifyContext): { title: string; body: string } {
  const m = MEALS.find((x) => x.key === key)!
  const meal = context.meals?.find((x) => same(x.name, key))
  const text = meal?.text?.trim()
  const kcal = meal?.kcal != null && meal.kcal > 0 ? `${num(meal.kcal)} kcal` : ''
  return { title: `${m.label} time ${m.emoji}`, body: text && kcal ? `${text} — ${kcal}` : text || kcal || MEAL_LINES[key] }
}

/** "Your week 💪" + "4 workouts · 24,860 kg · 2 PRs" — or a kind line when there was no workout. */
export function summaryCopy(week: NotifyContext['week']): { title: string; body: string } {
  if (!week || !(week.workouts > 0)) return { title: 'A fresh week starts today 🌱', body: 'Ready when you are.' }
  const parts = [`${num(week.workouts)} ${week.workouts === 1 ? 'workout' : 'workouts'}`]
  if (week.volume != null && week.volume > 0) parts.push(`${num(week.volume)} ${week.unit ?? 'kg'}`)
  if (week.prs != null && week.prs > 0) parts.push(`${num(week.prs)} ${week.prs === 1 ? 'PR' : 'PRs'}`)
  return { title: 'Your week 💪', body: parts.join(' · ') }
}

export function planNotifications(settings: Reminders, context: NotifyContext, now: Date): PlannedNotification[] {
  const out: PlannedNotification[] = []
  const nowMs = now.getTime()
  const until = nowMs + HORIZON_DAYS * 86_400_000
  /** Local time `minutes` after midnight, `offset` days from today (DST-safe). */
  const on = (offset: number, minutes: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, Math.floor(minutes / 60), minutes % 60, 0, 0)
  const add = (kind: NotifKind, at: Date, title: string, body: string, slot = 0) => {
    const k = settings.kinds[kind]
    if (!k.on) return
    const t = at.getTime()
    if (!(t > nowMs && t <= until)) return
    // quiet hours and "Pause all" hold back everything except the rest timer the user just started
    if (kind !== 'rest' && (inQuiet(settings, at) || isPaused(settings, t))) return
    out.push({ id: notifId(kind, at, slot), kind, at, title, body, sound: k.sound, priority: k.priority })
  }

  // Rest timer: scheduled on the phone the moment rest starts, so it rings with the screen off.
  if (context.restEndsAt != null) add('rest', new Date(context.restEndsAt), REST_COPY.title, REST_COPY.body)

  const slots = waterSlots(settings.water)
  const waterDone = context.waterGoalMl != null && context.waterGoalMl > 0 && (context.waterMl ?? 0) >= context.waterGoalMl
  const ticked = context.mealsTicked ?? []
  const summary = summaryCopy(context.week)
  let nextName = 0

  for (let offset = 0; offset <= HORIZON_DAYS; offset++) {
    const today = offset === 0
    const weekday = on(offset, 0).getDay()

    // Training days: the morning "today's plan" reminder and the nudge at the user's workout time
    if (settings.workout.days.includes(weekday) && !(today && context.trainedToday)) {
      const name = context.upcoming?.[nextName++]?.trim()
      add('plan', on(offset, mins(settings.plan.at)), name ? `Today: ${name} 🗓` : 'Workout day today 🗓', 'Ready when you are')
      add('workout', on(offset, mins(settings.workout.at)), name ? `${name} today 💪` : 'Workout day 💪', 'Ready when you are')
    }

    // Meals: each with its own time; today's are skipped once ticked
    MEALS.forEach(({ key }, i) => {
      const m = settings.meals[key]
      if (!m.on || (today && ticked.some((t) => same(t, key)))) return
      const copy = mealCopy(key, context)
      add('meals', on(offset, mins(m.at)), copy.title, copy.body, i)
    })

    // Food log: one gentle evening nudge, not on a day something is already logged
    if (!(today && context.foodLoggedToday)) {
      add('food', on(offset, mins(settings.food.at)), 'Log today’s food? 📝', 'A minute now keeps your day complete.')
    }

    // Water, every N hours inside the window
    if (!(today && waterDone)) {
      slots.forEach((m, i) => add('water', on(offset, m), 'Time for a glass of water 💧', WATER_LINES[(offset + i) % WATER_LINES.length], i))
    }

    // Weekly weigh-in
    if (weekday === settings.weigh.day && !(today && context.weighedToday)) {
      add('weigh', on(offset, mins(settings.weigh.at)), 'Weigh-in day ⚖️', 'Step on the scale when you have a moment.')
    }

    // Weekly summary
    if (weekday === settings.summary.day) add('summary', on(offset, mins(settings.summary.at)), summary.title, summary.body)
  }

  // Steps: today only (later days are unknown), and only when under half the goal.
  if (context.steps != null && context.stepsGoal != null && context.stepsGoal > 0 && context.steps < context.stepsGoal / 2) {
    add('steps', on(0, mins(settings.steps.at)), 'Time for a short walk? 👣', `${num(context.steps)} of ${num(context.stepsGoal)} steps so far — a few minutes add up.`)
  }

  // Streak: only on the one evening it would otherwise end.
  //  - not trained yet today → tonight;  - trained today → tomorrow evening (re-planned as soon as tomorrow's workout is logged)
  const streak = context.streak ?? 0
  if (streak > 0) {
    const at = on(context.trainedToday ? 1 : 0, mins(settings.streak.at))
    add('streak', at, `${streak} ${streak === 1 ? 'day' : 'days'} in a row 🔥`, 'A short session today keeps it going. Ready when you are.')
  }

  // Soonest first; anything beyond the cap is picked up the next time the app opens.
  out.sort((a, b) => a.at.getTime() - b.at.getTime() || a.id - b.id)
  return out.slice(0, MAX_PLANNED)
}

/** What a test notification of this kind says — the same copy the real one uses. */
export function sampleCopy(kind: NotifKind, context: NotifyContext = {}): { title: string; body: string } {
  switch (kind) {
    case 'workout': { const n = context.upcoming?.[0]?.trim(); return { title: n ? `${n} today 💪` : 'Workout day 💪', body: 'Ready when you are' } }
    case 'plan': { const n = context.upcoming?.[0]?.trim(); return { title: n ? `Today: ${n} 🗓` : 'Workout day today 🗓', body: 'Ready when you are' } }
    case 'rest': return REST_COPY
    case 'streak': { const s = Math.max(1, context.streak ?? 3); return { title: `${s} ${s === 1 ? 'day' : 'days'} in a row 🔥`, body: 'A short session today keeps it going. Ready when you are.' } }
    case 'meals': return mealCopy('lunch', context)
    case 'food': return { title: 'Log today’s food? 📝', body: 'A minute now keeps your day complete.' }
    case 'water': return { title: 'Time for a glass of water 💧', body: WATER_LINES[0] }
    case 'steps': return { title: 'Time for a short walk? 👣', body: `${num(context.steps ?? 3200)} of ${num(context.stepsGoal ?? 8000)} steps so far — a few minutes add up.` }
    case 'weigh': return { title: 'Weigh-in day ⚖️', body: 'Step on the scale when you have a moment.' }
    case 'summary': return summaryCopy(context.week ?? { workouts: 4, volume: 24860, prs: 2 })
  }
}

// ───────── platform ─────────
interface CapGlobal { isNativePlatform?: () => boolean; getPlatform?: () => string }
const cap = (): CapGlobal | undefined => (globalThis as { Capacitor?: CapGlobal }).Capacitor
export const isNative = (): boolean => !!cap()?.isNativePlatform?.()
export const platform = (): 'ios' | 'android' | 'web' => {
  const p = cap()?.getPlatform?.()
  return p === 'ios' || p === 'android' ? p : 'web'
}
const ln = async () => (await import('@capacitor/local-notifications')).LocalNotifications

export type PermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported'

/** Current notification permission. Never shows a prompt. */
export async function permissionState(): Promise<PermissionState> {
  if (isNative()) {
    try {
      const r = await (await ln()).checkPermissions()
      return r.display === 'granted' ? 'granted' : r.display === 'denied' ? 'denied' : 'prompt'
    } catch { return 'unsupported' }
  }
  if (typeof Notification === 'undefined') return 'unsupported' // e.g. iPhone Safari before "Add to Home Screen"
  return Notification.permission === 'default' ? 'prompt' : Notification.permission
}

/**
 * Asks for permission if it hasn't been decided yet (Android 13+ `POST_NOTIFICATIONS` dialog, the iOS alert,
 * or the browser prompt). Call it only from a user tap.
 */
export async function ensurePermission(): Promise<PermissionState> {
  const state = await permissionState()
  if (state !== 'prompt') return state
  try {
    if (isNative()) {
      const r = await (await ln()).requestPermissions()
      return r.display === 'granted' ? 'granted' : 'denied'
    }
    const r = await Notification.requestPermission()
    return r === 'default' ? 'prompt' : r
  } catch { return 'unsupported' }
}

/** Plays a bundled tone inside the app (settings preview; website / Windows when a reminder fires). */
export async function playTone(key: ToneKey): Promise<void> {
  if (key === 'silent' || typeof Audio === 'undefined') return
  try {
    const a = new Audio(new URL(`tones/${toneFile(key)}`, document.baseURI).href)
    a.volume = 0.8
    await a.play()
  } catch { /* autoplay blocked or file missing */ }
}

// Android fixes a channel's sound and importance when it is created → one channel per (importance, tone).
const channels = new Set<string>()
async function channelFor(sound: ToneKey, priority: boolean): Promise<string> {
  const id = `fit_${priority ? 'hi' : 'std'}_${sound}`
  if (!channels.has(id)) {
    await (await ln()).createChannel({
      id,
      name: `${priority ? 'Priority' : 'Reminders'} · ${toneName(sound)}`,
      description: priority ? 'Pops up on screen' : 'Arrives quietly in the shade',
      importance: priority ? 5 : 3,
      visibility: 1,
      vibration: priority && sound !== 'silent',
      sound: toneFile(sound), // res/raw/fn_<tone>.wav
    })
    channels.add(id)
  }
  return id
}

async function toNative(n: PlannedNotification, at: Date | null) {
  const android = platform() === 'android'
  return {
    id: n.id,
    title: n.title,
    body: n.body,
    sound: toneFile(n.sound), // iOS: file in the app bundle; Android < 8: res/raw
    channelId: android ? await channelFor(n.sound, n.priority) : undefined,
    interruptionLevel: (n.priority ? 'timeSensitive' : 'active') as 'timeSensitive' | 'active',
    schedule: at ? { at, allowWhileIdle: true } : undefined,
    extra: { kind: n.kind },
  }
}

async function cancelNative(keep: (id: number) => boolean = () => false): Promise<void> {
  const LN = await ln()
  const pending = await LN.getPending().catch(() => ({ notifications: [] as { id: number }[] }))
  const mine = pending.notifications.filter((x) => isOurId(x.id) && !keep(x.id)).map((x) => ({ id: x.id }))
  if (mine.length) await LN.cancel({ notifications: mine }).catch(() => {})
}

/** Website / Windows: show one now (tone + system notification when allowed). */
async function showWeb(n: Pick<PlannedNotification, 'kind' | 'title' | 'body' | 'sound'>): Promise<boolean> {
  void playTone(n.sound)
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false
  const options: NotificationOptions = { body: n.body, tag: `fitnote-${n.kind}`, silent: true, icon: new URL('icon-192.png', document.baseURI).href }
  try {
    // Android Chrome only allows notifications through a service worker
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) await reg.showNotification(n.title, options)
    else new Notification(n.title, options)
    return true
  } catch { return false }
}

// ───────── scheduling ─────────
let lastContext: NotifyContext = {}
let restEndsAt: number | undefined
let lastKey = ''
let webTimers: ReturnType<typeof setTimeout>[] = []
let queue: Promise<unknown> = Promise.resolve()

/**
 * Cancels Fit Note's pending reminders and schedules the current plan again.
 * Cheap and safe to call often (app start, coming back to the app, after a workout / water / weight is logged,
 * after reminder settings change). Call it without arguments to reuse the last context. Never asks for permission.
 */
export function applySchedule(context?: NotifyContext, opts: { force?: boolean } = {}): Promise<PlannedNotification[]> {
  if (context) lastContext = context
  const run = queue.then(() => schedule(!!opts.force))
  queue = run.catch(() => {})
  return run
}

async function schedule(force: boolean): Promise<PlannedNotification[]> {
  const settings = await loadReminders()
  const now = new Date()
  const perm = await permissionState()
  const plan = planNotifications(settings, { ...lastContext, restEndsAt }, now)
  const key = JSON.stringify([perm, plan.map((n) => [n.id, n.at.getTime(), n.title, n.body, n.sound, n.priority])])
  if (key === lastKey && !force) return plan
  lastKey = key

  if (isNative()) {
    await cancelNative()
    if (perm !== 'granted' || !plan.length) return plan
    const notifications = []
    for (const n of plan) notifications.push(await toNative(n, n.at))
    await (await ln()).schedule({ notifications }).catch(() => { lastKey = '' })
    return plan
  }

  // Website / Windows: timers live only while the app is open. The rest timer is driven by the app itself.
  webTimers.forEach(clearTimeout)
  webTimers = []
  if (typeof window === 'undefined') return plan
  for (const n of plan) {
    if (n.kind === 'rest') continue
    const delay = n.at.getTime() - now.getTime()
    if (delay > 2_000_000_000) continue // beyond what setTimeout can hold
    webTimers.push(setTimeout(() => void showWeb(n), delay))
  }
  return plan
}

/**
 * Phones: schedule the "rest done" alert for when the rest timer ends, so it rings with the screen off.
 * Call on every rest start / ±15 s change; `cancelRest()` on skip. No-op on the website and Windows.
 */
export async function scheduleRest(endsAt: number): Promise<void> {
  restEndsAt = endsAt
  if (!isNative()) return
  try {
    const settings = await loadReminders()
    const LN = await ln()
    await LN.cancel({ notifications: [{ id: REST_ID }] }).catch(() => {})
    const k = settings.kinds.rest
    const n: PlannedNotification | null = k.on && endsAt > Date.now()
      ? { id: REST_ID, kind: 'rest', at: new Date(endsAt), ...REST_COPY, sound: k.sound, priority: k.priority }
      : null
    if (!n || (await permissionState()) !== 'granted') return
    await LN.schedule({ notifications: [await toNative(n, n.at)] })
  } catch { /* notifications not available */ }
}

export async function cancelRest(): Promise<void> {
  restEndsAt = undefined
  if (!isNative()) return
  try { await (await ln()).cancel({ notifications: [{ id: REST_ID }] }) } catch { /* nothing pending */ }
}

/**
 * The rest timer reached zero.
 *  - website / Windows: plays the chosen tone and, when the app is in the background, shows a notification
 *  - phones: the alert scheduled by `scheduleRest` rings by itself; if none was scheduled, one is sent now
 * Resolves `true` when this module takes care of the sound (so the caller should skip its own chime),
 * `false` when the rest reminder is switched off.
 */
export async function notifyRestDone(): Promise<boolean> {
  const scheduledFor = restEndsAt
  restEndsAt = undefined
  try {
    const settings = await loadReminders()
    const k = settings.kinds.rest
    if (!k.on) return false
    const n = { id: REST_ID, kind: 'rest' as const, at: new Date(), ...REST_COPY, sound: k.sound, priority: k.priority }
    if (isNative()) {
      if ((await permissionState()) !== 'granted') return false
      // already scheduled for (about) now → the phone delivers it
      if (scheduledFor != null && Math.abs(scheduledFor - Date.now()) < 5000) return true
      await (await ln()).schedule({ notifications: [await toNative(n, null)] })
      return true
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') void showWeb(n)
    else void playTone(k.sound)
    return true
  } catch { return false }
}

/**
 * "Send a test": shows one right away with this kind's own tone, priority and wording.
 * Works even when the kind is off, during quiet hours or while everything is paused.
 */
export async function sendTest(kind: NotifKind = 'workout'): Promise<boolean> {
  try {
    const k = (await loadReminders()).kinds[kind]
    const n = { id: testId(kind), kind, at: new Date(), ...sampleCopy(kind, lastContext), sound: k.sound, priority: k.priority }
    if (isNative()) {
      if ((await permissionState()) !== 'granted') return false
      await (await ln()).schedule({ notifications: [await toNative(n, new Date(Date.now() + 1500))] })
      return true
    }
    return await showWeb(n)
  } catch { return false }
}

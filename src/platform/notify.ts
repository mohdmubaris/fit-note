/**
 * One place for every Fit Note reminder:
 *  - each kind can be turned on/off, marked Priority (Android) / Time Sensitive (iPhone) and given its own tone
 *  - quiet hours hold back everything except the rest timer
 *  - phones: reminders are scheduled ON the phone, so they arrive while the app is closed
 *  - website / Windows: a light in-page timer shows them while the app is open
 *
 * `planNotifications` is pure (easy to test); `applySchedule` hands the plan to the platform.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

// ───────── kinds ─────────
export type NotifKind = 'workout' | 'water' | 'rest' | 'streak' | 'weigh'

export const NOTIF_KINDS: { kind: NotifKind; emoji: string; title: string; sub: string }[] = [
  { kind: 'workout', emoji: '🏋️', title: 'Workout days', sub: 'A nudge on the days you train' },
  { kind: 'water', emoji: '💧', title: 'Water', sub: 'A sip now and then through the day' },
  { kind: 'rest', emoji: '⏱', title: 'Rest timer', sub: 'When your rest is over' },
  { kind: 'streak', emoji: '🔥', title: 'Streak', sub: 'Only on evenings your streak needs a workout' },
  { kind: 'weigh', emoji: '⚖️', title: 'Weekly weigh-in', sub: 'Once a week, at your time' },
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

export interface Reminders {
  kinds: Record<NotifKind, KindPref>
  /** `days`: 0 = Sunday … 6 = Saturday. */
  workout: { at: string; days: number[] }
  water: { start: string; end: string; everyHours: number }
  streak: { at: string }
  weigh: { day: number; at: string }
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
  },
  workout: { at: '18:00', days: [1, 2, 3, 4, 5] },
  water: { start: '09:00', end: '21:00', everyHours: 2 },
  streak: { at: '20:00' },
  weigh: { day: 1, at: '08:00' },
  quiet: { on: false, start: '22:00', end: '07:00' },
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const time = (v: unknown, fallback: string): string => (typeof v === 'string' && HHMM.test(v) ? v : fallback)
const int = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

/** Turns whatever is stored (older shape, partly filled, hand-edited backup) into valid settings. */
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
  const days = Array.isArray(workout.days)
    ? [...new Set(workout.days.filter((x): x is number => Number.isInteger(x) && x >= 0 && x <= 6))].sort((a, b) => a - b)
    : d.workout.days
  return {
    kinds,
    workout: { at: time(workout.at, d.workout.at), days },
    water: { start: time(water.start, d.water.start), end: time(water.end, d.water.end), everyHours: int(water.everyHours, 1, 12, d.water.everyHours) },
    streak: { at: time(streak.at, d.streak.at) },
    weigh: { day: int(weigh.day, 0, 6, d.weigh.day), at: time(weigh.at, d.weigh.at) },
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
const KIND_CODE: Record<NotifKind, number> = { workout: 0, water: 1, streak: 2, weigh: 3, rest: 9 }
export const REST_ID = ID_BASE + KIND_CODE.rest * 100_000
const TEST_ID = REST_ID + 1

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
    if (kind !== 'rest' && inQuiet(settings, at)) return
    out.push({ id: notifId(kind, at, slot), kind, at, title, body, sound: k.sound, priority: k.priority })
  }

  // Rest timer: scheduled on the phone the moment rest starts, so it rings with the screen off.
  if (context.restEndsAt != null) add('rest', new Date(context.restEndsAt), 'Rest done — go! 💪', 'Time for your next set.')

  const workoutAt = mins(settings.workout.at)
  const streakAt = mins(settings.streak.at)
  const weighAt = mins(settings.weigh.at)
  const slots = waterSlots(settings.water)
  const waterDone = context.waterGoalMl != null && context.waterGoalMl > 0 && (context.waterMl ?? 0) >= context.waterGoalMl
  let nextName = 0

  for (let offset = 0; offset <= HORIZON_DAYS; offset++) {
    const today = offset === 0
    const weekday = on(offset, 0).getDay()

    // Training-day nudge
    if (settings.workout.days.includes(weekday) && !(today && context.trainedToday)) {
      const at = on(offset, workoutAt)
      if (at.getTime() > nowMs) {
        const name = context.upcoming?.[nextName++]?.trim()
        add('workout', at, name ? `${name} today 💪` : 'Workout day 💪', 'Ready when you are')
      }
    }

    // Water, every N hours inside the window
    if (!(today && waterDone)) {
      slots.forEach((m, i) => add('water', on(offset, m), 'Time for a glass of water 💧', WATER_LINES[(offset + i) % WATER_LINES.length], i))
    }

    // Weekly weigh-in
    if (weekday === settings.weigh.day && !(today && context.weighedToday)) {
      add('weigh', on(offset, weighAt), 'Weigh-in day ⚖️', 'Step on the scale when you have a moment.')
    }
  }

  // Streak: only on the one evening it would otherwise end.
  //  - not trained yet today → tonight;  - trained today → tomorrow evening (re-planned as soon as tomorrow's workout is logged)
  const streak = context.streak ?? 0
  if (streak > 0) {
    const at = on(context.trainedToday ? 1 : 0, streakAt)
    add('streak', at, `${streak} ${streak === 1 ? 'day' : 'days'} in a row 🔥`, 'A short session today keeps it going. Ready when you are.')
  }

  out.sort((a, b) => a.at.getTime() - b.at.getTime() || a.id - b.id)
  return out.slice(0, MAX_PLANNED)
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
    const [n] = planNotifications({ ...settings, kinds: { ...settings.kinds, workout: off, water: off, streak: off, weigh: off } }, { restEndsAt: endsAt }, new Date())
    if (!n || (await permissionState()) !== 'granted') return
    await LN.schedule({ notifications: [await toNative(n, n.at)] })
  } catch { /* notifications not available */ }
}
const off: KindPref = { on: false, priority: false, sound: 'silent' }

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
    const n = { id: REST_ID, kind: 'rest' as const, at: new Date(), title: 'Rest done — go! 💪', body: 'Time for your next set.', sound: k.sound, priority: k.priority }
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

/** "Send a test notification": shows one right away using the given kind's tone and priority. */
export async function sendTest(kind: NotifKind = 'workout'): Promise<boolean> {
  try {
    const k = (await loadReminders()).kinds[kind]
    const n = { id: TEST_ID, kind, at: new Date(), title: 'Fit Note test 🔔', body: 'Reminders will look and sound like this.', sound: k.sound, priority: k.priority }
    if (isNative()) {
      if ((await permissionState()) !== 'granted') return false
      await (await ln()).schedule({ notifications: [await toNative(n, new Date(Date.now() + 1500))] })
      return true
    }
    return await showWeb(n)
  } catch { return false }
}

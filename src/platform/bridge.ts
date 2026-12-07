import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { liveQuery } from 'dexie'
import { db } from '../db/db'
import type { SetRow, Workout } from '../db/types'
import { addWater, logWeight, setSteps } from '../db/actions'
import { activeWorkout, live, startPlanDay, toggleClock } from '../db/workouts'
import { workoutElapsedMs } from '../logic/workoutMath'
import { fmtDuration } from '../logic/units'
import { DAY, dayKey, startOfDay, startOfWeek, weekKeys } from '../logic/dates'
import { estimateMinutes, nextDayIndex } from '../logic/nextDay'
import { currentStreak } from '../logic/streak'
import { createElement } from 'react'
import { buildSummary, parseAction, stepsDistance, type OpenScreen, type Summary, type SummaryExtra } from '../logic/summary'
import { loadTargets } from '../state/targets'
import { lbToKg } from '../logic/units'
import { nav } from '../state/nav'
import { onRestChange, rest } from '../state/rest'
import { loadSettings } from '../state/settings'
import { setHapticImpl } from '../ui/motion'
import { toast } from '../ui/feedback'
import { applySchedule, cancelRest, scheduleRest, type NotifyContext } from './notify'

// ---------------------------------------------------------------- plugins (docs/NATIVE-CONTRACT.md)

interface FitWidgetsPlugin {
  setSummary(o: { json: string }): Promise<{ ok: boolean }>
  status(): Promise<{ group: string; writable: boolean; hasSummary: boolean; widgetCount: number }>
  reload(): Promise<{ ok: boolean }>
  takeActions(): Promise<{ actions: string[] }>
  startRest(o: { endsAt: number; total: number; title: string }): Promise<{ ok: boolean }>
  stopRest(): Promise<{ ok: boolean }>
  startTimer(o: LiveTimer): Promise<{ ok: boolean }>
  stopTimer(o: { id: LiveTimer['id'] }): Promise<{ ok: boolean }>
  addListener(event: 'fitAction', cb: (e: { action: string }) => void): Promise<PluginListenerHandle>
}
/** A timer shown outside the app: Dynamic Island / Lock Screen on iPhone, ongoing notification on Android (contract §1b). */
export interface LiveTimer {
  id: 'rest' | 'workout' | 'interval'
  mode: 'down' | 'up'
  title: string
  subtitle?: string
  emoji?: string
  color?: string
  endsAt?: number
  total?: number
  startedAt?: number
  paused?: boolean
  pausedText?: string
}
export interface StepReading { steps: number; distanceM?: number; cadence?: number }
interface FitStepsPlugin {
  isAvailable(): Promise<{ available: boolean }>
  requestAccess(): Promise<{ granted: boolean }>
  today(): Promise<{ steps: number; distanceM?: number; floors?: number; source: 'pedometer' | 'health' }>
  start(): Promise<{ ok: boolean }>
  stop(): Promise<StepReading>
  addListener(event: 'steps', cb: (e: StepReading) => void): Promise<PluginListenerHandle>
}
interface FitHealthPlugin {
  isAvailable(): Promise<{ available: boolean }>
  requestAccess(): Promise<{ granted: boolean }>
  readToday(): Promise<{ steps?: number; activeKcal?: number; weightKg?: number; restingHr?: number }>
  writeWorkout(o: { start: number; end: number; kcal: number; name: string; cardio: boolean }): Promise<{ ok: boolean }>
}
/** `window.fitDesktop`, exposed by electron/preload.cjs. */
export interface DesktopApi {
  isDesktop: true
  onAction(cb: (action: string) => void): () => void
  toggleBubble(): void
  showMain(action?: string): void
  sendAction(action: string): void
  openExternal(url: string): void
  bubbleExpand(open: boolean): void
  bubbleDrag(phase: 'start' | 'move' | 'end', dx: number, dy: number): void
  onBubble(cb: (open: boolean) => void): () => void
}

export const isNative = Capacitor.isNativePlatform()
export const platform = Capacitor.getPlatform() as 'ios' | 'android' | 'web'
export const desktop: DesktopApi | undefined = (globalThis as { fitDesktop?: DesktopApi }).fitDesktop
export const FitWidgets = registerPlugin<FitWidgetsPlugin>('FitWidgets')
export const FitHealth = registerPlugin<FitHealthPlugin>('FitHealth')
export const FitSteps = registerPlugin<FitStepsPlugin>('FitSteps')

/** Native calls must never break the app: a missing plugin or old build just resolves to undefined. */
async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  if (!isNative) return undefined
  try { return await fn() } catch { return undefined }
}

// ---------------------------------------------------------------- summary → widgets

export async function currentSummary(): Promise<Summary> {
  const s = await loadSettings()
  const now = Date.now()
  const sod = startOfDay(now)
  const workouts = live(await db.workouts.where('startedAt').aboveOrEqual(sod - 400 * DAY).toArray()).filter((w) => w.endedAt)
  const today = workouts.filter((w) => w.startedAt >= sod)
  const trained = new Set(workouts.map((w) => dayKey(w.startedAt)))
  const plan = live(await db.plans.where('active').equals(1).toArray())[0]
  const day = plan?.days[nextDayIndex(plan, workouts)]
  const r = rest.get()
  const steps = (await db.steps.where('day').equals(dayKey(now)).first())?.steps ?? 0
  return buildSummary({
    extra: await summaryExtra(now, sod, workouts, steps).catch(() => undefined),
    now,
    date: dayKey(now),
    kcal: today.reduce((a, w) => a + (w.kcal ?? 0), 0),
    minutes: today.reduce((a, w) => a + ((w.endedAt ?? w.startedAt) - w.startedAt), 0) / 60000,
    steps,
    waterMl: live(await db.water.where('at').aboveOrEqual(sod).toArray()).reduce((a, w) => a + w.ml, 0),
    goals: { move: s.moveGoalKcal, workout: s.workoutGoalMin, steps: s.stepsGoal, water: s.waterGoalMl },
    streak: currentStreak(trained, dayKey(now)),
    weekDays: weekKeys(now).map((k) => trained.has(k)),
    weeklyTarget: s.weeklyTarget,
    next: day ? { name: day.name, exercises: day.items.length, minutes: estimateMinutes(day) } : null,
    weightsKg: live(await db.body.orderBy('at').toArray()).filter((b) => b.weightKg != null).map((b) => b.weightKg!),
    weightUnit: s.weightUnit,
    rest: r ? { endsAt: r.endsAt, total: r.total } : null,
    glassMl: s.glassMl,
    hideNumbers: s.hideNumbers,
  })
}

/** The extra widget numbers (contract §2b): food, next meal, workout in progress, last workout, records, BMI, distance. */
async function summaryExtra(now: number, sod: number, finished: Workout[], steps: number): Promise<SummaryExtra> {
  const t = await loadTargets()
  const s = t.settings
  const lb = s.weightUnit === 'lb'
  const food = live(await db.food.where('at').aboveOrEqual(sod).toArray())
  const diet = live(await db.diets.where('active').equals(1).toArray())[0]
  const ticked = new Set(food.map((f) => f.meal).filter(Boolean))
  const nextMeal = diet?.meals.find((_, i) => !ticked.has(diet.id + ':' + i))

  const w = await activeWorkout()
  let active: SummaryExtra['active'] = null
  if (w) {
    const rows = live(await db.sets.where('workoutId').equals(w.id).toArray()).filter((x) => !x.warm)
    const pos = (x: SetRow) => { const i = w.order.indexOf(x.exerciseId); return (i < 0 ? 999 : i) * 1000 + x.order }
    const nextSet = rows.filter((x) => !x.done).sort((a, b) => pos(a) - pos(b))[0]
    const ex = nextSet ? await db.exercises.get(nextSet.exerciseId) : undefined
    active = {
      name: w.name, exercise: ex?.name ?? '', setsDone: rows.filter((x) => x.done).length, setsTotal: rows.length,
      startedAt: w.clockStart != null ? w.clockStart - (w.clockMs ?? 0) : null,
      paused: w.clockStart == null && (w.clockMs ?? 0) > 0,
    }
  }

  const lastW = [...finished].sort((a, b) => b.startedAt - a.startedAt)[0]
  let last: SummaryExtra['last'] = null
  if (lastW) {
    const rows = live(await db.sets.where('workoutId').equals(lastW.id).toArray()).filter((x) => x.done && !x.warm)
    const kg = rows.reduce((a, x) => a + (x.kg ?? 0) * (x.reps ?? 0), 0)
    last = { name: lastW.name, date: dayKey(lastW.startedAt), minutes: Math.round(((lastW.endedAt ?? lastW.startedAt) - lastW.startedAt) / 60000), volume: Math.round(lb ? kg * 2.2046226218 : kg), unit: s.weightUnit }
  }
  const weekStart = startOfWeek(now)
  const weekIds = new Set(finished.filter((x) => x.startedAt >= weekStart).map((x) => x.id))
  const prsWeek = live(await db.sets.where('at').aboveOrEqual(weekStart).toArray()).filter((x) => x.isPR && weekIds.has(x.workoutId)).length

  return {
    food: { kcal: Math.round(food.reduce((a, f) => a + f.kcal, 0)), goal: Math.round(t.kcal), protein: Math.round(food.reduce((a, f) => a + f.protein, 0)), proteinGoal: Math.round(t.macros.protein) },
    meal: nextMeal ? { name: nextMeal.name, text: nextMeal.items.slice(0, 3).map((i) => i.name).join(', '), kcal: Math.round(nextMeal.items.reduce((a, i) => a + i.kcal, 0)) } : null,
    active, last, prsWeek,
    bmi: t.bmi ? Math.round(t.bmi * 10) / 10 : null,
    distance: stepsDistance(steps, s.heightCm, s.distanceUnit),
  }
}

/** Opens a screen asked for by a widget or link. */
function openScreen(screen: OpenScreen): void {
  if (screen === 'workout' || screen === 'progress') return nav.go(screen)
  nav.go('today')
  if (screen === 'water') void import('../screens/Water').then((m) => nav.push(() => createElement(m.Water)))
  if (screen === 'diet') void import('../screens/Diet').then((m) => nav.push(() => createElement(m.Diet)))
  if (screen === 'body') void import('../screens/BodyStats').then((m) => nav.push(() => createElement(m.BodyStats)))
}

let pushTimer: ReturnType<typeof setTimeout> | undefined
/** Hands the latest numbers to widgets (debounced; does nothing on the web). */
export function pushSummary(now = false): void {
  if (!isNative) return
  clearTimeout(pushTimer)
  const send = () => void currentSummary().then((sum) => safe(() => FitWidgets.setSummary({ json: JSON.stringify(sum) })))
  // when the app is going to the background there may be no "400 ms later"
  if (now) send()
  else pushTimer = setTimeout(send, 400)
}

// ---------------------------------------------------------------- what reminders need to know

/** Today in a form the reminder planner understands (src/platform/notify.ts). */
export async function reminderContext(): Promise<NotifyContext> {
  const sum = await currentSummary()
  const s = await loadSettings()
  const now = Date.now()
  const sod = startOfDay(now)
  const weekStart = startOfWeek(now)
  const plan = live(await db.plans.where('active').equals(1).toArray())[0]
  const done = live(await db.workouts.where('startedAt').aboveOrEqual(sod - 400 * DAY).toArray()).filter((w) => w.endedAt)
  const upcoming: string[] = []
  if (plan?.days.length) {
    const first = nextDayIndex(plan, done)
    for (let i = 0; i < Math.min(7, plan.days.length * 2); i++) upcoming.push(plan.days[(first + i) % plan.days.length].name)
  }
  const diet = live(await db.diets.where('active').equals(1).toArray())[0]
  const food = live(await db.food.where('at').aboveOrEqual(sod).toArray())
  const ticked = new Set(food.map((f) => f.meal).filter(Boolean))
  const weekIds = new Set(done.filter((w) => w.startedAt >= weekStart).map((w) => w.id))
  const weekSets = live(await db.sets.where('at').aboveOrEqual(weekStart).toArray()).filter((x) => x.done && !x.warm && weekIds.has(x.workoutId))
  const volumeKg = weekSets.reduce((acc, x) => acc + (x.kg ?? 0) * (x.reps ?? 0), 0)
  const todayIndex = (new Date(now).getDay() + 6) % 7
  return {
    upcoming,
    trainedToday: !!sum.week.days[todayIndex],
    streak: sum.streak,
    waterMl: sum.rings.water.value,
    waterGoalMl: sum.rings.water.goal,
    weighedToday: live(await db.body.where('at').aboveOrEqual(sod).toArray()).some((x) => x.weightKg != null),
    meals: diet?.meals.map((m) => ({ name: m.name, text: m.items.slice(0, 3).map((i) => i.name).join(', '), kcal: m.items.reduce((acc, i) => acc + i.kcal, 0) })),
    mealsTicked: diet ? diet.meals.filter((_, i) => ticked.has(`${diet.id}:${i}`)).map((m) => m.name) : [],
    foodLoggedToday: food.length > 0,
    steps: sum.rings.steps.value,
    stepsGoal: sum.rings.steps.goal,
    week: { workouts: weekIds.size, volume: Math.round(s.weightUnit === 'lb' ? volumeKg * 2.2046226218 : volumeKg), unit: s.weightUnit, prs: weekSets.filter((x) => x.isPR).length },
  }
}

// ---------------------------------------------------------------- actions ← widgets, tiles, shortcuts, tray

// A "Set done" tap can arrive before the workout screen exists (app opened by the tap).
// The screen claims it when it appears; whoever handles it first clears it.
let pendingSetDone = 0
export function takeSetDone(): boolean {
  const fresh = pendingSetDone > 0 && Date.now() - pendingSetDone < 20000
  pendingSetDone = 0
  return fresh
}

/** Runs an action string from outside the app. Returns false when it was not understood. */
export async function handleAction(raw: string): Promise<boolean> {
  const a = parseAction(raw)
  if (!a) return false
  switch (a.type) {
    case 'start': {
      if (!(await activeWorkout())) {
        const s = await loadSettings()
        const plan = live(await db.plans.where('active').equals(1).toArray())[0]
        if (plan) {
          const done = live(await db.workouts.toArray()).filter((w) => w.endedAt)
          await startPlanDay(plan, nextDayIndex(plan, done), s.weightUnit === 'lb' ? lbToKg(5) : 2.5)
        }
      }
      nav.go('workout')
      break
    }
    case 'water': await addWater(a.ml); toast('💧', `+${a.ml} ml water`); break
    case 'weight': await logWeight(a.kg); toast('⚖️', 'Weight logged'); break
    case 'rest': rest.add(a.delta); break
    case 'restSkip': rest.stop(); break
    case 'clockToggle': { const w = await activeWorkout(); if (w) await toggleClock(w); break }
    case 'setDone': pendingSetDone = Date.now(); nav.go('workout'); window.dispatchEvent(new CustomEvent('fit:set-done')); break
    case 'open': openScreen(a.screen); break
  }
  return true
}

async function drainActions(): Promise<void> {
  const res = await safe(() => FitWidgets.takeActions())
  for (const a of res?.actions ?? []) await handleAction(a)
}

// ---------------------------------------------------------------- live timers

/** Shows or updates a timer outside the app. Does nothing on the web. */
export function timerStart(t: LiveTimer): void { void safe(() => FitWidgets.startTimer(t)) }
export function timerStop(id: LiveTimer['id']): void { void safe(() => FitWidgets.stopTimer({ id })) }

// ---------------------------------------------------------------- steps

const STEPS_KEY = 'fitnote.steps'
export const stepsOn = (): boolean => { try { return localStorage.getItem(STEPS_KEY) === '1' } catch { return false } }
export function setStepsOn(on: boolean): void { try { localStorage.setItem(STEPS_KEY, on ? '1' : '0') } catch { /* private mode */ } }

export async function stepsAvailable(): Promise<boolean> {
  return (await safe(() => FitSteps.isAvailable()))?.available ?? false
}

/** Asks for the motion permission and switches automatic step counting on. */
export async function enableSteps(): Promise<boolean> {
  const ok = (await safe(() => FitSteps.requestAccess()))?.granted ?? false
  setStepsOn(ok)
  if (ok) await importSteps()
  return ok
}

/** Copies today's step count from the phone into the Steps ring (never lowers what is already there). */
export async function importSteps(): Promise<number | undefined> {
  if (!stepsOn()) return undefined
  const t = await safe(() => FitSteps.today())
  if (!t || !(t.steps > 0)) return undefined
  const mine = (await db.steps.where('day').equals(dayKey()).first())?.steps ?? 0
  if (Math.round(t.steps) > mine) await setSteps(Math.round(t.steps))
  return t.steps
}

/** Live step counting for a walk or run. Returns a function that ends the session. */
export function watchSteps(cb: (r: StepReading) => void): () => void {
  if (!isNative || !stepsOn()) return () => {}
  let handle: PluginListenerHandle | undefined
  let ended = false
  void safe(() => FitSteps.addListener('steps', cb)).then((h) => { if (ended) void h?.remove(); else handle = h })
  void safe(() => FitSteps.start())
  return () => {
    ended = true
    void handle?.remove()
    void safe(() => FitSteps.stop())
  }
}

// ---------------------------------------------------------------- health

const HEALTH_KEY = 'fitnote.health'
export const healthOn = (): boolean => { try { return localStorage.getItem(HEALTH_KEY) === '1' } catch { return false } }
export function setHealthOn(on: boolean): void { try { localStorage.setItem(HEALTH_KEY, on ? '1' : '0') } catch { /* private mode */ } }

export async function healthAvailable(): Promise<boolean> {
  return (await safe(() => FitHealth.isAvailable()))?.available ?? false
}

/** Pulls today's steps (and a newer body weight) from Apple Health / Health Connect. */
export async function importHealth(): Promise<{ steps?: number } | undefined> {
  if (!healthOn()) return undefined
  const t = await safe(() => FitHealth.readToday())
  if (!t) return undefined
  if (t.steps != null && t.steps > 0) {
    const mine = (await db.steps.where('day').equals(dayKey()).first())?.steps ?? 0
    if (Math.round(t.steps) > mine) await setSteps(Math.round(t.steps))
  }
  return { steps: t.steps }
}

export function exportWorkoutToHealth(w: { start: number; end: number; kcal: number; name: string; cardio: boolean }): void {
  if (healthOn()) void safe(() => FitHealth.writeWorkout(w))
}

// ---------------------------------------------------------------- start-up

let started = false
/** Call once after the app has mounted. Safe on every platform. */
export function initBridge(): void {
  if (started) return
  started = true

  // Tray menu / global shortcut on Windows.
  desktop?.onAction((a) => void handleAction(a))

  // Rest timer → Live Activity / ongoing notification.
  onRestChange((r) => {
    if (r) void safe(() => FitWidgets.startRest({ endsAt: r.endsAt, total: r.total, title: 'Rest' }))
    else void safe(() => FitWidgets.stopRest())
    // A notification at the end of the rest, for when the app is in the background.
    void (r ? scheduleRest(r.endsAt) : cancelRest()).catch(() => {})
    pushSummary()
  })

  // Whenever today changes: refresh widgets and re-plan reminders (never asks for permission).
  liveQuery(currentSummary).subscribe({ next: () => pushSummary(), error: () => {} })
  liveQuery(reminderContext).subscribe({ next: (ctx) => void applySchedule(ctx).catch(() => {}), error: () => {} })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void applySchedule().catch(() => {}) })

  // Workout clock → Dynamic Island / Lock Screen / ongoing notification.
  liveQuery(() => activeWorkout().then((w) => w ?? null)).subscribe({
    next: (w) => {
      if (!w || (w.clockStart == null && !w.clockMs)) { timerStop('workout'); return }
      const running = w.clockStart != null
      timerStart({
        id: 'workout', mode: 'up', title: w.name, emoji: '🏋️', color: '#30D158',
        startedAt: running ? w.clockStart! - (w.clockMs ?? 0) : undefined,
        paused: !running,
        pausedText: running ? undefined : fmtDuration(workoutElapsedMs(w, Date.now()) / 1000),
      })
    },
    error: () => {},
  })

  if (!isNative) return

  void import('@capacitor/haptics').then(({ Haptics, ImpactStyle, NotificationType }) => {
    setHapticImpl((kind) => void (kind === 'success' ? Haptics.notification({ type: NotificationType.Success }) : Haptics.impact({ style: ImpactStyle.Light })).catch(() => {}))
  })

  void import('@capacitor/app').then(({ App }) => {
    void App.addListener('backButton', () => {
      if (document.querySelector('.sheet')) { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return }
      if (!nav.pop() && !nav.home()) void App.minimizeApp()
    })
    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) { void drainActions(); void importHealth(); void importSteps() } else pushSummary(true)
    })
    // fitnote:// links are turned into actions natively (queued or sent as `fitAction`),
    // so they are deliberately not handled again here.
  })

  void safe(() => FitWidgets.addListener('fitAction', (e) => void handleAction(e.action)))
  void drainActions()
  void importHealth()
  void importSteps()

}

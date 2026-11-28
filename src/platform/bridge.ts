import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { liveQuery } from 'dexie'
import { db } from '../db/db'
import { addWater, logWeight, setSteps } from '../db/actions'
import { activeWorkout, live, startPlanDay } from '../db/workouts'
import { DAY, dayKey, startOfDay, weekKeys } from '../logic/dates'
import { estimateMinutes, nextDayIndex } from '../logic/nextDay'
import { currentStreak } from '../logic/streak'
import { buildSummary, parseAction, type Summary } from '../logic/summary'
import { lbToKg } from '../logic/units'
import { nav } from '../state/nav'
import { onRestChange, rest } from '../state/rest'
import { loadSettings } from '../state/settings'
import { setHapticImpl } from '../ui/motion'
import { toast } from '../ui/feedback'
import { applySchedule, cancelRest, scheduleRest } from './notify'

// ---------------------------------------------------------------- plugins (docs/NATIVE-CONTRACT.md)

interface FitWidgetsPlugin {
  setSummary(o: { json: string }): Promise<{ ok: boolean }>
  status(): Promise<{ group: string; writable: boolean; hasSummary: boolean; widgetCount: number }>
  reload(): Promise<{ ok: boolean }>
  takeActions(): Promise<{ actions: string[] }>
  startRest(o: { endsAt: number; total: number; title: string }): Promise<{ ok: boolean }>
  stopRest(): Promise<{ ok: boolean }>
  addListener(event: 'fitAction', cb: (e: { action: string }) => void): Promise<PluginListenerHandle>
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
  return buildSummary({
    now,
    date: dayKey(now),
    kcal: today.reduce((a, w) => a + (w.kcal ?? 0), 0),
    minutes: today.reduce((a, w) => a + ((w.endedAt ?? w.startedAt) - w.startedAt), 0) / 60000,
    steps: (await db.steps.where('day').equals(dayKey(now)).first())?.steps ?? 0,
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

let pushTimer: ReturnType<typeof setTimeout> | undefined
/** Hands the latest numbers to widgets (debounced; does nothing on the web). */
export function pushSummary(): void {
  if (!isNative) return
  clearTimeout(pushTimer)
  pushTimer = setTimeout(() => {
    void currentSummary().then((sum) => safe(() => FitWidgets.setSummary({ json: JSON.stringify(sum) })))
  }, 400)
}

// ---------------------------------------------------------------- actions ← widgets, tiles, shortcuts, tray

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
    case 'setDone': nav.go('workout'); window.dispatchEvent(new CustomEvent('fit:set-done')); break
    case 'open': nav.go(a.screen === 'progress' ? 'progress' : a.screen === 'workout' ? 'workout' : 'today'); break
  }
  return true
}

async function drainActions(): Promise<void> {
  const res = await safe(() => FitWidgets.takeActions())
  for (const a of res?.actions ?? []) await handleAction(a)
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
  liveQuery(currentSummary).subscribe({
    next: (sum) => {
      pushSummary()
      const todayIndex = (new Date().getDay() + 6) % 7
      void applySchedule({
        upcoming: sum.next ? [sum.next.name] : [],
        trainedToday: !!sum.week.days[todayIndex],
        streak: sum.streak,
        waterMl: sum.rings.water.value,
        waterGoalMl: sum.rings.water.goal,
      }).catch(() => {})
    },
    error: () => {},
  })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void applySchedule().catch(() => {}) })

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
      if (isActive) { void drainActions(); void importHealth() } else pushSummary()
    })
    // fitnote:// links are turned into actions natively (queued or sent as `fitAction`),
    // so they are deliberately not handled again here.
  })

  void safe(() => FitWidgets.addListener('fitAction', (e) => void handleAction(e.action)))
  void drainActions()
  void importHealth()

}

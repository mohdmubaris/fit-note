/**
 * Admin panel — everything that needs no network and no screen (unit-tested in tests/admin.test.ts):
 * reading profile documents safely, searching / sorting, totals, leaderboards and turning a decoded
 * synced copy into plain tables.
 */
import { DAY, dayKey, startOfWeek } from '../logic/dates'
import type { Row, Snapshot } from '../sync/core'
import { MAX_BEST, type BestLift, type Platform, type ProfileStats, type UserProfile } from '../sync/profile'

export type AdminUser = UserProfile

// ───────── reading documents ─────────
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const count = (v: unknown): number => Math.max(0, Math.round(num(v)))
const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '')
const PLATFORMS: readonly Platform[] = ['ios', 'android', 'web', 'desktop']

/** Firestore timestamp, a date, a number or nothing → ms (0 = unknown). */
export function toMillis(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : 0
  const t = v as { toMillis?: () => number } | null
  if (t && typeof t === 'object' && typeof t.toMillis === 'function') {
    try { return num(t.toMillis()) } catch { return 0 }
  }
  return 0
}

/** A `profiles/{uid}` document → a user row. Never throws: missing or odd fields become 0 / ''. */
export function parseProfile(uid: string, raw: unknown): AdminUser {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const s = (r.stats && typeof r.stats === 'object' ? r.stats : {}) as Record<string, unknown>
  const best: BestLift[] = []
  for (const b of Array.isArray(s.best) ? (s.best as unknown[]).slice(0, MAX_BEST) : []) {
    const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>
    const exercise = str(o.exercise, 80).trim()
    if (exercise && num(o.oneRmKg) > 0) best.push({ exercise, oneRmKg: num(o.oneRmKg) })
  }
  const stats: ProfileStats = {
    workouts: count(s.workouts), sets: count(s.sets), volumeKg: count(s.volumeKg), prs: count(s.prs),
    plans: count(s.plans), customPlans: count(s.customPlans),
    longestStreak: count(s.longestStreak), currentStreak: count(s.currentStreak),
    lastWorkoutAt: count(s.lastWorkoutAt), best,
  }
  if (num(s.bodyWeightKg) > 0) stats.bodyWeightKg = num(s.bodyWeightKg)
  const platform = PLATFORMS.includes(r.platform as Platform) ? (r.platform as Platform) : 'web'
  return {
    uid, email: str(r.email, 254), name: str(r.name, 80), createdAt: toMillis(r.createdAt), lastSeen: toMillis(r.lastSeen),
    platform, appVersion: str(r.appVersion, 20), stats,
  }
}

export const displayName = (u: Pick<AdminUser, 'name' | 'email' | 'uid'>): string => u.name.trim() || u.email || u.uid

// ───────── search & sort ─────────
export function filterUsers(users: AdminUser[], query: string): AdminUser[] {
  const q = query.trim().toLowerCase()
  if (!q) return users
  return users.filter((u) => [u.name, u.email, u.uid, u.platform, u.appVersion].some((f) => f.toLowerCase().includes(q)))
}

export type UserSortKey = 'name' | 'platform' | 'createdAt' | 'lastSeen' | 'workouts' | 'sets' | 'prs' | 'streak' | 'volume' | 'customPlans'
export type SortDir = 'asc' | 'desc'

const SORT_VALUE: Record<UserSortKey, (u: AdminUser) => string | number> = {
  name: (u) => displayName(u).toLowerCase(),
  platform: (u) => u.platform,
  createdAt: (u) => u.createdAt,
  lastSeen: (u) => u.lastSeen,
  workouts: (u) => u.stats.workouts,
  sets: (u) => u.stats.sets,
  prs: (u) => u.stats.prs,
  streak: (u) => u.stats.longestStreak,
  volume: (u) => u.stats.volumeKg,
  customPlans: (u) => u.stats.customPlans,
}
/** Text columns start A→Z, number and date columns start with the biggest. */
export const defaultDir = (key: UserSortKey): SortDir => (key === 'name' || key === 'platform' ? 'asc' : 'desc')

/** A sorted copy. Equal values keep a fixed order (by name, then id), so the table never jumps around. */
export function sortUsers(users: AdminUser[], key: UserSortKey, dir: SortDir = defaultDir(key)): AdminUser[] {
  const value = SORT_VALUE[key]
  const sign = dir === 'asc' ? 1 : -1
  return [...users].sort((a, b) => {
    const x = value(a)
    const y = value(b)
    const c = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y)) : x - y
    return c * sign || displayName(a).localeCompare(displayName(b)) || a.uid.localeCompare(b.uid)
  })
}

// ───────── overview ─────────
export interface Overview {
  users: number
  active7: number
  active30: number
  newThisWeek: number
  workouts: number
  sets: number
  volumeKg: number
  prs: number
  templates: number
  platforms: Record<Platform, number>
}

export function buildOverview(users: AdminUser[], templates: number, now: number = Date.now()): Overview {
  const week = startOfWeek(now)
  const o: Overview = {
    users: users.length, active7: 0, active30: 0, newThisWeek: 0, workouts: 0, sets: 0, volumeKg: 0, prs: 0, templates,
    platforms: { ios: 0, android: 0, web: 0, desktop: 0 },
  }
  for (const u of users) {
    if (u.lastSeen >= now - 7 * DAY) o.active7++
    if (u.lastSeen >= now - 30 * DAY) o.active30++
    if (u.createdAt >= week) o.newThisWeek++
    o.workouts += u.stats.workouts
    o.sets += u.stats.sets
    o.volumeKg += u.stats.volumeKg
    o.prs += u.stats.prs
    o.platforms[u.platform]++
  }
  return o
}

export interface WeekBar { start: number; label: string; count: number }

/** New accounts per week (Monday to Sunday) for the last `weeks` weeks, oldest first, this week last. */
export function signupsPerWeek(users: AdminUser[], now: number = Date.now(), weeks = 12): WeekBar[] {
  const starts: number[] = []
  let cursor = startOfWeek(now)
  for (let i = 0; i < weeks; i++) {
    starts.unshift(cursor)
    cursor = startOfWeek(cursor - DAY) // the Monday before (safe across clock changes)
  }
  const counts = new Map(starts.map((s) => [s, 0]))
  for (const u of users) {
    if (!u.createdAt || u.createdAt > now) continue
    const s = startOfWeek(u.createdAt)
    if (counts.has(s)) counts.set(s, counts.get(s)! + 1)
  }
  return starts.map((start) => ({ start, label: new Date(start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), count: counts.get(start)! }))
}

// ───────── leaderboards ─────────
export type BoardMetric = 'workouts' | 'longestStreak' | 'prs' | 'volumeKg' | 'customPlans'
export interface BoardRow { user: AdminUser; value: number }

/** The top `n` users for one number; people at 0 are left out. Ties: name order. */
export function leaderboard(users: AdminUser[], metric: BoardMetric, n = 10): BoardRow[] {
  return users
    .map((user) => ({ user, value: user.stats[metric] }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || displayName(a.user).localeCompare(displayName(b.user)) || a.user.uid.localeCompare(b.user.uid))
    .slice(0, n)
}

export interface LiftBoard { exercise: string; lifters: number; rows: BoardRow[] }

/**
 * Best estimated 1RM per lift, for the lifts that appear in the most people's top five
 * (`stats.best`). Lift names are matched without caring about upper / lower case.
 */
export function liftLeaderboards(users: AdminUser[], maxLifts = 6, n = 5): LiftBoard[] {
  const byLift = new Map<string, { exercise: string; rows: BoardRow[] }>()
  for (const user of users) {
    const seen = new Set<string>()
    for (const b of user.stats.best) {
      const key = b.exercise.trim().toLowerCase()
      if (!key || seen.has(key) || !(b.oneRmKg > 0)) continue
      seen.add(key)
      const board = byLift.get(key) ?? { exercise: b.exercise.trim(), rows: [] }
      board.rows.push({ user, value: b.oneRmKg })
      byLift.set(key, board)
    }
  }
  return [...byLift.values()]
    .map((b) => ({
      exercise: b.exercise,
      lifters: b.rows.length,
      rows: b.rows.sort((x, y) => y.value - x.value || displayName(x.user).localeCompare(displayName(y.user))).slice(0, n),
    }))
    .sort((a, b) => b.lifters - a.lifters || b.rows[0].value - a.rows[0].value || a.exercise.localeCompare(b.exercise))
    .slice(0, maxLifts)
}

// ───────── one person's synced copy, as tables ─────────
export interface PlanView { id: number; name: string; emoji: string; active: boolean; savedTemplate: boolean; days: { name: string; items: { exercise: string; sets: number; reps: number; rest: number }[] }[] }
export interface SetView { kg?: number; reps?: number; seconds?: number; meters?: number; warm: boolean; pr: boolean; done: boolean }
export interface WorkoutView {
  id: number; name: string; startedAt: number; endedAt: number; minutes: number; volumeKg: number; setCount: number; notes: string
  exercises: { exercise: string; sets: SetView[] }[]
}
export interface BodyView { at: number; weightKg?: number; measurements: string }
export interface MacroView { kcal: number; protein: number; carbs: number; fat: number }
export interface DietView extends MacroView { id: number; name: string; emoji: string; active: boolean; meals: { name: string; items: ({ name: string; amount: string } & MacroView)[] }[] }
export interface FoodDayView extends MacroView { day: string; entries: ({ at: number; name: string } & MacroView)[] }
/** What the person told the app about themselves (from the synced settings). */
export interface BodyProfileView { heightCm?: number; birthYear?: number; sex: string; activity: string; dietPref: string; kcalTarget?: number; goal: string; weightKg?: number }
export interface DataView {
  bodyProfile: BodyProfileView
  diets: DietView[]
  /** the food log by day, newest day first (at most `maxFoodDays`) */
  foodDays: FoodDayView[]
  foodCount: number
  plans: PlanView[]
  workouts: WorkoutView[]
  /** how many workouts the copy holds in total (the list above may be cut) */
  workoutCount: number
  body: BodyView[]
  settings: { key: string; value: string }[]
  counts: { exercises: number; sets: number; water: number; steps: number }
}

const alive = (rows: Row[] | undefined): Row[] => (rows ?? []).filter((r) => !r.del)
const optional = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)

/** Short, readable text for any stored value (settings, measurements). */
export function showValue(v: unknown, max = 160): string {
  let s: string
  if (typeof v === 'string') s = v
  else if (v === null || v === undefined) s = '—'
  else if (typeof v === 'boolean') s = v ? 'yes' : 'no'
  else {
    try { s = JSON.stringify(v) ?? '—' } catch { s = '—' }
  }
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

/**
 * A decoded synced copy → plans, workouts (newest first, at most `maxWorkouts`), body entries and
 * settings. `builtinNames` gives the names of the built-in exercises (a copy only carries the
 * exercises a person added or changed).
 */
export function viewSnapshot(snap: Snapshot, builtinNames: ReadonlyMap<number, string>, maxWorkouts = 60, maxFoodDays = 14): DataView {
  const names = new Map(builtinNames)
  const exercises = alive(snap.tables.exercises)
  for (const e of exercises) if (str(e.name)) names.set(e.id, str(e.name, 80))
  const nameOf = (id: unknown) => names.get(num(id, -1)) ?? `Exercise #${num(id)}`

  const plans: PlanView[] = alive(snap.tables.plans).map((p) => ({
    id: p.id, name: str(p.name, 80) || 'Plan', emoji: str(p.emoji, 16), active: p.active === 1, savedTemplate: p.isTemplate === 1,
    days: (Array.isArray(p.days) ? (p.days as unknown[]) : []).map((d, i) => {
      const day = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
      return {
        name: str(day.name, 80) || `Day ${i + 1}`,
        items: (Array.isArray(day.items) ? (day.items as unknown[]) : []).map((it) => {
          const item = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>
          return { exercise: nameOf(item.exerciseId), sets: count(item.sets), reps: count(item.reps), rest: count(item.rest) }
        }),
      }
    }),
  })).sort((a, b) => Number(b.active) - Number(a.active) || Number(a.savedTemplate) - Number(b.savedTemplate) || a.name.localeCompare(b.name))

  const setsByWorkout = new Map<number, Row[]>()
  const allSets = alive(snap.tables.sets)
  for (const s of allSets) {
    const id = num(s.workoutId, -1)
    const list = setsByWorkout.get(id)
    if (list) list.push(s)
    else setsByWorkout.set(id, [s])
  }
  const allWorkouts = alive(snap.tables.workouts).sort((a, b) => num(b.startedAt) - num(a.startedAt))
  const workouts: WorkoutView[] = allWorkouts.slice(0, maxWorkouts).map((w) => {
    const sets = (setsByWorkout.get(w.id) ?? []).sort((a, b) => num(a.order) - num(b.order) || num(a.at) - num(b.at))
    const order = (Array.isArray(w.order) ? (w.order as unknown[]) : []).map((x) => num(x, -1))
    for (const s of sets) if (!order.includes(num(s.exerciseId, -1))) order.push(num(s.exerciseId, -1))
    const done = sets.filter((s) => s.done === 1)
    const startedAt = num(w.startedAt)
    const endedAt = num(w.endedAt)
    return {
      id: w.id, name: str(w.name, 80) || 'Workout', startedAt, endedAt,
      minutes: endedAt > startedAt ? Math.round((endedAt - startedAt) / 60_000) : 0,
      volumeKg: Math.round(done.reduce((sum, s) => (s.warm ? sum : sum + num(s.kg) * num(s.reps)), 0)),
      setCount: done.length,
      notes: str(w.notes, 500),
      exercises: order
        .map((id) => ({
          exercise: nameOf(id),
          sets: sets.filter((s) => num(s.exerciseId, -1) === id).map((s): SetView => ({
            kg: optional(s.kg), reps: optional(s.reps), seconds: optional(s.seconds), meters: optional(s.meters),
            warm: s.warm === 1, pr: s.isPR === 1, done: s.done === 1,
          })),
        }))
        .filter((e) => e.sets.length > 0),
    }
  })

  const body: BodyView[] = alive(snap.tables.body)
    .sort((a, b) => num(b.at) - num(a.at))
    .map((b) => ({
      at: num(b.at), weightKg: optional(b.weightKg),
      measurements: b.measurements && typeof b.measurements === 'object'
        ? Object.entries(b.measurements as Record<string, unknown>).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${v}`).join(', ')
        : '',
    }))

  const settings = Object.keys(snap.settings).sort().map((key) => ({ key, value: showValue(snap.settings[key].v) }))

  const macros = (o: Record<string, unknown>): MacroView => ({ kcal: Math.round(num(o.kcal)), protein: Math.round(num(o.protein)), carbs: Math.round(num(o.carbs)), fat: Math.round(num(o.fat)) })
  const addMacros = (a: MacroView, b: MacroView): MacroView => ({ kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat })
  const zero: MacroView = { kcal: 0, protein: 0, carbs: 0, fat: 0 }

  const diets: DietView[] = alive(snap.tables.diets).map((d) => {
    const meals = (Array.isArray(d.meals) ? (d.meals as unknown[]) : []).map((m, i) => {
      const meal = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
      return {
        name: str(meal.name, 80) || `Meal ${i + 1}`,
        items: (Array.isArray(meal.items) ? (meal.items as unknown[]) : []).map((it) => {
          const item = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>
          return { name: str(item.name, 80) || 'Food', amount: num(item.qty) > 0 ? `${num(item.qty)} ${str(item.unit, 12)}`.trim() : '', ...macros(item) }
        }),
      }
    })
    const total = meals.flatMap((m) => m.items).reduce(addMacros, zero)
    return { id: d.id, name: str(d.name, 80) || 'Diet', emoji: str(d.emoji, 16), active: d.active === 1, meals, ...total }
  }).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))

  const allFood = alive(snap.tables.food).sort((a, b) => num(b.at) - num(a.at))
  const foodDays: FoodDayView[] = []
  for (const f of allFood) {
    const day = dayKey(num(f.at))
    let cur = foodDays[foodDays.length - 1]
    if (!cur || cur.day !== day) {
      if (foodDays.length >= maxFoodDays) break
      cur = { day, entries: [], ...zero }
      foodDays.push(cur)
    }
    const entry = { at: num(f.at), name: str(f.name, 80) || 'Food', ...macros(f) }
    cur.entries.push(entry)
    Object.assign(cur, addMacros(cur, entry))
  }

  const setting = (key: string): unknown => snap.settings[key]?.v
  const bodyProfile: BodyProfileView = {
    heightCm: optional(setting('heightCm')), birthYear: optional(setting('birthYear')), kcalTarget: optional(setting('kcalTarget')),
    sex: str(setting('sex'), 20), activity: str(setting('activity'), 20), dietPref: str(setting('dietPref'), 20), goal: str(setting('goal'), 20),
    weightKg: body.find((b) => b.weightKg !== undefined)?.weightKg,
  }

  return {
    bodyProfile, diets, foodDays, foodCount: allFood.length,
    plans, workouts, workoutCount: allWorkouts.length, body, settings,
    counts: { exercises: exercises.length, sets: allSets.length, water: alive(snap.tables.water).length, steps: alive(snap.tables.steps).length },
  }
}

// ───────── small formatters ─────────
export const fmtInt = (n: number): string => Math.round(n).toLocaleString()
export const fmtKg = (n: number): string => `${(Math.round(n * 10) / 10).toLocaleString()} kg`
export const fmtDate = (ms: number): string => (ms > 0 ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—')
export const fmtDateTime = (ms: number): string =>
  ms > 0 ? new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

/** "just now", "5 min ago", "3 h ago", "12 d ago", then the date. */
export function fmtAgo(ms: number, now: number = Date.now()): string {
  if (!(ms > 0)) return '—'
  const d = now - ms
  if (d < 60_000) return 'just now'
  if (d < 3_600_000) return `${Math.floor(d / 60_000)} min ago`
  if (d < DAY) return `${Math.floor(d / 3_600_000)} h ago`
  if (d < 60 * DAY) return `${Math.floor(d / DAY)} d ago`
  return fmtDate(ms)
}

export const fmtMacros = (m: MacroView): string => `${fmtInt(m.kcal)} kcal · P ${fmtInt(m.protein)} g · C ${fmtInt(m.carbs)} g · F ${fmtInt(m.fat)} g`

export function fmtSet(s: SetView): string {
  const parts: string[] = []
  if (s.kg !== undefined && s.reps !== undefined) parts.push(`${s.kg} kg × ${s.reps}`)
  else if (s.reps !== undefined) parts.push(`${s.reps} reps`)
  else if (s.kg !== undefined) parts.push(`${s.kg} kg`)
  if (s.meters !== undefined) parts.push(s.meters >= 1000 ? `${Math.round(s.meters / 10) / 100} km` : `${s.meters} m`)
  if (s.seconds !== undefined) parts.push(`${Math.floor(s.seconds / 60)}:${String(Math.round(s.seconds % 60)).padStart(2, '0')}`)
  return parts.join(' · ') || '—'
}

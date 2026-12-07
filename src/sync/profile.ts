/**
 * A small profile document per account: `profiles/{uid}`.
 *
 * It holds who the account is (name, e-mail), where the app runs and a handful of totals
 * (workouts, sets, streaks, best lifts). Only the account itself and the app owner (admin) can
 * read it: see `firestore.rules`. It is written after a successful sync, at most once every
 * 10 minutes, and never gets in the way of sync: every problem is swallowed.
 */
import { version as APP_VERSION } from '../../package.json'
import { db, type FitDB } from '../db/db'
import { TEMPLATES } from '../db/seed/templates'
import type { PlanDay } from '../db/types'
import { dayKey } from '../logic/dates'
import { epley1RM, perfKind } from '../logic/pr'
import { currentStreak, longestStreak } from '../logic/streak'
import { getUser } from './auth'
import { firebaseAuth, firebaseStore, isConfigured, withTimeout } from './firebase'

export type Platform = 'ios' | 'android' | 'web' | 'desktop'

export interface BestLift { exercise: string; oneRmKg: number }

export interface ProfileStats {
  /** finished workouts */
  workouts: number
  /** finished sets in those workouts (warm-ups included) */
  sets: number
  /** kg × reps over working sets, rounded */
  volumeKg: number
  prs: number
  /** plans on the account, saved templates included */
  plans: number
  /** plans that are not an unchanged built-in programme */
  customPlans: number
  longestStreak: number
  currentStreak: number
  /** start of the latest finished workout (ms), 0 = none yet */
  lastWorkoutAt: number
  /** top 5 lifts by estimated one-rep max */
  best: BestLift[]
  bodyWeightKg?: number
}

export interface UserProfile {
  uid: string
  email: string
  name: string
  /** when the account was made (ms) */
  createdAt: number
  /** server time of the last profile write (ms once read back) */
  lastSeen: number
  platform: Platform
  appVersion: string
  stats: ProfileStats
}

// ───────── stats (pure) ─────────
export interface ProfileStatsInput {
  workouts: { id: number; startedAt: number; endedAt?: number; del?: 1 }[]
  sets: { workoutId: number; exerciseId: number; kg?: number; reps?: number; seconds?: number; meters?: number; done: number; warm?: 1; isPR?: number; del?: 1 }[]
  plans: { name: string; days: PlanDay[]; del?: 1 }[]
  body: { at: number; weightKg?: number; del?: 1 }[]
  /** exercise id → name (for the best-lift list) */
  exerciseNames: ReadonlyMap<number, string>
  /** the app's built-in programmes; a plan with exactly the same days is not counted as custom */
  builtinPlans?: { days: PlanDay[] }[]
  /** local day (YYYY-MM-DD) the current streak is measured against */
  today?: string
}

export const MAX_BEST = 5
const MAX_COUNT = 100_000_000
const whole = (n: number) => Math.max(0, Math.min(MAX_COUNT, Math.round(Number.isFinite(n) ? n : 0)))
const tenth = (n: number, max: number) => Math.max(0, Math.min(max, Math.round((Number.isFinite(n) ? n : 0) * 10) / 10))

/** The totals shown to the admin, worked out from one account's data. No database, no network. */
export function buildProfileStats(input: ProfileStatsInput): ProfileStats {
  const workouts = input.workouts.filter((w) => !w.del && !!w.endedAt)
  const finished = new Set(workouts.map((w) => w.id))
  const sets = input.sets.filter((s) => !s.del && !!s.done && finished.has(s.workoutId))
  const work = sets.filter((s) => !s.warm)

  const days = workouts.map((w) => dayKey(w.startedAt))
  const plans = input.plans.filter((p) => !p.del)
  const builtin = new Set((input.builtinPlans ?? []).map((p) => JSON.stringify(p.days)))

  const bestByExercise = new Map<number, number>()
  for (const s of work) {
    if (perfKind(s) !== 'load') continue
    const rm = epley1RM(s.kg!, s.reps!)
    if (rm > (bestByExercise.get(s.exerciseId) ?? 0)) bestByExercise.set(s.exerciseId, rm)
  }
  const best: BestLift[] = []
  for (const [id, rm] of bestByExercise) {
    const exercise = (input.exerciseNames.get(id) ?? '').trim().slice(0, 80)
    if (exercise) best.push({ exercise, oneRmKg: tenth(rm, 100_000) })
  }
  best.sort((a, b) => b.oneRmKg - a.oneRmKg || a.exercise.localeCompare(b.exercise))

  const weighIns = input.body.filter((b) => !b.del && typeof b.weightKg === 'number' && b.weightKg > 0).sort((a, b) => b.at - a.at)

  const stats: ProfileStats = {
    workouts: whole(workouts.length),
    sets: whole(sets.length),
    volumeKg: Math.min(1e12, whole0(work.reduce((sum, s) => sum + (s.kg ?? 0) * (s.reps ?? 0), 0))),
    prs: whole(work.filter((s) => s.isPR).length),
    plans: whole(plans.length),
    customPlans: whole(plans.filter((p) => !builtin.has(JSON.stringify(p.days))).length),
    longestStreak: whole(longestStreak(days)),
    currentStreak: whole(currentStreak(days, input.today ?? dayKey())),
    lastWorkoutAt: whole0(Math.max(0, ...workouts.map((w) => w.startedAt))),
    best: best.slice(0, MAX_BEST),
  }
  if (weighIns.length) stats.bodyWeightKg = tenth(weighIns[0].weightKg!, 1000)
  return stats
}
/** a time in ms: whole and never negative (no upper cap like the counters) */
function whole0(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

// ───────── where the app runs ─────────
export function detectPlatform(g: unknown = globalThis): Platform {
  const w = g as { fitDesktop?: unknown; Capacitor?: { getPlatform?: () => string } } | null
  try {
    if (w && typeof w === 'object' && 'fitDesktop' in w) return 'desktop'
    const p = w?.Capacitor?.getPlatform?.()
    return p === 'ios' || p === 'android' ? p : 'web'
  } catch {
    return 'web'
  }
}

// ───────── publishing ─────────
export const PROFILE_EVERY_MS = 10 * 60_000
const LAST_KEY = 'fitnote.profileAt'
let lastTry: { uid: string; at: number } | null = null

function readLastTry(uid: string): number {
  if (lastTry?.uid === uid) return lastTry.at
  try {
    const [who, at] = (localStorage.getItem(LAST_KEY) ?? '').split(':')
    return who === uid && Number.isFinite(Number(at)) ? Number(at) : 0
  } catch {
    return 0
  }
}
function rememberTry(uid: string, at: number): void {
  lastTry = { uid, at }
  try { localStorage.setItem(LAST_KEY, `${uid}:${at}`) } catch { /* private mode */ }
}

async function localStats(d: FitDB): Promise<ProfileStats> {
  const [workouts, sets, plans, body, exercises] = await Promise.all([
    d.workouts.toArray(), d.sets.toArray(), d.plans.toArray(), d.body.toArray(), d.exercises.toArray(),
  ])
  return buildProfileStats({
    workouts, sets, plans, body,
    exerciseNames: new Map(exercises.filter((e) => !e.del).map((e) => [e.id, e.name])),
    builtinPlans: TEMPLATES,
  })
}

/**
 * Writes this account's profile document. Does nothing for guests, unconfirmed accounts, builds
 * without Firebase, or when it already ran in the last 10 minutes (pass `force` to skip that).
 * Never throws: resolves `true` when the document was written.
 */
export async function publishProfile(force = false, d: FitDB = db): Promise<boolean> {
  try {
    const u = getUser()
    if (!isConfigured() || !u || !u.canSync) return false
    const now = Date.now()
    const last = readLastTry(u.uid)
    if (!force && last <= now && now - last < PROFILE_EVERY_MS) return false
    rememberTry(u.uid, now) // counts attempts, so a refused write is not retried on every sync

    const stats = await localStats(d)
    const [{ store, m }, { auth }] = await Promise.all([firebaseStore(), firebaseAuth()])
    if (auth.currentUser?.uid !== u.uid) return false
    const made = Date.parse(auth.currentUser.metadata.creationTime ?? '')
    const ref = m.doc(store, 'profiles', u.uid)
    await withTimeout(async () => {
      // the join date never changes once it is stored (the rules insist on it)
      const old = await m.getDocFromServer(ref)
      const kept = old.exists() ? (old.get('createdAt') as unknown) : undefined
      const createdAt = typeof kept === 'number' && Number.isSafeInteger(kept) ? kept : Number.isFinite(made) && made > 0 ? made : now
      await m.setDoc(ref, {
        uid: u.uid,
        email: (u.email ?? '').slice(0, 254),
        name: (u.name ?? '').trim().slice(0, 80),
        createdAt,
        lastSeen: m.serverTimestamp(),
        platform: detectPlatform(),
        appVersion: String(APP_VERSION ?? '').slice(0, 20),
        stats,
      })
    })
    return true
  } catch {
    return false
  }
}

/** Removes this account's profile document (call it before deleting the account). Never throws. */
export async function deleteProfile(): Promise<boolean> {
  try {
    const u = getUser()
    if (!isConfigured() || !u) return false
    const { store, m } = await firebaseStore()
    await withTimeout(() => m.deleteDoc(m.doc(store, 'profiles', u.uid)))
    lastTry = null
    try { localStorage.removeItem(LAST_KEY) } catch { /* private mode */ }
    return true
  } catch {
    return false
  }
}

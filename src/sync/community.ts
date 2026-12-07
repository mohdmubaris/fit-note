/**
 * Shared plan templates: the top-level `templates/{id}` collection.
 *
 *  • Anyone signed in with a confirmed e-mail (or Google / Apple) can read them and share their own.
 *  • A template stores the exercise *name* next to its id, so plans with custom exercises still
 *    read well for everyone; `toPlanDays` turns a template back into days for this device.
 *  • One person can share up to 20 plans: the document id is "<uid>_<slot 0…19>", which the
 *    security rules check (a limit that needs no server code).
 *  • Sharing the same plan name again updates that template instead of adding a second one.
 */
import { db } from '../db/db'
import { BUILTIN_MAX_ID } from '../db/ids'
import type { PlanDay, PlanItem } from '../db/types'
import { getUser } from './auth'
import { SyncError, firebaseStore, isConfigured, withTimeout } from './firebase'

export interface CommunityTemplate { id: string; ownerUid: string; ownerName: string; name: string; emoji: string; days: { name: string; items: { exerciseId: number; exerciseName: string; sets: number; reps: number; rest: number }[] }[]; createdAt: number; updatedAt: number; featured: boolean; uses: number }

type TemplateDay = CommunityTemplate['days'][number]

export const MAX_TEMPLATE_NAME = 50
export const MAX_TEMPLATE_DAYS = 7
export const MAX_TEMPLATE_ITEMS = 15
/** how many plans one person can share (the rules allow slots 0…19) */
export const MAX_SHARED_TEMPLATES = 20
const MAX_DAY_NAME = 40
const MAX_EXERCISE_NAME = 80
const MAX_OWNER_NAME = 60
const COLLECTION = 'templates'

// ───────── pure helpers ─────────
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
/** a whole number inside [min, max]; `fallback` when it isn't a number at all */
const int = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback
const emojiOf = (v: unknown): string => Array.from(text(v, 64)).slice(0, 8).join('')
/** Firestore timestamp, a number or nothing → ms */
function millis(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  const t = v as { toMillis?: () => number } | null
  if (t && typeof t === 'object' && typeof t.toMillis === 'function') {
    try { return t.toMillis() } catch { return 0 }
  }
  return 0
}

function cleanItem(raw: unknown): TemplateDay['items'][number] | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const exerciseName = text(r.exerciseName, MAX_EXERCISE_NAME)
  const exerciseId = typeof r.exerciseId === 'number' && Number.isSafeInteger(r.exerciseId) && r.exerciseId > 0 ? r.exerciseId : 0
  if (!exerciseName && !exerciseId) return null
  return { exerciseId, exerciseName, sets: int(r.sets, 1, 20, 3), reps: int(r.reps, 1, 500, 10), rest: int(r.rest, 0, 3600, 90) }
}

/**
 * A plan's days in the shape that is stored online: trimmed names, at most 7 days and 15 exercises
 * per day, each with its exercise name. Exercises without a known name and empty days are left out.
 */
export function toTemplateDays(days: PlanDay[], nameById: ReadonlyMap<number, string>): CommunityTemplate['days'] {
  const out: CommunityTemplate['days'] = []
  for (const d of Array.isArray(days) ? days : []) {
    if (out.length >= MAX_TEMPLATE_DAYS) break
    const items: TemplateDay['items'] = []
    for (const it of Array.isArray(d?.items) ? d.items : []) {
      if (items.length >= MAX_TEMPLATE_ITEMS) break
      const item = cleanItem({ ...it, exerciseName: nameById.get(it?.exerciseId) })
      if (item && item.exerciseName && item.exerciseId) items.push(item)
    }
    if (items.length) out.push({ name: text(d.name, MAX_DAY_NAME) || `Day ${out.length + 1}`, items })
  }
  return out
}

/** A stored document → a template with every field checked, or `null` when it is unusable. */
export function parseTemplate(id: string, raw: unknown): CommunityTemplate | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = text(r.name, MAX_TEMPLATE_NAME)
  const ownerUid = text(r.ownerUid, 128)
  if (!name || !ownerUid) return null
  const days: CommunityTemplate['days'] = []
  for (const d of Array.isArray(r.days) ? (r.days as unknown[]).slice(0, MAX_TEMPLATE_DAYS) : []) {
    if (!d || typeof d !== 'object') continue
    const day = d as Record<string, unknown>
    const items = (Array.isArray(day.items) ? (day.items as unknown[]).slice(0, MAX_TEMPLATE_ITEMS) : []).map(cleanItem).filter((x) => x !== null)
    if (items.length) days.push({ name: text(day.name, MAX_DAY_NAME) || `Day ${days.length + 1}`, items })
  }
  if (!days.length) return null
  const createdAt = millis(r.createdAt)
  return {
    id, ownerUid, name, days,
    ownerName: text(r.ownerName, MAX_OWNER_NAME) || 'Fit Note user',
    emoji: emojiOf(r.emoji) || '📋',
    createdAt,
    updatedAt: millis(r.updatedAt) || createdAt,
    featured: r.featured === true,
    uses: int(r.uses, 0, Number.MAX_SAFE_INTEGER, 0),
  }
}

/** Featured first, then newest. */
export function sortTemplates(list: CommunityTemplate[]): CommunityTemplate[] {
  return [...list].sort((a, b) => Number(b.featured) - Number(a.featured) || b.createdAt - a.createdAt || a.id.localeCompare(b.id))
}

/**
 * A template → plan days for this device.
 *  • built-in exercise ids are the same everywhere, so they are used as they are;
 *  • anything else is looked up by name in `idByName` (the exact name first, then lower-cased),
 *    and as a last resort by id (your own custom exercise on another of your devices);
 *  • exercises that can't be found are skipped, and so are days left with none.
 */
export function toPlanDays(t: CommunityTemplate, knownExerciseIds: Set<number>, idByName: Map<string, number>): PlanDay[] {
  const out: PlanDay[] = []
  for (const d of t.days.slice(0, MAX_TEMPLATE_DAYS)) {
    const items: PlanItem[] = []
    for (const it of d.items.slice(0, MAX_TEMPLATE_ITEMS)) {
      const builtIn = Number.isSafeInteger(it.exerciseId) && it.exerciseId >= 1 && it.exerciseId <= BUILTIN_MAX_ID
      const name = (it.exerciseName ?? '').trim()
      let id: number | undefined
      if (builtIn && knownExerciseIds.has(it.exerciseId)) id = it.exerciseId
      else if (name) id = idByName.get(name) ?? idByName.get(name.toLowerCase())
      if (id === undefined && knownExerciseIds.has(it.exerciseId)) id = it.exerciseId
      if (id === undefined) continue
      items.push({ exerciseId: id, sets: int(it.sets, 1, 20, 3), reps: int(it.reps, 1, 500, 10), rest: int(it.rest, 0, 3600, 90) })
    }
    if (items.length) out.push({ name: text(d.name, MAX_DAY_NAME) || `Day ${out.length + 1}`, items })
  }
  return out
}

// ───────── network ─────────
/** Signed in, e-mail confirmed (or Google / Apple) and this build has Firebase. */
export function canShare(): boolean {
  const u = getUser()
  return isConfigured() && !!u && u.canSync
}

async function fetchMine(uid: string): Promise<CommunityTemplate[]> {
  const { store, m } = await firebaseStore()
  return withTimeout(async () => {
    const snap = await m.getDocsFromServer(m.query(m.collection(store, COLLECTION), m.where('ownerUid', '==', uid), m.limit(MAX_SHARED_TEMPLATES + 10)))
    return sortTemplates(snap.docs.map((d) => parseTemplate(d.id, d.data())).filter((t) => t !== null))
  })
}

/**
 * Shares a plan. Returns the template id. Sharing a plan with a name you already shared updates
 * that template. Throws an `Error` whose message is fine to show.
 */
export async function publishTemplate(plan: { name: string; emoji: string; days: PlanDay[] }): Promise<string> {
  const u = getUser()
  if (!isConfigured()) throw new SyncError('not-configured')
  if (!u) throw new SyncError('unauthenticated')
  if (!u.canSync) throw new Error('Confirm your email first, then you can share plans.')
  const name = text(plan.name, MAX_TEMPLATE_NAME)
  if (!name) throw new Error('Give the plan a name first.')
  const exercises = await db.exercises.toArray()
  const days = toTemplateDays(plan.days, new Map(exercises.filter((e) => !e.del).map((e) => [e.id, e.name])))
  if (!days.length) throw new Error('Add at least one exercise before sharing.')
  const emoji = emojiOf(plan.emoji) || '📋'
  const ownerName = text(u.name, MAX_OWNER_NAME) || 'Fit Note user'

  const mine = await fetchMine(u.uid)
  const { store, m } = await firebaseStore()
  const again = mine.find((t) => t.name === name)
  if (again) {
    await withTimeout(() => m.updateDoc(m.doc(store, COLLECTION, again.id), { name, emoji, days, ownerName, updatedAt: m.serverTimestamp() }))
    return again.id
  }
  const taken = new Set(mine.map((t) => t.id))
  let id = ''
  for (let slot = 0; slot < MAX_SHARED_TEMPLATES && !id; slot++) if (!taken.has(`${u.uid}_${slot}`)) id = `${u.uid}_${slot}`
  if (!id) throw new Error(`You can share up to ${MAX_SHARED_TEMPLATES} plans. Remove one first.`)
  await withTimeout(() => m.setDoc(m.doc(store, COLLECTION, id), {
    id, ownerUid: u.uid, ownerName, name, emoji, days,
    createdAt: m.serverTimestamp(), updatedAt: m.serverTimestamp(), featured: false, uses: 0,
  }))
  return id
}

/** Takes one of your shared plans down again. */
export async function unpublishTemplate(id: string): Promise<void> {
  const { store, m } = await firebaseStore()
  await withTimeout(() => m.deleteDoc(m.doc(store, COLLECTION, id)))
}

/** Featured first, then newest. `[]` when sharing isn't available here, offline, or on any problem. */
export async function listCommunityTemplates(max = 50): Promise<CommunityTemplate[]> {
  if (!canShare()) return []
  const n = Math.max(1, Math.min(100, Math.round(max) || 50))
  try {
    const { store, m } = await firebaseStore()
    return await withTimeout(async () => {
      const col = m.collection(store, COLLECTION)
      // two simple queries instead of one that would need a composite index
      const [featured, newest] = await Promise.all([
        m.getDocsFromServer(m.query(col, m.where('featured', '==', true), m.limit(Math.min(n, 30)))),
        m.getDocsFromServer(m.query(col, m.orderBy('createdAt', 'desc'), m.limit(n))),
      ])
      const byId = new Map<string, CommunityTemplate>()
      for (const d of [...featured.docs, ...newest.docs]) {
        const t = parseTemplate(d.id, d.data())
        if (t) byId.set(t.id, t)
      }
      return sortTemplates([...byId.values()]).slice(0, n)
    })
  } catch {
    return []
  }
}

/** The plans you shared. `[]` when signed out, offline, or on any problem. */
export async function listMyTemplates(): Promise<CommunityTemplate[]> {
  const u = getUser()
  if (!canShare() || !u) return []
  try {
    return await fetchMine(u.uid)
  } catch {
    return []
  }
}

/**
 * Counts one use of a template (once per person: the rules refuse a second time). Call it after
 * someone adds a shared plan to their own plans. Never throws.
 */
export async function markTemplateUsed(id: string): Promise<boolean> {
  const u = getUser()
  if (!canShare() || !u) return false
  try {
    const { store, m } = await firebaseStore()
    await withTimeout(async () => {
      const b = m.writeBatch(store)
      b.set(m.doc(store, COLLECTION, id, 'uses', u.uid), { at: m.serverTimestamp() })
      b.update(m.doc(store, COLLECTION, id), { uses: m.increment(1) })
      await b.commit()
    })
    return true
  } catch {
    return false
  }
}

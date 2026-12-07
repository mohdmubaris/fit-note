/**
 * Admin panel — the Firestore side. Every call here only works for the admin account named in
 * `firestore.rules`; for anyone else Firestore answers "permission-denied" (see `isDenied`).
 * Nothing is written to the console and nothing is kept between page loads.
 */
import { SYNCED_TABLES } from '../db/db'
import { SEED_EXERCISES } from '../db/seed/exercises'
import { parseTemplate, sortTemplates, type CommunityTemplate } from '../sync/community'
import { MAX_CHUNKS, SyncDataError, decodeSnapshot, importKey, sanitizeSnapshot } from '../sync/core'
import { firebaseStore, toSyncError, withTimeout } from '../sync/firebase'
import { LOCAL_SETTINGS, cryptoContext } from '../sync/local'
import { parseProfile, toMillis, viewSnapshot, type AdminUser, type DataView } from './logic'

const TIMEOUT = 45_000
/** safety caps: one read is billed per document */
const MAX_PROFILES = 5000
const MAX_TEMPLATES = 1000

export const isDenied = (e: unknown): boolean => toSyncError(e).code === 'permission-denied'

/** A short message that is fine to show for any failed admin call. */
export function adminMessage(e: unknown): string {
  if (e instanceof SyncDataError) return e.message
  const code = toSyncError(e).code
  if (code === 'permission-denied') return 'This account is not allowed to do that.'
  if (code === 'unavailable' || code === 'network-request-failed') return "Can't reach the server. Check your internet connection and try again."
  if (code === 'timeout') return 'The server is taking too long. Try again.'
  if (code === 'resource-exhausted') return "Today's free database limit is used up. Try again tomorrow."
  if (code === 'not-configured') return 'This build has no Firebase settings, so there is nothing to show.'
  if (code === 'unauthenticated') return 'Please sign in again.'
  return 'Something went wrong. Please try again.'
}

/** Every profile document. Throws (permission-denied) when the signed-in account is not the admin. */
export async function loadProfiles(): Promise<AdminUser[]> {
  const { store, m } = await firebaseStore()
  return withTimeout(async () => {
    const snap = await m.getDocsFromServer(m.query(m.collection(store, 'profiles'), m.limit(MAX_PROFILES)))
    return snap.docs.map((d) => parseProfile(d.id, d.data()))
  }, TIMEOUT)
}

export async function loadTemplates(): Promise<CommunityTemplate[]> {
  const { store, m } = await firebaseStore()
  return withTimeout(async () => {
    const snap = await m.getDocsFromServer(m.query(m.collection(store, 'templates'), m.limit(MAX_TEMPLATES)))
    return sortTemplates(snap.docs.map((d) => parseTemplate(d.id, d.data())).filter((t) => t !== null))
  }, TIMEOUT)
}

export async function setFeatured(id: string, featured: boolean): Promise<void> {
  const { store, m } = await firebaseStore()
  await withTimeout(() => m.updateDoc(m.doc(store, 'templates', id), { featured }), TIMEOUT)
}

export async function deleteTemplate(id: string): Promise<void> {
  const { store, m } = await firebaseStore()
  await withTimeout(() => m.deleteDoc(m.doc(store, 'templates', id)), TIMEOUT)
}

export interface UserData {
  /** revision of the copy and when it was uploaded */
  rev: number
  uploadedAt: number
  /** size of the encrypted copy in characters */
  size: number
  view: DataView
}

const BUILTIN_NAMES: ReadonlyMap<number, string> = new Map(SEED_EXERCISES.map((e) => [e.id, e.name]))

/**
 * Reads one person's synced copy (key + meta + chunks) and decodes it with the same code the app
 * uses. `null` = this account has not synced anything. Read-only.
 */
export async function loadUserData(uid: string): Promise<UserData | null> {
  const { store, m } = await firebaseStore()
  const ref = (name: string) => m.doc(store, 'users', uid, 'sync', name)
  return withTimeout(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const [meta, keyDoc] = await Promise.all([m.getDocFromServer(ref('meta')), m.getDocFromServer(ref('key'))])
      if (!meta.exists()) return null
      const k = keyDoc.exists() ? (keyDoc.get('k') as unknown) : null
      if (typeof k !== 'string') throw new SyncDataError('decrypt')
      const id = meta.get('id') as unknown
      const chunks = meta.get('chunks') as unknown
      if (meta.get('v') !== 1) throw new SyncDataError('newer')
      if (typeof id !== 'string' || typeof chunks !== 'number' || !Number.isInteger(chunks) || chunks < 1 || chunks > MAX_CHUNKS) throw new SyncDataError('corrupt')
      const parts = await Promise.all(Array.from({ length: chunks }, (_, i) => m.getDocFromServer(ref('c' + i))))
      // the person's app uploaded a new copy while we were reading: read again
      if (parts.some((p) => !p.exists() || p.get('id') !== id || typeof p.get('d') !== 'string')) continue
      const raw = await decodeSnapshot(parts.map((p) => p.get('d') as string), await importKey(k), cryptoContext(uid))
      const snap = sanitizeSnapshot(raw, SYNCED_TABLES, LOCAL_SETTINGS)
      const rev = meta.get('rev') as unknown
      const size = meta.get('size') as unknown
      return {
        rev: typeof rev === 'number' ? rev : 0,
        uploadedAt: toMillis(meta.get('at')),
        size: typeof size === 'number' ? size : 0,
        view: viewSnapshot(snap, BUILTIN_NAMES),
      }
    }
    throw new SyncDataError('corrupt')
  }, TIMEOUT)
}

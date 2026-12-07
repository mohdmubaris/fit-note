/**
 * Automatic sync between all devices signed in to the same account.
 *
 *   this device ──merge──► one encrypted copy in users/{uid}/sync/* ◄──merge── other devices
 *
 *  • Starts by itself after sign-in. A new device gets everything at once.
 *  • A change here is uploaded a few seconds later; other open devices update live.
 *  • Works offline: changes wait on the device and go up when the connection is back.
 *  • Problems are retried with growing pauses (5 s, 10 s, 20 s … up to 15 min).
 *  • The copy is gzip + AES-256-GCM. Its key lives in the account's private area in Firestore,
 *    which the security rules open only to the signed-in owner.
 *
 * Call `startSync()` once when the app starts. Guests never load Firebase.
 */
import { useSyncExternalStore } from 'react'
import { db } from '../db/db'
import { getUser, hasAccountHint, onUser, refreshUser, signOut, watchAuth, type AppUser } from './auth'
import { MAX_CHUNKS, SyncDataError, importKey, newKeyString, nextRev, revConflict } from './core'
import { SyncError, firebaseStore, isConfigured, toSyncError, withTimeout } from './firebase'
import {
  SyncBusyError, clearSyncedData, forgetOwner, markOwnTransaction, readMeta, syncOnce, watchLocalChanges,
  type Remote, type RemoteHead, type Session,
} from './local'
import { publishProfile } from './profile'

export type SyncState = 'off' | 'idle' | 'syncing' | 'error'
export interface SyncStatus {
  state: SyncState
  /** last successful sync on this device (ms), or null */
  lastSyncedAt: number | null
  /** friendly message while `state` is 'error' */
  error?: string
  /**
   * why sync is off although someone is signed in:
   * 'verify' = the email isn't confirmed yet, 'other-account' = this device holds another account's data
   */
  blocked?: 'verify' | 'other-account'
  online: boolean
}

// ───────── status (tiny store) ─────────
const isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)
let status: SyncStatus = { state: 'off', lastSyncedAt: null, online: isOnline() }
const subs = new Set<() => void>()
function set(patch: Partial<SyncStatus>): void {
  status = { ...status, ...patch }
  subs.forEach((f) => f())
}
export const getSyncStatus = (): SyncStatus => status
export function onSyncStatus(cb: (s: SyncStatus) => void): () => void {
  const f = () => cb(status)
  subs.add(f)
  return () => { subs.delete(f) }
}
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb) } }, getSyncStatus)
}

// ───────── Firestore side ─────────
type FS = typeof import('firebase/firestore')
type Store = import('firebase/firestore').Firestore
const OP_TIMEOUT = 45_000
const chunkIds = Array.from({ length: MAX_CHUNKS }, (_, i) => 'c' + i)
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')

function headOf(snap: { exists(): boolean; get(field: string): unknown }): RemoteHead | null {
  if (!snap.exists()) return null
  const rev = snap.get('rev')
  const id = snap.get('id')
  const chunks = snap.get('chunks')
  if (snap.get('v') !== 1) throw new SyncDataError('newer')
  if (typeof rev !== 'number' || typeof id !== 'string' || typeof chunks !== 'number' || chunks < 1 || chunks > MAX_CHUNKS) throw new SyncDataError('corrupt')
  return { rev, id, chunks }
}

function firestoreRemote(m: FS, store: Store, uid: string): Remote {
  const ref = (name: string) => m.doc(store, 'users', uid, 'sync', name)
  return {
    head: () => withTimeout(async () => headOf(await m.getDocFromServer(ref('meta'))), OP_TIMEOUT),
    read: (head) => withTimeout(async () => {
      const parts = await Promise.all(chunkIds.slice(0, head.chunks).map((c) => m.getDocFromServer(ref(c))))
      // another device was writing: the caller reads again
      if (parts.some((p) => !p.exists() || p.get('id') !== head.id || typeof p.get('d') !== 'string')) return null
      return parts.map((p) => p.get('d') as string)
    }, OP_TIMEOUT),
    write: (base, chunks) => withTimeout(() => m.runTransaction(store, async (tx) => {
      const cur = headOf(await tx.get(ref('meta')))
      // someone uploaded since we merged → don't overwrite; the caller merges with theirs first
      if (revConflict(cur?.rev, base?.rev ?? 0) || (cur?.id ?? null) !== (base?.id ?? null)) return null
      const next: RemoteHead = { rev: nextRev(cur?.rev), id: randomId(), chunks: chunks.length }
      chunks.forEach((d, i) => tx.set(ref(chunkIds[i]), { rev: next.rev, id: next.id, d }))
      for (let i = chunks.length; i < (cur?.chunks ?? 0); i++) tx.delete(ref(chunkIds[i]))
      tx.set(ref('meta'), { v: 1, rev: next.rev, id: next.id, chunks: next.chunks, size: chunks.reduce((n, c) => n + c.length, 0), at: m.serverTimestamp() })
      return next
    }), OP_TIMEOUT),
  }
}

/** The account's key: made by the first device, then read by the others. */
function accountKey(m: FS, store: Store, uid: string): Promise<CryptoKey> {
  const ref = m.doc(store, 'users', uid, 'sync', 'key')
  return withTimeout(async () => {
    const k = await m.runTransaction(store, async (tx) => {
      const s = await tx.get(ref)
      if (s.exists()) return s.get('k') as unknown
      const fresh = newKeyString()
      tx.set(ref, { k: fresh, at: m.serverTimestamp() })
      return fresh
    })
    if (typeof k !== 'string') throw new SyncDataError('decrypt')
    return importKey(k)
  }, OP_TIMEOUT)
}

// ───────── session ─────────
interface Live extends Session {
  m: FS
  store: Store
  stop: () => void
}
let live: Live | null = null
let token = 0 // goes up whenever the account or its state changes; stale async work checks it and stops
let queue: Promise<unknown> = Promise.resolve()
let timer: ReturnType<typeof setTimeout> | null = null
let failures = 0
let unUser: (() => void) | null = null
let handled: string | null = null
let cleanup: (() => void) | null = null // listeners of a blocked / retrying state

const DEBOUNCE = 3000
/** pause before retry number `n` (1, 2, 3 …): 5 s, 10 s, 20 s … capped at 15 min, with a little jitter */
export function backoff(n: number, random: () => number = Math.random): number {
  return Math.round(Math.min(15 * 60_000, 5000 * 2 ** Math.max(0, n - 1)) * (0.8 + random() * 0.4))
}

/** one thing at a time: never two pulls / pushes at once */
function run<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn)
  queue = p.catch(() => {})
  return p
}

function soon(ms = DEBOUNCE): void {
  if (!live) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { timer = null; void syncNow() }, ms)
}

function message(e: unknown): string {
  if (e instanceof SyncDataError || e instanceof SyncBusyError) return e.message
  return toSyncError(e).message
}

/** Sync right now (button, app back in front, connection back …). Resolves with how many things changed here. */
export function syncNow(): Promise<number> {
  if (!live) {
    // waiting for the email to be confirmed: look again, the person may just have tapped the link
    if (status.blocked === 'verify') void refreshUser().catch(() => {})
    return Promise.resolve(0)
  }
  const mine = token
  return run(async () => {
    const s = live
    if (!s || mine !== token) return 0
    if (timer) { clearTimeout(timer); timer = null }
    if (!isOnline()) {
      set({ state: 'idle', online: false, error: undefined })
      return 0
    }
    set({ state: 'syncing', online: true })
    try {
      let res: { pulled: number; pushed: boolean }
      try {
        res = await syncOnce(db, s)
      } catch (e) {
        // the key was replaced (the account copy was erased and started again): fetch it once and retry
        if (!(e instanceof SyncDataError) || e.code !== 'decrypt') throw e
        s.key = await accountKey(s.m, s.store, s.uid)
        s.cache = null
        res = await syncOnce(db, s)
      }
      if (mine !== token) return 0
      failures = 0
      set({ state: 'idle', lastSyncedAt: Date.now(), error: undefined })
      // small admin-only profile (totals, last seen): at most every 10 minutes, never breaks sync
      void publishProfile()
      return res.pulled
    } catch (e) {
      if (mine !== token) return 0
      failures++
      set({ state: 'error', error: message(e), online: isOnline() })
      soon(backoff(failures))
      return 0
    }
  })
}

// ───────── starting / stopping for one account ─────────
function end(): void {
  token++
  if (timer) { clearTimeout(timer); timer = null }
  live?.stop()
  live = null
  cleanup?.()
  cleanup = null
}

async function begin(u: AppUser): Promise<void> {
  end()
  const mine = token
  const stale = () => mine !== token

  // email + password accounts confirm their address first (the security rules require it)
  if (!u.canSync) {
    set({ state: 'off', blocked: 'verify', error: undefined })
    // back from the mail app → check again
    const recheck = () => { if (document.visibilityState === 'visible') void refreshUser().catch(() => {}) }
    document.addEventListener('visibilitychange', recheck)
    cleanup = () => document.removeEventListener('visibilitychange', recheck)
    // it may have been confirmed on another device since this one last looked
    if (isOnline()) void refreshUser().catch(() => {})
    return
  }

  const meta = await readMeta(db)
  if (stale()) return
  // this device's data belongs to another account → ask before doing anything (see `resolveDeviceData`)
  if (meta.owner && meta.owner !== u.uid) {
    set({ state: 'off', blocked: 'other-account', error: undefined, lastSyncedAt: null })
    return
  }

  set({ state: 'syncing', blocked: undefined, error: undefined, lastSyncedAt: meta.owner === u.uid ? meta.at ?? null : null, online: isOnline() })
  let m: FS, store: Store, key: CryptoKey
  try {
    ;({ m, store } = await firebaseStore())
    key = await accountKey(m, store, u.uid)
  } catch (e) {
    if (stale()) return
    failures++
    set({ state: 'error', error: message(e), online: isOnline() })
    const again = () => { if (!stale()) void begin(u) }
    const t = setTimeout(again, backoff(failures))
    window.addEventListener('online', again)
    cleanup = () => { clearTimeout(t); window.removeEventListener('online', again) }
    return
  }
  if (stale()) return

  const onVisible = () => {
    if (document.visibilityState === 'visible') soon(300)
    else if (timer) void syncNow() // going to the background with changes waiting: send them now
  }
  const onOnline = () => { set({ online: true }); soon(300) }
  const onOffline = () => set({ online: false })
  const unHooks = watchLocalChanges(db, () => soon())
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  let unSnap = () => {}
  const session: Live = {
    uid: u.uid, key, m, store, cache: null,
    remote: firestoreRemote(m, store, u.uid),
    onTx: markOwnTransaction,
    stop: () => {
      unSnap()
      unHooks()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    },
  }
  live = session
  await syncNow()
  if (stale()) return
  // live: another device uploaded → merge it in right away
  unSnap = m.onSnapshot(
    m.doc(store, 'users', u.uid, 'sync', 'meta'),
    (s) => {
      if (s.metadata.hasPendingWrites) return
      const id = s.exists() ? (s.get('id') as unknown) : null
      if (session.cache && id !== (session.cache.head?.id ?? null)) soon(300)
    },
    () => { /* the regular sync reports problems */ },
  )
}

function onUserChange(u: AppUser | null | undefined): void {
  if (u === undefined) return
  const sig = u ? `${u.uid}:${u.canSync}` : null
  if (sig === handled) return
  handled = sig
  failures = 0
  if (!u) {
    end()
    set({ state: 'off', blocked: undefined, error: undefined })
    return
  }
  void begin(u).catch((e) => set({ state: 'error', error: message(e) }))
}

/**
 * Call once when the app starts (and again after a sign-in; it is safe to repeat).
 * Does nothing in builds without Firebase config, and does not load Firebase for guests.
 */
export async function startSync(): Promise<void> {
  if (!isConfigured()) return
  unUser ??= onUser(onUserChange)
  if (hasAccountHint() || getUser()) await watchAuth()
  onUserChange(getUser()) // picks up again after `deleteCloudData` or a change we already saw
}

/** Stops syncing on this device (the data on the device stays). `startSync()` turns it back on. */
export function stopSync(): void {
  unUser?.()
  unUser = null
  handled = null
  failures = 0
  end()
  set({ state: 'off', blocked: undefined, error: undefined })
}

/**
 * Answer to "this device holds another account's data":
 *  'replace' — remove that data from this device and show the signed-in account's data instead;
 *  'merge'   — add this device's data to the signed-in account.
 */
export async function resolveDeviceData(mode: 'replace' | 'merge'): Promise<void> {
  const u = getUser()
  if (!u || status.blocked !== 'other-account') return
  if (mode === 'replace') await clearSyncedData(db, markOwnTransaction)
  else await forgetOwner(db)
  await begin(u)
}

/**
 * Sign-out when Fit Note needs an account: sends the last changes, signs out, then removes the
 * account's data from this device, so the next person who signs in here never sees it (it is safe in
 * the account and comes back on the next sign-in). Throws, and stays signed in, when the last changes
 * could not be saved, unless `force` is set.
 */
export async function signOutAndClear(force = false): Promise<void> {
  const u = getUser()
  if (!force && u?.canSync && status.blocked !== 'other-account') {
    if (!isOnline()) throw new SyncError('unsaved-changes')
    await syncNow()
    if (status.state === 'error') throw new SyncError('unsaved-changes')
  }
  await signOut()
  end()
  handled = null
  await clearDeviceData()
}

/** Removes everything that syncs from this device (photos, PIN and the look of the app stay). */
export function clearDeviceData(): Promise<void> {
  return clearSyncedData(db, markOwnTransaction)
}

/** Erases the account's synced copy and its key from the server (used before deleting the account). */
export async function deleteCloudData(): Promise<void> {
  const u = getUser()
  if (!isConfigured() || !u) return
  end()
  set({ state: 'off', error: undefined })
  handled = null
  const { m, store } = await firebaseStore()
  await withTimeout(async () => {
    const b = m.writeBatch(store)
    for (const name of [...chunkIds, 'meta', 'key']) b.delete(m.doc(store, 'users', u.uid, 'sync', name))
    await b.commit()
  }, OP_TIMEOUT)
  await forgetOwner(db)
}

/**
 * Accounts (Firebase Authentication): email + password everywhere, Google and Apple on the web.
 *
 * An account is optional. Guests never load Firebase: we only remember a tiny "has an account"
 * hint on the device and load Firebase when it is set, or when someone presses a sign-in button.
 * Every call has a 30 s time limit and throws a `SyncError` with a friendly message.
 */
import { useSyncExternalStore } from 'react'
import type { User as FbUser } from 'firebase/auth'
import { SyncError, firebaseAuth, isConfigured, isNative, withTimeout } from './firebase'

export type Provider = 'password' | 'google' | 'apple'
export type SocialProvider = Exclude<Provider, 'password'>

export interface AppUser {
  uid: string
  email: string | null
  name: string | null
  provider: Provider
  /** email address confirmed (always true for Google / Apple) */
  verified: boolean
  /** only confirmed-email or Google / Apple accounts may sync (the server rules enforce the same) */
  canSync: boolean
}

export const MIN_PASSWORD = 10

// ───────── "has an account on this device" hint ─────────
const HINT = 'fitnote.account'
/** True when someone signed in on this device before (so it's worth loading Firebase at start). */
export function hasAccountHint(): boolean {
  try { return localStorage.getItem(HINT) === '1' } catch { return false }
}
function setHint(on: boolean): void {
  try { if (on) localStorage.setItem(HINT, '1'); else localStorage.removeItem(HINT) } catch { /* private mode */ }
}

// ───────── current user (tiny store) ─────────
/** `undefined` = still finding out, `null` = guest */
let current: AppUser | null | undefined = isConfigured() && hasAccountHint() ? undefined : null
const subs = new Set<() => void>()
const publish = (u: AppUser | null) => {
  const same = !!u && !!current && u.uid === current.uid && u.email === current.email && u.name === current.name
    && u.provider === current.provider && u.verified === current.verified
  if (u === current || same) return
  current = u
  if (u) setHint(true)
  subs.forEach((f) => f())
}

function toUser(u: FbUser): AppUser {
  const ids = u.providerData.map((p) => p.providerId)
  const provider: Provider = ids.includes('google.com') ? 'google' : ids.includes('apple.com') ? 'apple' : 'password'
  const verified = u.emailVerified || provider !== 'password'
  return { uid: u.uid, email: u.email, name: u.displayName, provider, verified, canSync: verified }
}

let watching: Promise<void> | null = null
/** Starts listening for sign-in changes (loads Firebase). Safe to call many times. */
export function watchAuth(): Promise<void> {
  if (!isConfigured()) return Promise.resolve()
  watching ??= firebaseAuth()
    .then(({ auth, m }) => {
      m.onAuthStateChanged(auth, (u) => publish(u ? toUser(u) : null))
      return auth.authStateReady()
    })
    .catch(() => {
      watching = null
      if (current === undefined) publish(null)
    })
  return watching
}

export function getUser(): AppUser | null | undefined {
  return current
}

/** Calls back now and on every change. Returns a stop function. Does not load Firebase by itself. */
export function onUser(cb: (u: AppUser | null | undefined) => void): () => void {
  const f = () => cb(current)
  subs.add(f)
  f()
  return () => { subs.delete(f) }
}

/** The signed-in user for React: `undefined` while loading, `null` for guests. */
export function useUser(): AppUser | null | undefined {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb) } }, () => current)
}

// ───────── actions ─────────
async function ready() {
  const fb = await firebaseAuth()
  void watchAuth()
  return fb
}

export function signUp(email: string, password: string): Promise<AppUser> {
  return withTimeout(async () => {
    if (password.length < MIN_PASSWORD) throw new SyncError('weak-password')
    const { auth, m } = await ready()
    const { user } = await m.createUserWithEmailAndPassword(auth, email.trim(), password)
    m.sendEmailVerification(user).catch(() => {})
    const u = toUser(user)
    publish(u)
    return u
  })
}

export function signIn(email: string, password: string): Promise<AppUser> {
  return withTimeout(async () => {
    const { auth, m } = await ready()
    const u = toUser((await m.signInWithEmailAndPassword(auth, email.trim(), password)).user)
    publish(u)
    return u
  })
}

/** Google / Apple work on the website only (the phone apps would need native sign-in plugins). */
export const socialAvailable = (): boolean => isConfigured() && !isNative()

function socialProvider(m: typeof import('firebase/auth'), p: SocialProvider) {
  if (p === 'google') return new m.GoogleAuthProvider()
  const apple = new m.OAuthProvider('apple.com')
  apple.addScope('email')
  apple.addScope('name')
  return apple
}

export function signInWith(p: SocialProvider): Promise<AppUser> {
  // a person may take a while in the pop-up, so this one gets more time
  return withTimeout(async () => {
    if (isNative()) throw new SyncError('operation-not-allowed')
    const { auth, m } = await ready()
    const u = toUser((await m.signInWithPopup(auth, socialProvider(m, p))).user)
    publish(u)
    return u
  }, 120_000)
}

export function signOut(): Promise<void> {
  return withTimeout(async () => {
    const { auth, m } = await ready()
    await m.signOut(auth)
    setHint(false)
    publish(null)
  })
}

/** Looks the same whether or not the email has an account (nobody can test which emails exist). */
export function sendReset(email: string): Promise<void> {
  return withTimeout(async () => {
    const { auth, m } = await ready()
    try {
      await m.sendPasswordResetEmail(auth, email.trim())
    } catch (e) {
      if ((e as { code?: string }).code === 'auth/user-not-found') return
      throw e
    }
  })
}

export function resendVerification(): Promise<void> {
  return withTimeout(async () => {
    const { auth, m } = await ready()
    if (auth.currentUser && !auth.currentUser.emailVerified) await m.sendEmailVerification(auth.currentUser)
  })
}

/**
 * Asks the server again whether the email is confirmed (after the person tapped the link in the
 * email) and refreshes the sign-in token so the database sees it too.
 */
export function refreshUser(): Promise<AppUser | null> {
  return withTimeout(async () => {
    const { auth } = await ready()
    await auth.authStateReady()
    const u = auth.currentUser
    if (!u) { publish(null); return null }
    const was = u.emailVerified
    await u.reload()
    if (!auth.currentUser) { publish(null); return null }
    if (auth.currentUser.emailVerified && !was) await auth.currentUser.getIdToken(true)
    const next = toUser(auth.currentUser)
    publish(next)
    return next
  })
}

/**
 * Deletes the account for good. Email accounts confirm with their password, Google / Apple with
 * the sign-in window. `beforeDelete` runs after that check and before the account is removed
 * (use it to erase the synced copy while we still have permission).
 */
export function deleteAccount(password?: string, beforeDelete?: () => Promise<void>): Promise<void> {
  return withTimeout(async () => {
    const { auth, m } = await ready()
    await auth.authStateReady()
    const u = auth.currentUser
    if (!u) return
    const me = toUser(u)
    if (me.provider === 'password') {
      if (!u.email || !password) throw new SyncError('missing-password')
      await m.reauthenticateWithCredential(u, m.EmailAuthProvider.credential(u.email, password))
    } else if (!isNative()) {
      await m.reauthenticateWithPopup(u, socialProvider(m, me.provider))
    }
    await beforeDelete?.()
    await m.deleteUser(u)
    setHint(false)
    publish(null)
  }, 120_000)
}

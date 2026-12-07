/**
 * Accounts (Firebase Authentication): email + password everywhere; Google and Apple on the website and
 * the iPhone app; Google on Android. In the phone apps the system does the Google / Apple sign-in
 * (native FitAuth plugin) and hands back an ID token, which signs in to Firebase here.
 *
 * Firebase is loaded only when needed: we remember a tiny "has an account" hint on the device and load
 * Firebase when it is set, or when someone presses a sign-in button.
 * Every call has a 30 s time limit and throws a `SyncError` with a friendly message.
 */
import { useSyncExternalStore } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { AuthCredential, User as FbUser } from 'firebase/auth'
import { SyncError, firebaseAuth, isConfigured, isNative, withTimeout } from './firebase'

const env = import.meta.env as Record<string, string | undefined>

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

/**
 * Fit Note needs an account (owner's decision, 2026-12-07): the app opens behind a sign-in screen.
 * A build without Firebase config cannot sign in, so it stays usable without one.
 */
export const accountRequired = (): boolean => isConfigured() && env.VITE_ACCOUNT_OPTIONAL !== '1'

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

// ───────── native sign-in (phone apps) ─────────
interface FitAuthPlugin {
  apple(): Promise<{ idToken: string; rawNonce: string; name?: string; authorizationCode?: string }>
  google(o: { clientId?: string; serverClientId?: string }): Promise<{ idToken: string }>
}
const FitAuth = registerPlugin<FitAuthPlugin>('FitAuth')
/** OAuth client IDs (public identifiers, not secrets) of the Firebase project's iOS and web Google clients. */
const GOOGLE_IOS = env.VITE_GOOGLE_IOS_CLIENT_ID?.trim() || ''
const GOOGLE_WEB = env.VITE_GOOGLE_WEB_CLIENT_ID?.trim() || ''
const nativePlatform = (): string => (isNative() ? Capacitor.getPlatform() : 'web')

/** Which of Google / Apple can be used here (website: both; iPhone: both; Android: Google). */
export function socialProviders(): SocialProvider[] {
  if (!isConfigured()) return []
  const pf = nativePlatform()
  // the Windows app opens pop-ups in the system browser, so the sign-in could never come back: email only there
  if ((globalThis as { fitDesktop?: unknown }).fitDesktop) return []
  // Apple on the website also needs an Apple "Services ID" set up in Firebase: switched on with VITE_FIREBASE_APPLE=1
  if (pf === 'web') return env.VITE_FIREBASE_APPLE === '1' ? ['apple', 'google'] : ['google']
  if (pf === 'ios') return GOOGLE_IOS ? ['apple', 'google'] : ['apple']
  if (pf === 'android') return GOOGLE_WEB ? ['google'] : []
  return []
}
export const socialAvailable = (): boolean => socialProviders().length > 0

/** Last Apple authorization code from this session: lets Firebase revoke Apple's token when the account is deleted. */
let appleCode = ''

/** Runs the system Google / Apple sign-in and returns a Firebase credential (phone apps only). */
async function nativeCredential(m: typeof import('firebase/auth'), p: SocialProvider): Promise<{ cred: AuthCredential; name?: string }> {
  if (p === 'apple') {
    if (nativePlatform() !== 'ios') throw new SyncError('operation-not-allowed')
    const r = await FitAuth.apple()
    appleCode = r.authorizationCode ?? ''
    return { cred: new m.OAuthProvider('apple.com').credential({ idToken: r.idToken, rawNonce: r.rawNonce }), name: r.name || undefined }
  }
  const r = nativePlatform() === 'ios' ? await FitAuth.google({ clientId: GOOGLE_IOS }) : await FitAuth.google({ serverClientId: GOOGLE_WEB })
  return { cred: m.GoogleAuthProvider.credential(r.idToken) }
}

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
    if (!socialProviders().includes(p)) throw new SyncError('operation-not-allowed')
    const { auth, m } = await ready()
    let fb: FbUser
    if (isNative()) {
      const { cred, name } = await nativeCredential(m, p)
      fb = (await m.signInWithCredential(auth, cred)).user
      // Apple shares the name only on the first sign-in: keep it
      if (name && !fb.displayName) await m.updateProfile(fb, { displayName: name.slice(0, 80) }).catch(() => {})
    } else fb = (await m.signInWithPopup(auth, socialProvider(m, p))).user
    const u = toUser(fb)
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
      const r = await m.reauthenticateWithPopup(u, socialProvider(m, me.provider))
      // Apple's one-time code from the window: lets Firebase tell Apple to remove Fit Note's access
      if (me.provider === 'apple') appleCode = (m.OAuthProvider.credentialFromResult(r) as { authorizationCode?: string } | null)?.authorizationCode ?? ''
    } else {
      await m.reauthenticateWithCredential(u, (await nativeCredential(m, me.provider)).cred)
    }
    await beforeDelete?.()
    // Sign in with Apple: tell Apple the app no longer has access (Apple asks apps to do this on deletion)
    if (me.provider === 'apple' && appleCode) await m.revokeAccessToken(auth, appleCode).catch(() => {})
    appleCode = ''
    await m.deleteUser(u)
    setHint(false)
    publish(null)
  }, 120_000)
}

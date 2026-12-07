/**
 * Firebase, loaded only when it is needed.
 *
 * Everything here uses dynamic `import()`, so people who never open an account never download
 * Firebase. Without the `VITE_FIREBASE_*` values (see `.env.example`) the app simply runs in
 * guest mode and `isConfigured()` is false.
 */
import type { FirebaseApp } from 'firebase/app'
import type { Auth } from 'firebase/auth'
import type { Firestore } from 'firebase/firestore'

const env = import.meta.env as Record<string, string | undefined>
const clean = (v: string | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

const config = {
  apiKey: clean(env.VITE_FIREBASE_API_KEY),
  authDomain: clean(env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: clean(env.VITE_FIREBASE_PROJECT_ID),
  appId: clean(env.VITE_FIREBASE_APP_ID),
  messagingSenderId: clean(env.VITE_FIREBASE_MESSAGING_SENDER_ID),
}
/** Optional: reCAPTCHA Enterprise site key for App Check (website only). */
const APP_CHECK_KEY = clean(env.VITE_FIREBASE_APPCHECK_KEY)

/** False when this build has no Firebase config: accounts and sync are switched off. */
export function isConfigured(): boolean {
  return !!(config.apiKey && config.authDomain && config.projectId && config.appId)
}

/** Inside the iPhone / Android app (Capacitor)? */
export function isNative(): boolean {
  try {
    return !!(globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  } catch {
    return false
  }
}

// ───────── friendly errors ─────────
const MESSAGES: Record<string, string> = {
  'not-configured': "Sync isn't set up in this version of Fit Note. Your data stays on this device.",
  'invalid-credential': 'Email or password is incorrect.',
  'wrong-password': 'Email or password is incorrect.',
  // same message as a wrong password, so nobody can find out which emails have an account
  'user-not-found': 'Email or password is incorrect.',
  'user-disabled': 'This account has been turned off.',
  'email-already-in-use': 'An account with this email already exists. Try signing in.',
  'weak-password': 'Use at least 10 characters. A short sentence works well.',
  'password-does-not-meet-requirements': 'Use at least 10 characters. A short sentence works well.',
  'invalid-email': 'That email address looks wrong.',
  'missing-email': 'Enter your email address.',
  'missing-password': 'Enter your password.',
  'too-many-requests': 'Too many attempts. Please wait a moment and try again.',
  'network-request-failed': 'No internet connection.',
  timeout: 'The server is taking too long. Check your internet and try again.',
  'popup-closed-by-user': 'Sign-in was cancelled.',
  'cancelled-popup-request': 'Sign-in was cancelled.',
  'user-cancelled': 'Sign-in was cancelled.',
  'popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups and try again.',
  'account-exists-with-different-credential': 'This email already uses another sign-in method. Use that one.',
  'requires-recent-login': 'For your security, sign out, sign in again and retry.',
  'operation-not-allowed': "This sign-in method isn't available here.",
  'user-mismatch': 'That is a different account. Sign in with the one you are using now.',
  'user-token-expired': 'Please sign in again.',
  'permission-denied': "Sync isn't allowed for this account yet. Confirm your email, then try again.",
  unavailable: "Can't reach the server. Sync will try again when you're back online.",
  'resource-exhausted': 'Sync is resting for today (free limit reached). It will try again later.',
  'failed-precondition': 'Sync is busy. It will try again in a moment.',
  aborted: 'Sync is busy. It will try again in a moment.',
  unauthenticated: 'Please sign in again.',
  'unsaved-changes': "Your latest changes aren't saved to your account yet. Connect to the internet and try again.",
  'no-account': 'Add a Google account to this phone first, then try again.',
}

/** An error with a short code and a message that is safe and friendly to show. */
export class SyncError extends Error {
  code: string
  constructor(code: string) {
    const short = code.replace(/^(auth|firestore|appCheck)\//, '')
    super(MESSAGES[short] ?? 'Something went wrong. Please try again.')
    this.code = short
  }
}

/** Any thrown value → `SyncError` (never leaks raw SDK text to the screen). */
export function toSyncError(e: unknown): SyncError {
  if (e instanceof SyncError) return e
  const code = (e as { code?: unknown } | null)?.code
  return new SyncError(typeof code === 'string' ? code : 'unknown')
}

/**
 * Runs a Firebase call with a time limit (30 s by default). Web views sometimes never answer;
 * this turns "waiting forever" into a clear message.
 */
export async function withTimeout<T>(fn: () => Promise<T>, ms = 30_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SyncError('timeout')), ms) }),
    ])
  } catch (e) {
    // data problems (wrong key, damaged copy) already carry their own friendly message
    throw e instanceof Error && e.name === 'SyncDataError' ? e : toSyncError(e)
  } finally {
    clearTimeout(timer)
  }
}

// ───────── lazy singletons ─────────
let appP: Promise<FirebaseApp> | null = null
let authP: Promise<{ auth: Auth; m: typeof import('firebase/auth') }> | null = null
let storeP: Promise<{ store: Firestore; m: typeof import('firebase/firestore') }> | null = null

export function firebaseApp(): Promise<FirebaseApp> {
  if (!isConfigured()) return Promise.reject(new SyncError('not-configured'))
  appP ??= (async () => {
    const { initializeApp } = await import('firebase/app')
    const app = initializeApp(config)
    // App Check: proves requests come from the real website (blocks scripts and fake clients).
    // The phone apps need a native attestation provider instead, so this is website-only.
    if (APP_CHECK_KEY && !isNative()) {
      try {
        const ac = await import('firebase/app-check')
        ac.initializeAppCheck(app, { provider: new ac.ReCaptchaEnterpriseProvider(APP_CHECK_KEY), isTokenAutoRefreshEnabled: true })
      } catch { /* App Check is optional: never block sign-in because of it */ }
    }
    return app
  })()
  appP.catch(() => { appP = null })
  return appP
}

export function firebaseAuth(): Promise<{ auth: Auth; m: typeof import('firebase/auth') }> {
  if (!isConfigured()) return Promise.reject(new SyncError('not-configured'))
  authP ??= (async () => {
    const [app, m] = await Promise.all([firebaseApp(), import('firebase/auth')])
    let auth: Auth
    if (isNative()) {
      // The default getAuth() loads a hidden sign-in frame from the auth domain, which never
      // finishes inside the iOS / Android web view: every sign-in would wait forever.
      // This setup keeps the session in IndexedDB and skips that frame.
      try {
        auth = m.initializeAuth(app, { persistence: [m.indexedDBLocalPersistence, m.browserLocalPersistence] })
      } catch {
        auth = m.getAuth(app) // already initialised (hot reload)
      }
    } else auth = m.getAuth(app)
    auth.useDeviceLanguage()
    return { auth, m }
  })()
  authP.catch(() => { authP = null })
  return authP
}

export function firebaseStore(): Promise<{ store: Firestore; m: typeof import('firebase/firestore') }> {
  if (!isConfigured()) return Promise.reject(new SyncError('not-configured'))
  storeP ??= (async () => {
    const [app, m] = await Promise.all([firebaseApp(), import('firebase/firestore')])
    return { store: m.getFirestore(app), m }
  })()
  storeP.catch(() => { storeP = null })
  return storeP
}

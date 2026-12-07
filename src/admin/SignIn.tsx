import { useState, type FormEvent } from 'react'
import { signIn, signInWith, socialAvailable } from '../sync/auth'
import { isConfigured } from '../sync/firebase'

const say = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.')

export function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(say(e))
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!busy) void run(() => signIn(email, password))
  }

  if (!isConfigured()) {
    return (
      <div className="ad-gate">
        <div className="ad-card ad-gate-card">
          <h1>Fit Note Admin</h1>
          <p className="ad-muted">This build has no Firebase settings, so there are no accounts to look at.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="ad-gate">
      <div className="ad-card ad-gate-card">
        <div className="ad-brand"><span className="ad-brand-dot" aria-hidden="true" />Fit Note Admin</div>
        <h1>Sign in</h1>
        <p className="ad-muted">Only the owner's account can open this page.</p>
        {socialAvailable() && (
          <button type="button" className="ad-btn primary block" disabled={busy} onClick={() => void run(() => signInWith('google'))}>
            Continue with Google
          </button>
        )}
        <div className="ad-or"><span>or</span></div>
        <form onSubmit={submit} className="ad-form">
          <label className="ad-label" htmlFor="ad-email">Email</label>
          <input id="ad-email" className="ad-input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <label className="ad-label" htmlFor="ad-pass">Password</label>
          <input id="ad-pass" className="ad-input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="submit" className="ad-btn block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in with email'}</button>
        </form>
        {error && <div className="ad-error" role="alert">{error}</div>}
      </div>
    </div>
  )
}

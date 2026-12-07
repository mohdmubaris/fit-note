import { useEffect, useId, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { nav } from '../state/nav'
import { Screen } from '../ui/Screen'
import { Btn, Card, Label, List, Row, Segmented } from '../ui/basics'
import { Confirm, Sheet } from '../ui/Sheet'
import { toast } from '../ui/feedback'
import {
  MIN_PASSWORD, deleteAccount, refreshUser, resendVerification, sendReset, signIn, signInWith, signOut, signUp, socialProviders, useUser, accountRequired,
  type AppUser, type SocialProvider,
} from '../sync/auth'
import { clearDeviceData, deleteCloudData, resolveDeviceData, signOutAndClear, startSync, syncNow, useSyncStatus, type SyncStatus } from '../sync/engine'
import { isConfigured } from '../sync/firebase'

const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.')
const note: CSSProperties = { margin: '12px 18px 0' }
const linkBtn: CSSProperties = { minHeight: 44, padding: '0 12px', background: 'none', border: 0, color: 'var(--accent)', font: '600 15px var(--font)', cursor: 'pointer' }

/** Account & sync. Open it with `nav.push(() => <Account />)`. */
export function Account() {
  const user = useUser()
  useEffect(() => { void startSync() }, [])

  if (!isConfigured()) return <Screen title="Account & sync" pushed><NotSetUp /></Screen>
  return (
    <Screen title="Account & sync" pushed>
      {user === undefined ? <Card><p className="sub" role="status">Checking your account…</p></Card> : user ? <SignedIn user={user} /> : <Guest />}
    </Screen>
  )
}

function Hero({ emoji, title, children }: { emoji: string; title: string; children: ReactNode }) {
  return (
    <Card>
      <div style={{ fontSize: 34, lineHeight: 1 }} aria-hidden="true">{emoji}</div>
      <h2 style={{ font: '700 20px var(--font)', margin: '10px 0 6px' }}>{title}</h2>
      <p className="sub">{children}</p>
    </Card>
  )
}

function NotSetUp() {
  return (
    <>
      <Hero emoji="📱" title="Everything stays on this device">
        Sync isn't set up in this version of Fit Note, so there is nothing to sign in to. The app works fully without it.
      </Hero>
      <p className="sub" style={note}>Moving to a new phone? Use More → Backup &amp; export to save a file and restore it there.</p>
    </>
  )
}

// ───────── guest: sign in / create account ─────────
function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} style={{ display: 'block', font: '600 13px var(--font)', color: 'var(--text-2)', margin: '0 4px 6px' }}>{label}</label>
      {children(id)}
      {hint && <p className="sub" style={{ margin: '6px 4px 0', fontSize: 13 }}>{hint}</p>}
    </div>
  )
}

/** Email + password, plus Google / Apple where they are available. Used by the Account screen and the sign-in gate. */
export function SignInForm({ startMode = 'in' }: { startMode?: 'in' | 'up' }) {
  const providers = socialProviders()
  const [mode, setMode] = useState<'in' | 'up'>(startMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const act = async (fn: () => Promise<AppUser | void>, done?: (u: AppUser | void) => void) => {
    if (busy) return
    setBusy(true); setError(''); setInfo('')
    try {
      const u = await fn()
      done?.(u)
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  const signedIn = (u: AppUser | void) => {
    void startSync()
    if (u && !u.canSync) toast('📧', 'Check your email to confirm')
    else toast('☁️', 'Signed in — sync is on')
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim()) { setError('Enter your email address.'); return }
    if (mode === 'up' && password.length < MIN_PASSWORD) { setError(`Use at least ${MIN_PASSWORD} characters. A short sentence works well.`); return }
    if (!password) { setError('Enter your password.'); return }
    void act(() => (mode === 'in' ? signIn(email, password) : signUp(email, password)), signedIn)
  }
  const reset = () => {
    if (!email.trim()) { setError('Enter your email above, then tap “Forgot password?” again.'); return }
    void act(() => sendReset(email), () => setInfo('If that email has an account, a reset link is on its way. 📬'))
  }
  const social = (p: SocialProvider) => void act(() => signInWith(p), signedIn)

  return (
      <Card>
        <form className="stack" onSubmit={submit} noValidate>
          <Segmented
            label="Sign in or create an account" value={mode} onChange={(v) => { setMode(v); setError(''); setInfo('') }}
            options={[{ id: 'in', label: 'Sign in' }, { id: 'up', label: 'Create account' }]}
          />
          <Field label="Email">
            {(id) => (
              <input
                id={id} className="field" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
                value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} placeholder="you@example.com"
              />
            )}
          </Field>
          <Field label="Password" hint={mode === 'up' ? `At least ${MIN_PASSWORD} characters.` : undefined}>
            {(id) => (
              <div style={{ position: 'relative' }}>
                <input
                  id={id} className="field" style={{ paddingRight: 76 }} type={show ? 'text' : 'password'}
                  autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                  value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200}
                />
                <button
                  type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}
                  style={{ ...linkBtn, position: 'absolute', right: 2, top: 2, minWidth: 44 }}
                >
                  {show ? 'Hide' : 'Show'}
                </button>
              </div>
            )}
          </Field>

          {error && <p role="alert" style={{ color: 'var(--red)', font: '500 14px var(--font)', margin: '0 4px' }}>⚠️ {error}</p>}
          {info && <p role="status" className="sub" style={{ margin: '0 4px' }}>{info}</p>}

          <Btn variant="primary" block type="submit" disabled={busy}>
            {busy ? 'One moment…' : mode === 'in' ? 'Sign in' : 'Create account'}
          </Btn>
          {mode === 'in' && <button type="button" style={{ ...linkBtn, alignSelf: 'center' }} onClick={reset} disabled={busy}>Forgot password?</button>}

          {providers.length > 0 && (
            <>
              <p className="sub" style={{ textAlign: 'center' }}>or</p>
              {/* Apple's own button style: black on light, white on dark, listed first */}
              {providers.includes('apple') && (
                <button type="button" className="sso-btn apple" disabled={busy} onClick={() => social('apple')}>
                  <svg viewBox="0 0 814 1000" aria-hidden="true"><path fill="currentColor" d="M788 340c-6 4-108 62-108 190 0 148 130 200 134 202-1 3-21 72-69 142-43 62-88 124-156 124s-86-40-164-40c-77 0-104 41-167 41s-106-57-156-128C44 788 0 666 0 551c0-186 121-284 240-284 63 0 116 42 155 42 38 0 97-44 169-44 27 0 125 2 189 75zM554 166c30-35 51-84 51-133 0-7-1-14-2-19-48 2-106 32-140 73-27 31-53 80-53 129 0 7 1 15 2 17 3 1 8 1 13 1 43 0 98-29 129-68z" /></svg>
                  Continue with Apple
                </button>
              )}
              {providers.includes('google') && (
                <button type="button" className="sso-btn google" disabled={busy} onClick={() => social('google')}>
                  <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>
                  Continue with Google
                </button>
              )}
            </>
          )}
        </form>
      </Card>
  )
}

/** Account screen for someone who is not signed in (only reachable when an account is optional). */
function Guest() {
  return (
    <>
      <Hero emoji="👍" title="No account needed">
        You're using Fit Note without an account. Everything stays on this device and nothing is uploaded.
      </Hero>

      <Label>Sync between your devices (optional)</Label>
      <SignInForm />

      <div style={{ marginTop: 16 }}>
        <Btn block onClick={() => nav.pop()}>Continue without account</Btn>
      </div>
      <p className="sub" style={note}>
        With an account, your workouts, plans, body and water logs and goals are kept in step on all your devices. Photos, your PIN and the look of the app always stay on each device.
      </p>
      <p className="sub" style={{ margin: '10px 18px 0' }}>
        🔎 Good to know: synced data is stored on Fit Note's servers, and the Fit Note team can see it (your email, stats and synced logs) to run and support the service. Stay signed out if you want everything to remain only on this device.
      </p>
    </>
  )
}

// ───────── signed in ─────────
function ago(at: number | null): string {
  if (!at) return 'Not yet'
  const min = Math.floor((Date.now() - at) / 60_000)
  if (min < 1) return 'Just now'
  if (min < 60) return `${min} min ago`
  const d = new Date(at)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? `Today ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`
}

function syncLine(s: SyncStatus): { emoji: string; title: string; sub: string } {
  if (s.blocked === 'verify') return { emoji: '⏸️', title: 'Sync is waiting', sub: 'Confirm your email to turn it on' }
  if (s.blocked === 'other-account') return { emoji: '⏸️', title: 'Sync is paused', sub: 'Choose what to do with the data on this device' }
  if (s.state === 'syncing') return { emoji: '🔄', title: 'Syncing…', sub: `Last synced: ${ago(s.lastSyncedAt)}` }
  if (s.state === 'error') return { emoji: '⚠️', title: "Couldn't sync", sub: s.error ?? 'It will try again soon' }
  if (s.state === 'off') return { emoji: '⏸️', title: 'Sync is off', sub: 'Starting…' }
  if (!s.online) return { emoji: '📴', title: 'Offline', sub: "Changes are saved here and sync when you're back online" }
  return { emoji: '✅', title: 'Everything is synced', sub: `Last synced: ${ago(s.lastSyncedAt)}` }
}

const PROVIDER: Record<AppUser['provider'], string> = { password: 'Email and password', google: 'Google', apple: 'Apple' }

function SignedIn({ user }: { user: AppUser }) {
  const status = useSyncStatus()
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState(false)
  const [forceOut, setForceOut] = useState(false)
  const [replace, setReplace] = useState(false)
  const [del, setDel] = useState(false)
  const [, tick] = useState(0)
  // keeps "5 min ago" fresh
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t) }, [])

  const run = async (fn: () => Promise<unknown>, ok?: () => void) => {
    if (busy) return
    setBusy(true)
    try { await fn(); ok?.() } catch (e) { toast('⚠️', errorText(e)) } finally { setBusy(false) }
  }
  const line = syncLine(status)

  return (
    <>
      <Label>Account</Label>
      <List>
        <Row emoji="👤" title={user.email ?? user.name ?? 'Signed in'} sub={PROVIDER[user.provider]} />
        <Row emoji={user.verified ? '✅' : '📧'} title={user.verified ? 'Email confirmed' : 'Confirm your email'} sub={user.verified ? undefined : 'Tap the link we sent you'} />
      </List>

      {!user.verified && (
        <>
          <p className="sub" style={note}>Sync turns on as soon as your email is confirmed. Can't find the email? Look in spam, or send it again.</p>
          <div className="stack" style={{ gap: 10, marginTop: 12 }}>
            <Btn variant="primary" block disabled={busy} onClick={() => void run(async () => {
              const u = await refreshUser()
              toast(u?.verified ? '✅' : '📧', u?.verified ? 'Email confirmed — sync is on' : 'Not confirmed yet')
            })}>
              I've confirmed it
            </Btn>
            <Btn block disabled={busy} onClick={() => void run(resendVerification, () => toast('📬', 'Email sent again'))}>Resend email</Btn>
          </div>
        </>
      )}

      <Label>Sync</Label>
      <List>
        <Row emoji={line.emoji} title={line.title} sub={<span role="status" style={{ whiteSpace: 'normal' }}>{line.sub}</span>} />
      </List>

      {status.blocked === 'other-account' ? (
        <>
          <p className="sub" style={note}>This device already has data from a different account. What should happen to it?</p>
          <div className="stack" style={{ gap: 10, marginTop: 12 }}>
            <Btn variant="primary" block disabled={busy} onClick={() => void run(() => resolveDeviceData('merge'), () => toast('☁️', 'Added to this account'))}>Add it to this account</Btn>
            <Btn variant="danger" block disabled={busy} onClick={() => setReplace(true)}>Remove it from this device</Btn>
          </div>
        </>
      ) : user.canSync && (
        <div style={{ marginTop: 12 }}>
          <Btn block disabled={busy || status.state === 'syncing'} onClick={() => void run(async () => {
            const n = await syncNow()
            toast(n > 0 ? '☁️' : '✅', n > 0 ? 'Updated from your other devices' : 'Up to date')
          })}>
            {status.state === 'syncing' ? 'Syncing…' : 'Sync now'}
          </Btn>
        </div>
      )}
      <p className="sub" style={note}>Photos, your PIN and the look of the app stay on each device.</p>

      <Label>Manage</Label>
      <div className="stack" style={{ gap: 10 }}>
        <Btn block disabled={busy} onClick={() => setOut(true)}>Sign out</Btn>
        <Btn variant="danger" block disabled={busy} onClick={() => setDel(true)}>Delete account</Btn>
      </div>

      <Confirm
        open={out} onClose={() => setOut(false)} title="Sign out?"
        text={!accountRequired() ? 'Your data stays on this device. It just stops syncing until you sign in again.'
          : user.canSync ? 'Your data is saved to your account and removed from this device. It comes back when you sign in again.'
          : "Your email isn't confirmed yet, so your data hasn't been saved to your account. Signing out removes it from this device."}
        action="Sign out"
        onConfirm={() => void (async () => {
          if (!accountRequired()) return run(signOut, () => toast('👋', 'Signed out'))
          if (busy) return
          setBusy(true)
          try { await signOutAndClear(); toast('👋', 'Signed out') } catch (e) {
            if ((e as { code?: string }).code === 'unsaved-changes') setForceOut(true)
            else toast('⚠️', errorText(e))
          } finally { setBusy(false) }
        })()}
      />
      <Confirm
        open={forceOut} onClose={() => setForceOut(false)} title="Changes not saved yet"
        text="Your latest changes couldn't be saved to your account (no connection?). If you sign out now, they are lost. Try again when you're online, or sign out anyway."
        action="Sign out anyway"
        onConfirm={() => void run(() => signOutAndClear(true), () => toast('👋', 'Signed out'))}
      />
      <Confirm
        open={replace} onClose={() => setReplace(false)} title="Remove this device's data?"
        text="Workouts, plans, logs and goals on this device are removed and replaced with this account's data. Photos stay. This can't be undone."
        action="Remove and use this account"
        onConfirm={() => void run(() => resolveDeviceData('replace'), () => toast('☁️', 'Now showing this account'))}
      />
      <DeleteSheet open={del} onClose={() => setDel(false)} user={user} />
    </>
  )
}

function DeleteSheet({ open, onClose, user }: { open: boolean; onClose: () => void; user: AppUser }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const needsPassword = user.provider === 'password'
  const close = () => { if (busy) return; setPassword(''); setError(''); onClose() }

  const go = async () => {
    if (needsPassword && !password) { setError('Enter your password to confirm.'); return }
    setBusy(true); setError('')
    try {
      await deleteAccount(needsPassword ? password : undefined, async () => {
        // Remove everything this account put online: shared plans, the profile, then the synced copy.
        const community = await import('../sync/community')
        for (const t of await community.listMyTemplates().catch(() => [])) await community.unpublishTemplate(t.id).catch(() => {})
        await import('../sync/profile').then((m) => m.deleteProfile()).catch(() => {})
        await deleteCloudData()
      })
      // the account is gone: nothing of it stays on a device that needs an account to open
      if (accountRequired()) await clearDeviceData().catch(() => {})
      toast('🗑️', 'Account deleted')
      setPassword('')
      onClose()
    } catch (e) {
      setError(errorText(e))
      void startSync()
    } finally { setBusy(false) }
  }

  return (
    <Sheet open={open} onClose={close} title="Delete account?">
      <p className="sub" style={{ textAlign: 'center', padding: '4px 12px 18px', fontSize: 15 }}>
        {accountRequired() ? 'Your account, its synced copy and its data on this device are deleted for good.' : 'Your account and its synced copy are deleted for good. The data on this device stays until you remove it yourself.'}
      </p>
      <form className="stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); void go() }} noValidate>
        {needsPassword && (
          <Field label="Your password">
            {(id) => <input id={id} className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} />}
          </Field>
        )}
        {error && <p role="alert" style={{ color: 'var(--red)', font: '500 14px var(--font)', margin: '0 4px' }}>⚠️ {error}</p>}
        <Btn variant="danger" block type="submit" disabled={busy}>{busy ? 'Deleting…' : 'Delete my account'}</Btn>
        <Btn block onClick={close} disabled={busy}>Cancel</Btn>
      </form>
    </Sheet>
  )
}

import { useEffect, useId, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { nav } from '../state/nav'
import { Screen } from '../ui/Screen'
import { Btn, Card, Label, List, Row, Segmented } from '../ui/basics'
import { Confirm, Sheet } from '../ui/Sheet'
import { toast } from '../ui/feedback'
import {
  MIN_PASSWORD, deleteAccount, refreshUser, resendVerification, sendReset, signIn, signInWith, signOut, signUp, socialAvailable, useUser,
  type AppUser, type SocialProvider,
} from '../sync/auth'
import { deleteCloudData, resolveDeviceData, startSync, syncNow, useSyncStatus, type SyncStatus } from '../sync/engine'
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

function Guest() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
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
    <>
      <Hero emoji="👍" title="No account needed">
        You're using Fit Note without an account. Everything stays on this device and nothing is uploaded.
      </Hero>

      <Label>Sync between your devices (optional)</Label>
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

          {socialAvailable() && (
            <>
              <p className="sub" style={{ textAlign: 'center' }}>or</p>
              <Btn block disabled={busy} onClick={() => social('google')}>Continue with Google</Btn>
              {/* Apple sign-in needs an Apple developer account; switch it on with VITE_FIREBASE_APPLE=1. */}
              {import.meta.env.VITE_FIREBASE_APPLE === '1' && <Btn block disabled={busy} onClick={() => social('apple')}>Continue with Apple</Btn>}
            </>
          )}
        </form>
      </Card>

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
        text="Your data stays on this device. It just stops syncing until you sign in again." action="Sign out"
        onConfirm={() => void run(signOut, () => toast('👋', 'Signed out'))}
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
        Your account and its synced copy are deleted for good. The data on this device stays until you remove it yourself.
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

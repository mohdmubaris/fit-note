/**
 * The owner's admin panel (served at /admin.html). Read-only except for featuring / deleting
 * shared templates. Who the admin is lives in `firestore.rules` only: this page just tries to
 * read, and shows "not an admin" when Firestore says no.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CommunityTemplate } from '../sync/community'
import { signOut, useUser, watchAuth } from '../sync/auth'
import { isConfigured } from '../sync/firebase'
import { adminMessage, isDenied, loadProfiles, loadTemplates } from './data'
import { fmtInt, type AdminUser } from './logic'
import { Leaderboards } from './Leaderboards'
import { Overview } from './Overview'
import { SignIn } from './SignIn'
import { Templates } from './Templates'
import { UserDetail } from './UserDetail'
import { Users } from './Users'
import { EmptyState, ErrorBox, Spinner } from './ui'

type Tab = 'overview' | 'users' | 'leaderboards' | 'templates'
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'leaderboards', label: 'Leaderboards' },
  { id: 'templates', label: 'Templates' },
]

type Load =
  | { state: 'loading' }
  | { state: 'denied' }
  | { state: 'error'; message: string }
  | { state: 'ready'; users: AdminUser[]; templates: CommunityTemplate[]; at: number }

export function AdminApp() {
  const user = useUser()
  const [authReady, setAuthReady] = useState(!isConfigured())
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [tab, setTab] = useState<Tab>('overview')
  const [selected, setSelected] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const request = useRef(0)
  const uid = user?.uid ?? null

  // find out who is signed in (this page always loads Firebase, unlike the app)
  useEffect(() => {
    let on = true
    void watchAuth().finally(() => { if (on) setAuthReady(true) })
    return () => { on = false }
  }, [])

  const refresh = useCallback(async (quiet: boolean) => {
    const mine = ++request.current
    if (quiet) setRefreshing(true)
    else setLoad({ state: 'loading' })
    try {
      // the first admin read: anyone but the admin is refused here
      const users = await loadProfiles()
      const templates = await loadTemplates()
      if (mine === request.current) setLoad({ state: 'ready', users, templates, at: Date.now() })
    } catch (e) {
      if (mine !== request.current) return
      setLoad(isDenied(e) ? { state: 'denied' } : { state: 'error', message: adminMessage(e) })
    } finally {
      if (mine === request.current) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    setSelected(null)
    setTab('overview')
    if (uid) void refresh(false)
    else {
      request.current++ // drop anything still loading for the account that just signed out
      setLoad({ state: 'loading' })
    }
  }, [uid, refresh])

  const leave = () => { void signOut().catch(() => {}) }

  if (!authReady || user === undefined) return <div className="admin"><Spinner label="Checking who is signed in…" /></div>
  if (!user) return <div className="admin"><SignIn /></div>

  if (load.state === 'denied') {
    return (
      <div className="admin">
        <div className="ad-gate">
          <div className="ad-card ad-gate-card">
            <EmptyState emoji="🔒" title="This account is not an admin" text={`You are signed in as ${user.email ?? 'an account without an email'}.`}>
              {!user.verified && <p className="ad-muted ad-small">This email address is not confirmed yet. Open the link in the confirmation email, then sign in again.</p>}
              <button type="button" className="ad-btn primary" onClick={leave}>Sign out</button>
            </EmptyState>
          </div>
        </div>
      </div>
    )
  }

  const open = (id: string) => { setSelected(id); setTab('users') }
  const go = (t: Tab) => { setTab(t); setSelected(null) }
  const ready = load.state === 'ready' ? load : null
  const person = ready && selected ? ready.users.find((u) => u.uid === selected) : undefined

  return (
    <div className="admin">
      <div className="ad-shell">
        <aside className="ad-side">
          <div className="ad-brand"><span className="ad-brand-dot" aria-hidden="true" />Fit Note Admin</div>
          <nav className="ad-nav" aria-label="Sections">
            {TABS.map((t) => (
              <button key={t.id} type="button" className={`ad-nav-item${tab === t.id ? ' on' : ''}`} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
                {t.label}
                {ready && t.id === 'users' && <span className="ad-count num">{fmtInt(ready.users.length)}</span>}
                {ready && t.id === 'templates' && <span className="ad-count num">{fmtInt(ready.templates.length)}</span>}
              </button>
            ))}
          </nav>
          <div className="ad-me">
            <div className="ad-me-mail" title={user.email ?? undefined}>{user.email ?? user.name ?? 'Signed in'}</div>
            <button type="button" className="ad-btn" onClick={leave}>Sign out</button>
          </div>
        </aside>

        <main className="ad-main">
          <header className="ad-top">
            <h1>{person ? 'User' : TABS.find((t) => t.id === tab)!.label}</h1>
            <div className="ad-top-end">
              {ready && <span className="ad-muted ad-small">Loaded {new Date(ready.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>}
              <button type="button" className="ad-btn" disabled={load.state === 'loading' || refreshing} onClick={() => void refresh(load.state === 'ready')}>
                {refreshing ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          </header>

          {load.state === 'loading' && <Spinner label="Loading users and templates…" />}
          {load.state === 'error' && <ErrorBox message={load.message} onRetry={() => void refresh(false)} />}
          {ready && (
            selected ? (
              person
                ? <UserDetail key={person.uid} user={person} onBack={() => setSelected(null)} />
                : <EmptyState emoji="🤷" title="This user is gone" text="The profile is no longer in the list."><button type="button" className="ad-btn" onClick={() => setSelected(null)}>← Users</button></EmptyState>
            ) : tab === 'overview' ? <Overview users={ready.users} templates={ready.templates.length} />
              : tab === 'users' ? <Users users={ready.users} onOpen={open} />
              : tab === 'leaderboards' ? <Leaderboards users={ready.users} onOpen={open} />
              : <Templates templates={ready.templates} users={ready.users} onOpenUser={open} onChange={(templates) => setLoad({ ...ready, templates })} />
          )}
        </main>
      </div>
    </div>
  )
}

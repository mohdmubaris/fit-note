import type { ReactNode } from 'react'
import { displayName, type AdminUser } from './logic'

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="ad-state" role="status" aria-live="polite">
      <span className="ad-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export function EmptyState({ emoji, title, text, children }: { emoji: string; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="ad-state">
      <div className="ad-state-emoji" aria-hidden="true">{emoji}</div>
      <div className="ad-state-title">{title}</div>
      {text && <div className="ad-muted">{text}</div>}
      {children}
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="ad-error" role="alert">
      <span>{message}</span>
      {onRetry && <button type="button" className="ad-btn" onClick={onRetry}>Try again</button>}
    </div>
  )
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="ad-card ad-stat">
      <div className="ad-stat-label">{label}</div>
      <div className="ad-stat-value num">{value}</div>
      {hint && <div className="ad-muted ad-small">{hint}</div>}
    </div>
  )
}

export function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="ad-card ad-panel">
      <header className="ad-panel-head">
        <h2>{title}</h2>
        {note && <span className="ad-muted ad-small">{note}</span>}
      </header>
      {children}
    </section>
  )
}

/** Name over e-mail, the way a person is shown in every table. */
export function Person({ user }: { user: AdminUser }) {
  const name = displayName(user)
  return (
    <span className="ad-person">
      <span className="ad-avatar" aria-hidden="true">{(Array.from(name)[0] ?? '?').toUpperCase()}</span>
      <span className="ad-person-text">
        <span className="ad-person-name">{name}</span>
        {user.email && user.email !== name && <span className="ad-muted ad-small">{user.email}</span>}
      </span>
    </span>
  )
}

const PLATFORM_LABEL: Record<AdminUser['platform'], string> = { ios: 'iPhone', android: 'Android', web: 'Web', desktop: 'Windows' }
export function PlatformTag({ platform }: { platform: AdminUser['platform'] }) {
  return <span className={`ad-tag p-${platform}`}>{PLATFORM_LABEL[platform]}</span>
}

import { Fragment, useState } from 'react'
import type { CommunityTemplate } from '../sync/community'
import { adminMessage, deleteTemplate, setFeatured } from './data'
import { fmtDate, fmtInt, type AdminUser } from './logic'
import { EmptyState, ErrorBox } from './ui'

const exerciseCount = (t: CommunityTemplate) => t.days.reduce((n, d) => n + d.items.length, 0)

export function Templates({ templates, users, onChange, onOpenUser }: {
  templates: CommunityTemplate[]
  users: AdminUser[]
  /** the list after a change (featured flag flipped or a template removed) */
  onChange: (next: CommunityTemplate[]) => void
  onOpenUser: (uid: string) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState('')
  const known = new Set(users.map((u) => u.uid))

  const act = async (id: string, fn: () => Promise<void>, next: () => CommunityTemplate[]) => {
    setBusy(id)
    setError('')
    try {
      await fn()
      onChange(next())
    } catch (e) {
      setError(adminMessage(e))
    } finally {
      setBusy(null)
      setConfirm(null)
    }
  }
  const feature = (t: CommunityTemplate) =>
    act(t.id, () => setFeatured(t.id, !t.featured), () => templates.map((x) => (x.id === t.id ? { ...x, featured: !t.featured } : x)))
  const remove = (t: CommunityTemplate) => act(t.id, () => deleteTemplate(t.id), () => templates.filter((x) => x.id !== t.id))

  if (templates.length === 0) {
    return <EmptyState emoji="📋" title="No shared templates yet" text="Plans that people share from the app are listed here." />
  }

  return (
    <div className="ad-stack">
      {error && <ErrorBox message={error} />}
      <div className="ad-card ad-table-wrap">
        <table className="ad-table">
          <thead>
            <tr>
              <th>Template</th><th>Owner</th><th className="r">Days</th><th className="r">Exercises</th><th className="r">Uses</th><th>Shared</th><th className="r">Actions</th>
            </tr>
          </thead>
          <tbody>
            {templates.map((t) => (
              <Fragment key={t.id}>
                <tr>
                  <td>
                    <button type="button" className="ad-link" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
                      <span aria-hidden="true">{t.emoji}</span> {t.name}
                    </button>
                    {t.featured && <span className="ad-tag on">featured</span>}
                  </td>
                  <td>
                    {known.has(t.ownerUid)
                      ? <button type="button" className="ad-link" onClick={() => onOpenUser(t.ownerUid)}>{t.ownerName}</button>
                      : t.ownerName}
                  </td>
                  <td className="r num">{t.days.length}</td>
                  <td className="r num">{exerciseCount(t)}</td>
                  <td className="r num">{fmtInt(t.uses)}</td>
                  <td>{fmtDate(t.createdAt)}</td>
                  <td className="r">
                    <span className="ad-actions">
                      {confirm === t.id ? (
                        <>
                          <span className="ad-small">Delete for everyone?</span>
                          <button type="button" className="ad-btn danger" disabled={busy === t.id} onClick={() => void remove(t)}>{busy === t.id ? 'Deleting…' : 'Yes, delete'}</button>
                          <button type="button" className="ad-btn" disabled={busy === t.id} onClick={() => setConfirm(null)}>Cancel</button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="ad-btn" disabled={busy === t.id} onClick={() => void feature(t)}>{t.featured ? 'Unfeature' : 'Feature'}</button>
                          <button type="button" className="ad-btn danger" disabled={busy === t.id} onClick={() => setConfirm(t.id)}>Delete</button>
                        </>
                      )}
                    </span>
                  </td>
                </tr>
                {open === t.id && (
                  <tr className="ad-sub">
                    <td colSpan={7}>
                      <div className="ad-days">
                        {t.days.map((d, i) => (
                          <div className="ad-day" key={i}>
                            <div className="ad-day-name">{d.name}</div>
                            <ul className="ad-plain">
                              {d.items.map((it, j) => <li key={j}>{it.exerciseName || `Exercise #${it.exerciseId}`} <span className="ad-muted num">{it.sets} × {it.reps}</span></li>)}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

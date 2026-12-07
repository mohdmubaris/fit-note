import { useMemo, useState } from 'react'
import { defaultDir, filterUsers, fmtAgo, fmtDate, fmtInt, fmtKg, sortUsers, type AdminUser, type SortDir, type UserSortKey } from './logic'
import { EmptyState, Person, PlatformTag } from './ui'

const COLUMNS: { key: UserSortKey; label: string; numeric?: boolean }[] = [
  { key: 'name', label: 'User' },
  { key: 'platform', label: 'Platform' },
  { key: 'createdAt', label: 'Joined' },
  { key: 'lastSeen', label: 'Last seen' },
  { key: 'workouts', label: 'Workouts', numeric: true },
  { key: 'prs', label: 'PRs', numeric: true },
  { key: 'streak', label: 'Best streak', numeric: true },
  { key: 'volume', label: 'Volume', numeric: true },
  { key: 'customPlans', label: 'Custom plans', numeric: true },
]

export function Users({ users, onOpen }: { users: AdminUser[]; onOpen: (uid: string) => void }) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: UserSortKey; dir: SortDir }>({ key: 'lastSeen', dir: 'desc' })
  const rows = useMemo(() => sortUsers(filterUsers(users, query), sort.key, sort.dir), [users, query, sort])

  const sortBy = (key: UserSortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: defaultDir(key) }))

  if (users.length === 0) {
    return <EmptyState emoji="👥" title="No users yet" text="A person appears here after they create an account and their app syncs for the first time." />
  }

  return (
    <div className="ad-stack">
      <div className="ad-toolbar">
        <input
          className="ad-input ad-search" type="search" placeholder="Search name, email, platform…" aria-label="Search users"
          value={query} onChange={(e) => setQuery(e.target.value)}
        />
        <span className="ad-muted ad-small num">{fmtInt(rows.length)} of {fmtInt(users.length)}</span>
      </div>
      <div className="ad-card ad-table-wrap">
        <table className="ad-table">
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} className={c.numeric ? 'r' : undefined} aria-sort={sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className={`ad-th${sort.key === c.key ? ' on' : ''}`} onClick={() => sortBy(c.key)}>
                    {c.label}<span aria-hidden="true">{sort.key === c.key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.uid} className="tap" tabIndex={0} onClick={() => onOpen(u.uid)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(u.uid) }}>
                <td><Person user={u} /></td>
                <td><PlatformTag platform={u.platform} /></td>
                <td>{fmtDate(u.createdAt)}</td>
                <td>{fmtAgo(u.lastSeen)}</td>
                <td className="r num">{fmtInt(u.stats.workouts)}</td>
                <td className="r num">{fmtInt(u.stats.prs)}</td>
                <td className="r num">{fmtInt(u.stats.longestStreak)} d</td>
                <td className="r num">{fmtKg(u.stats.volumeKg)}</td>
                <td className="r num">{fmtInt(u.stats.customPlans)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <EmptyState emoji="🔍" title="Nobody matches" text="Try a shorter search." />}
      </div>
    </div>
  )
}

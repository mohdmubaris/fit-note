import { useMemo } from 'react'
import { buildOverview, fmtInt, fmtKg, signupsPerWeek, type AdminUser } from './logic'
import { EmptyState, Panel, PlatformTag, Stat } from './ui'

export function Overview({ users, templates }: { users: AdminUser[]; templates: number }) {
  const o = useMemo(() => buildOverview(users, templates), [users, templates])
  const weeks = useMemo(() => signupsPerWeek(users), [users])
  const max = Math.max(1, ...weeks.map((w) => w.count))
  const total = weeks.reduce((n, w) => n + w.count, 0)

  return (
    <div className="ad-stack">
      <div className="ad-grid">
        <Stat label="Users" value={fmtInt(o.users)} hint="accounts that synced at least once" />
        <Stat label="Active, last 7 days" value={fmtInt(o.active7)} hint={o.users ? `${Math.round((o.active7 / o.users) * 100)}% of users` : undefined} />
        <Stat label="Active, last 30 days" value={fmtInt(o.active30)} hint={o.users ? `${Math.round((o.active30 / o.users) * 100)}% of users` : undefined} />
        <Stat label="New this week" value={fmtInt(o.newThisWeek)} hint="since Monday" />
        <Stat label="Workouts" value={fmtInt(o.workouts)} hint="finished, all users" />
        <Stat label="Sets" value={fmtInt(o.sets)} hint="finished, all users" />
        <Stat label="Weight moved" value={fmtKg(o.volumeKg)} hint={`${fmtInt(o.prs)} personal records`} />
        <Stat label="Shared templates" value={fmtInt(o.templates)} />
      </div>

      <Panel title="Sign-ups per week" note={`last ${weeks.length} weeks · ${fmtInt(total)} new`}>
        {users.length === 0 ? (
          <EmptyState emoji="📈" title="No users yet" text="Sign-ups show up here once people create an account and sync." />
        ) : (
          <div className="ad-bars" role="img" aria-label={`New accounts per week: ${weeks.map((w) => `${w.label} ${w.count}`).join(', ')}`}>
            {weeks.map((w) => (
              <div className="ad-bar-col" key={w.start} title={`Week of ${w.label}: ${w.count}`}>
                <span className="ad-bar-num num">{w.count || ''}</span>
                <span className="ad-bar" style={{ height: `${(w.count / max) * 100}%` }} />
                <span className="ad-bar-label">{w.label}</span>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Where people use it">
        <div className="ad-chips">
          {(['ios', 'android', 'web', 'desktop'] as const).map((p) => (
            <span className="ad-chip" key={p}><PlatformTag platform={p} /> <b className="num">{fmtInt(o.platforms[p])}</b></span>
          ))}
        </div>
        <p className="ad-muted ad-small">The platform is the one each person synced from most recently.</p>
      </Panel>
    </div>
  )
}

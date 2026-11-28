import { useState } from 'react'
import { adminMessage, loadUserData, type UserData } from './data'
import { dayKey } from '../logic/dates'
import { displayName, fmtAgo, fmtDate, fmtDateTime, fmtInt, fmtKg, fmtMacros, fmtSet, type AdminUser } from './logic'
import { EmptyState, ErrorBox, Panel, PlatformTag, Spinner, Stat } from './ui'

type Full = { state: 'idle' } | { state: 'loading' } | { state: 'none' } | { state: 'error'; message: string } | { state: 'ready'; data: UserData }

export function UserDetail({ user, onBack }: { user: AdminUser; onBack: () => void }) {
  const [full, setFull] = useState<Full>({ state: 'idle' })
  const s = user.stats

  const load = async () => {
    setFull({ state: 'loading' })
    try {
      const data = await loadUserData(user.uid)
      setFull(data ? { state: 'ready', data } : { state: 'none' })
    } catch (e) {
      setFull({ state: 'error', message: adminMessage(e) })
    }
  }

  return (
    <div className="ad-stack">
      <div className="ad-toolbar">
        <button type="button" className="ad-btn" onClick={onBack}>← Users</button>
      </div>

      <section className="ad-card ad-panel">
        <div className="ad-user-head">
          <span className="ad-avatar big" aria-hidden="true">{(Array.from(displayName(user))[0] ?? '?').toUpperCase()}</span>
          <div className="ad-user-id">
            <h1>{displayName(user)}</h1>
            <div className="ad-muted">{user.email || 'No email on this account'}</div>
          </div>
          <PlatformTag platform={user.platform} />
        </div>
        <dl className="ad-facts">
          <div><dt>Joined</dt><dd>{fmtDate(user.createdAt)}</dd></div>
          <div><dt>Last seen</dt><dd>{fmtAgo(user.lastSeen)} <span className="ad-muted ad-small">{fmtDateTime(user.lastSeen)}</span></dd></div>
          <div><dt>Last workout</dt><dd>{fmtDate(s.lastWorkoutAt)}</dd></div>
          <div><dt>App version</dt><dd>{user.appVersion || '—'}</dd></div>
          <div><dt>Body weight</dt><dd>{s.bodyWeightKg ? fmtKg(s.bodyWeightKg) : '—'}</dd></div>
          <div><dt>Account id</dt><dd className="ad-mono">{user.uid}</dd></div>
        </dl>
      </section>

      <div className="ad-grid">
        <Stat label="Workouts" value={fmtInt(s.workouts)} />
        <Stat label="Sets" value={fmtInt(s.sets)} />
        <Stat label="Weight moved" value={fmtKg(s.volumeKg)} />
        <Stat label="Personal records" value={fmtInt(s.prs)} />
        <Stat label="Best streak" value={`${fmtInt(s.longestStreak)} d`} hint={`now ${fmtInt(s.currentStreak)} d`} />
        <Stat label="Plans" value={fmtInt(s.plans)} hint={`${fmtInt(s.customPlans)} custom`} />
      </div>

      <Panel title="Best lifts" note="estimated one-rep max">
        {s.best.length === 0 ? <p className="ad-muted ad-small">No weighted lifts logged yet.</p> : (
          <table className="ad-table compact">
            <tbody>
              {s.best.map((b) => <tr key={b.exercise}><td>{b.exercise}</td><td className="r num">{fmtKg(b.oneRmKg)}</td></tr>)}
            </tbody>
          </table>
        )}
      </Panel>

      <Panel title="Full data" note="read-only">
        {full.state === 'idle' && (
          <div className="ad-load">
            <p className="ad-muted">Downloads and opens this person's synced copy: plans, workouts, body entries and settings. Nothing is changed.</p>
            <button type="button" className="ad-btn primary" onClick={() => void load()}>Load full data</button>
          </div>
        )}
        {full.state === 'loading' && <Spinner label="Reading the synced copy…" />}
        {full.state === 'none' && <EmptyState emoji="📭" title="No synced copy" text="This account has not uploaded any data (or erased it)." />}
        {full.state === 'error' && <ErrorBox message={full.message} onRetry={() => void load()} />}
        {full.state === 'ready' && <FullData data={full.data} />}
      </Panel>
    </div>
  )
}

function FullData({ data }: { data: UserData }) {
  const v = data.view
  const today = dayKey()
  return (
    <div className="ad-stack">
      <p className="ad-muted ad-small">
        Revision {fmtInt(data.rev)}, uploaded {fmtDateTime(data.uploadedAt)} · {fmtInt(Math.round(data.size / 1024))} KB encrypted ·{' '}
        {fmtInt(v.counts.sets)} sets, {fmtInt(v.counts.exercises)} own / edited exercises, {fmtInt(v.counts.water)} water entries, {fmtInt(v.counts.steps)} step days
      </p>

      <h3 className="ad-h3">Body profile</h3>
      <dl className="ad-facts">
        <div><dt>Height</dt><dd>{v.bodyProfile.heightCm ? `${v.bodyProfile.heightCm} cm` : '—'}</dd></div>
        <div><dt>Weight</dt><dd>{v.bodyProfile.weightKg ? fmtKg(v.bodyProfile.weightKg) : '—'}</dd></div>
        <div><dt>Born</dt><dd>{v.bodyProfile.birthYear ?? '—'}</dd></div>
        <div><dt>Sex</dt><dd>{v.bodyProfile.sex || '—'}</dd></div>
        <div><dt>Activity</dt><dd>{v.bodyProfile.activity || '—'}</dd></div>
        <div><dt>Goal</dt><dd>{v.bodyProfile.goal || '—'}</dd></div>
        <div><dt>Eats</dt><dd>{v.bodyProfile.dietPref || '—'}</dd></div>
        <div><dt>Calorie target</dt><dd>{v.bodyProfile.kcalTarget ? `${fmtInt(v.bodyProfile.kcalTarget)} kcal` : 'automatic'}</dd></div>
      </dl>

      <h3 className="ad-h3">Diets <span className="ad-muted ad-small">{fmtInt(v.diets.length)}</span></h3>
      {v.diets.length === 0 ? <p className="ad-muted ad-small">No diets.</p> : v.diets.map((d) => (
        <details className="ad-details" key={d.id}>
          <summary>
            <span>{d.emoji} {d.name}</span>
            {d.active && <span className="ad-tag on">active</span>}
            <span className="ad-muted ad-small">{d.meals.length} {d.meals.length === 1 ? 'meal' : 'meals'} · {fmtMacros(d)}</span>
          </summary>
          <div className="ad-days">
            {d.meals.map((m, i) => (
              <div className="ad-day" key={i}>
                <div className="ad-day-name">{m.name}</div>
                <ul className="ad-plain">
                  {m.items.map((it, j) => <li key={j}>{it.name} <span className="ad-muted num">{it.amount ? `${it.amount} · ` : ''}{fmtInt(it.kcal)} kcal</span></li>)}
                </ul>
              </div>
            ))}
          </div>
        </details>
      ))}

      <h3 className="ad-h3">
        Food log <span className="ad-muted ad-small">{v.foodCount === 0 ? '0' : `latest ${v.foodDays.length} ${v.foodDays.length === 1 ? 'day' : 'days'} · ${fmtInt(v.foodCount)} entries in total`}</span>
      </h3>
      {v.foodDays.length === 0 ? <p className="ad-muted ad-small">Nothing logged.</p> : v.foodDays.map((d, i) => (
        <details className="ad-details" key={d.day} open={i === 0}>
          <summary>
            <span>{d.day === today ? 'Today' : fmtDate(d.entries[0].at)}</span>
            <span className="ad-muted ad-small">{d.entries.length} {d.entries.length === 1 ? 'entry' : 'entries'} · {fmtMacros(d)}</span>
          </summary>
          <table className="ad-table compact">
            <thead><tr><th>Time</th><th>Food</th><th className="r">kcal</th><th className="r">Protein</th><th className="r">Carbs</th><th className="r">Fat</th></tr></thead>
            <tbody>
              {d.entries.map((f, j) => (
                <tr key={j}>
                  <td className="num">{new Date(f.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="ad-wrap">{f.name}</td>
                  <td className="r num">{fmtInt(f.kcal)}</td><td className="r num">{f.protein} g</td><td className="r num">{f.carbs} g</td><td className="r num">{f.fat} g</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}

      <h3 className="ad-h3">Plans <span className="ad-muted ad-small">{fmtInt(v.plans.length)}</span></h3>
      {v.plans.length === 0 ? <p className="ad-muted ad-small">No plans.</p> : v.plans.map((p) => (
        <details className="ad-details" key={p.id}>
          <summary>
            <span>{p.emoji} {p.name}</span>
            {p.active && <span className="ad-tag on">active</span>}
            {p.savedTemplate && <span className="ad-tag">saved template</span>}
            <span className="ad-muted ad-small">{p.days.length} {p.days.length === 1 ? 'day' : 'days'}</span>
          </summary>
          <div className="ad-days">
            {p.days.map((d, i) => (
              <div className="ad-day" key={i}>
                <div className="ad-day-name">{d.name}</div>
                <table className="ad-table compact">
                  <thead><tr><th>Exercise</th><th className="r">Sets × reps</th><th className="r">Rest</th></tr></thead>
                  <tbody>
                    {d.items.map((it, j) => <tr key={j}><td>{it.exercise}</td><td className="r num">{it.sets} × {it.reps}</td><td className="r num">{it.rest} s</td></tr>)}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </details>
      ))}

      <h3 className="ad-h3">
        Workouts <span className="ad-muted ad-small">{v.workoutCount > v.workouts.length ? `latest ${fmtInt(v.workouts.length)} of ${fmtInt(v.workoutCount)}` : fmtInt(v.workoutCount)}</span>
      </h3>
      {v.workouts.length === 0 ? <p className="ad-muted ad-small">No workouts.</p> : v.workouts.map((w) => (
        <details className="ad-details" key={w.id}>
          <summary>
            <span>{w.name}</span>
            {!w.endedAt && <span className="ad-tag">not finished</span>}
            <span className="ad-muted ad-small">
              {fmtDateTime(w.startedAt)}{w.minutes ? ` · ${fmtInt(w.minutes)} min` : ''} · {fmtInt(w.setCount)} sets · {fmtKg(w.volumeKg)}
            </span>
          </summary>
          {w.notes && <p className="ad-note">{w.notes}</p>}
          {w.exercises.length === 0 ? <p className="ad-muted ad-small">No sets logged.</p> : (
            <table className="ad-table compact">
              <thead><tr><th>Exercise</th><th>Sets</th></tr></thead>
              <tbody>
                {w.exercises.map((e, i) => (
                  <tr key={i}>
                    <td>{e.exercise}</td>
                    <td>
                      <span className="ad-sets">
                        {e.sets.map((st, j) => (
                          <span key={j} className={`ad-set${st.done ? '' : ' off'}${st.warm ? ' warm' : ''}${st.pr ? ' pr' : ''}`} title={st.warm ? 'warm-up' : st.pr ? 'personal record' : st.done ? undefined : 'not done'}>
                            {fmtSet(st)}{st.pr ? ' 🏆' : ''}
                          </span>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </details>
      ))}

      <h3 className="ad-h3">Body <span className="ad-muted ad-small">{fmtInt(v.body.length)}</span></h3>
      {v.body.length === 0 ? <p className="ad-muted ad-small">No body entries.</p> : (
        <div className="ad-table-wrap">
          <table className="ad-table compact">
            <thead><tr><th>Date</th><th className="r">Weight</th><th>Measurements</th></tr></thead>
            <tbody>
              {v.body.slice(0, 200).map((b, i) => (
                <tr key={i}><td>{fmtDate(b.at)}</td><td className="r num">{b.weightKg ? fmtKg(b.weightKg) : '—'}</td><td>{b.measurements || '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="ad-h3">Settings <span className="ad-muted ad-small">{fmtInt(v.settings.length)}</span></h3>
      {v.settings.length === 0 ? <p className="ad-muted ad-small">No synced settings.</p> : (
        <div className="ad-table-wrap">
          <table className="ad-table compact">
            <thead><tr><th>Setting</th><th>Value</th></tr></thead>
            <tbody>
              {v.settings.map((x) => <tr key={x.key}><td className="ad-mono">{x.key}</td><td className="ad-wrap">{x.value}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

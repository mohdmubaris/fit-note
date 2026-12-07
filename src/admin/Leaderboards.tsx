import { useMemo } from 'react'
import { fmtInt, fmtKg, leaderboard, liftLeaderboards, type AdminUser, type BoardRow } from './logic'
import { EmptyState, Panel, Person } from './ui'

function Board({ rows, format, onOpen }: { rows: BoardRow[]; format: (n: number) => string; onOpen: (uid: string) => void }) {
  if (rows.length === 0) return <p className="ad-muted ad-small">Nothing to rank yet.</p>
  return (
    <ol className="ad-board">
      {rows.map((r, i) => (
        <li key={r.user.uid}>
          <button type="button" className="ad-board-row" onClick={() => onOpen(r.user.uid)}>
            <span className={`ad-rank${i < 3 ? ' top' : ''} num`}>{i + 1}</span>
            <Person user={r.user} />
            <b className="num">{format(r.value)}</b>
          </button>
        </li>
      ))}
    </ol>
  )
}

export function Leaderboards({ users, onOpen }: { users: AdminUser[]; onOpen: (uid: string) => void }) {
  const boards = useMemo(() => ({
    workouts: leaderboard(users, 'workouts'),
    streak: leaderboard(users, 'longestStreak'),
    prs: leaderboard(users, 'prs'),
    plans: leaderboard(users, 'customPlans'),
    lifts: liftLeaderboards(users),
  }), [users])

  if (users.length === 0) return <EmptyState emoji="🏆" title="No users yet" text="Leaderboards fill in as people train and sync." />

  return (
    <div className="ad-stack">
      <div className="ad-grid wide">
        <Panel title="Most workouts"><Board rows={boards.workouts} format={fmtInt} onOpen={onOpen} /></Panel>
        <Panel title="Longest streak"><Board rows={boards.streak} format={(n) => `${fmtInt(n)} days`} onOpen={onOpen} /></Panel>
        <Panel title="Most personal records"><Board rows={boards.prs} format={fmtInt} onOpen={onOpen} /></Panel>
        <Panel title="Most custom plans"><Board rows={boards.plans} format={fmtInt} onOpen={onOpen} /></Panel>
      </div>
      <h2 className="ad-h2">Strongest lifts <span className="ad-muted ad-small">estimated one-rep max, most popular lifts first</span></h2>
      {boards.lifts.length === 0 ? (
        <p className="ad-muted">Nobody has logged a weighted lift yet.</p>
      ) : (
        <div className="ad-grid wide">
          {boards.lifts.map((b) => (
            <Panel key={b.exercise} title={b.exercise} note={`${fmtInt(b.lifters)} ${b.lifters === 1 ? 'person' : 'people'}`}>
              <Board rows={b.rows} format={fmtKg} onOpen={onOpen} />
            </Panel>
          ))}
        </div>
      )}
    </div>
  )
}

import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { MUSCLES } from '../db/seed/exercises'
import { live } from '../db/workouts'
import { dayKey } from '../logic/dates'
import { RANGE_DAYS, bestWeekday, bucketSums, buckets, heatWeeks, muscleShare, pctChange, rangeStart, strengthBoard, type Range } from '../logic/stats'
import { fmtBig, toDisplayWeight, trimNum } from '../logic/units'
import { nav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Card, Chip, Empty, List, Rise, Row, SectionTitle, Segmented, Skeleton } from '../ui/basics'
import { Bars, HBar, HeatMap, LineChart } from '../ui/charts'
import { AnimatedNumber } from '../ui/numbers'
import { ExerciseDetail } from './Exercises'
import { ExerciseIcon } from '../ui/ExerciseAnim'
import { HistoryList, WorkoutDetail, workoutLine } from './History'

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const RANGE_WORD: Record<Range, string> = { week: 'week', month: 'month', year: 'year', all: '' }

async function load() {
  const workouts = live(await db.workouts.toArray()).filter((w) => w.endedAt).sort((a, b) => b.startedAt - a.startedAt)
  const ids = new Set(workouts.map((w) => w.id))
  const sets = live(await db.sets.toArray()).filter((s) => s.done && ids.has(s.workoutId))
  const exs = await db.exercises.toArray()
  const body = live(await db.body.orderBy('at').toArray()).filter((b) => b.weightKg != null)
  return { workouts, sets, exs, body }
}

export function Progress() {
  const s = useSettings()
  const data = useLiveQuery(load, [])
  const [range, setRange] = useState<Range>('month')
  const [metric, setMetric] = useState<'volume' | 'workouts'>('volume')

  const v = useMemo(() => {
    if (!data) return null
    const now = Date.now()
    const since = rangeStart(range, now)
    const span = RANGE_DAYS[range] * 86_400_000
    const vol = (from: number, to: number) => data.sets.reduce((a, x) => (!x.warm && x.at >= from && x.at < to ? a + (x.kg ?? 0) * (x.reps ?? 0) : a), 0)
    const inRange = data.sets.filter((x) => x.at >= since)
    const wIn = data.workouts.filter((w) => w.startedAt >= since)
    const bs = buckets(range, now)
    const exById = new Map(data.exs.map((e) => [e.id, e]))
    return {
      since, exById, bs,
      workouts: wIn.length,
      volume: vol(since, Infinity),
      prs: inRange.filter((x) => x.isPR).length,
      change: range === 'all' ? null : pctChange(vol(since, Infinity), vol(since - span, since)),
      volBars: bucketSums(bs, data.sets.filter((x) => !x.warm).map((x) => ({ at: x.at, value: (x.kg ?? 0) * (x.reps ?? 0) }))),
      countBars: bucketSums(bs, data.workouts.map((w) => ({ at: w.startedAt, value: 1 }))),
      strength: strengthBoard(data.sets, since),
      muscles: muscleShare(inRange, exById),
      heat: heatWeeks(data.workouts.map((w) => dayKey(w.startedAt)), now, 12),
      weight: data.body.filter((b) => b.at >= since),
      bestDay: bestWeekday(data.workouts.map((w) => w.startedAt)),
    }
  }, [data, range])

  if (!s || !data || !v) return <Screen title="Progress"><div className="stack"><Skeleton h={44} r={22} /><Skeleton h={80} r={16} /><Skeleton h={200} r={20} /></div></Screen>

  if (data.workouts.length === 0) {
    return (
      <Screen title="Progress">
        <Card glassy hero>
          <Empty emoji="📈" title="Nothing to chart yet" text="Finish a workout and your volume, PRs and streaks show up here." action="Start a workout" onAction={() => nav.go('workout')} />
        </Card>
      </Screen>
    )
  }

  const unit = s.weightUnit
  const insight = [
    v.change == null ? null : v.change >= 0 ? `Up ${v.change}% on the ${RANGE_WORD[range]} before.` : `A lighter ${RANGE_WORD[range]} than the last one — ready when you are.`,
    v.bestDay != null ? `Your favourite day is ${DAY_NAMES[v.bestDay]}.` : null,
  ].filter(Boolean).join(' ')
  const w0 = v.weight[0]?.weightKg
  const w1 = v.weight[v.weight.length - 1]?.weightKg
  const maxShare = Math.max(...v.muscles.map((m) => m.pct), 1)

  return (
    <Screen title="Progress">
      <Rise>
        <Segmented
          label="Period" value={range} onChange={setRange}
          options={[{ id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }, { id: 'all', label: 'All' }]}
        />
      </Rise>

      <Rise className="mini3" style={{ marginTop: 14 }}>
        <div className="stat"><b><AnimatedNumber value={v.workouts} /></b><span>Workouts</span></div>
        <div className="stat"><b>{fmtBig(v.volume, unit)}</b><span>Volume</span></div>
        <div className="stat"><b style={{ color: 'var(--purple)' }}><AnimatedNumber value={v.prs} /></b><span>New PRs</span></div>
      </Rise>

      {insight && <Rise className="hint teal" style={{ marginTop: 14 }}>💡 {insight}</Rise>}

      <Card style={{ marginTop: 14 }}>
        <div className="row-h between">
          <div className="chips wrap">
            <Chip on={metric === 'volume'} color="var(--purple)" onClick={() => setMetric('volume')}>Volume</Chip>
            <Chip on={metric === 'workouts'} color="var(--orange)" onClick={() => setMetric('workouts')}>Workouts</Chip>
          </div>
          {v.change != null && <span className={`delta ${v.change >= 0 ? 'up' : ''}`}>{v.change >= 0 ? '▲' : '▼'} {Math.abs(v.change)}%</span>}
        </div>
        <Bars
          key={`${range}-${metric}`}
          data={v.bs.map((b, i) => ({ label: b.label, value: metric === 'volume' ? v.volBars[i] : v.countBars[i] }))}
          color={metric === 'volume' ? 'var(--purple)' : 'var(--orange)'}
          format={(x) => (metric === 'volume' ? fmtBig(x, unit) : `${x} workouts`)}
        />
      </Card>

      {v.weight.length >= 2 && w0 != null && w1 != null && (
        <Card style={{ marginTop: 14 }}>
          <div className="row-h between">
            <div><div className="sub">Body weight</div><div className="title num">{trimNum(toDisplayWeight(w1, unit))} {unit}</div></div>
            <span className="delta">{w1 - w0 <= 0 ? '▼' : '▲'} {trimNum(Math.abs(toDisplayWeight(w1 - w0, unit)))} {unit}</span>
          </div>
          <LineChart key={range} points={v.weight.map((b) => b.weightKg!)} label="Body weight trend" />
        </Card>
      )}

      {v.strength.length > 0 && (
        <>
          <SectionTitle>Strength</SectionTitle>
          <List>
            {v.strength.map((r) => {
              const e = v.exById.get(r.exerciseId)
              if (!e) return null
              return (
                <Row
                  key={r.exerciseId} icon={<ExerciseIcon id={e.id} emoji={e.emoji} size={36} />} color="transparent" title={e.name}
                  sub={`Est. 1RM ${trimNum(toDisplayWeight(r.best1RM, unit))} ${unit}`}
                  end={r.delta != null && Math.abs(r.delta) > 0.05
                    ? <span className={`delta ${r.delta > 0 ? 'up' : ''}`}>{r.delta > 0 ? '▲' : '▼'} {trimNum(Math.abs(toDisplayWeight(r.delta, unit)))} {unit}</span>
                    : undefined}
                  chevron onClick={() => nav.push(() => <ExerciseDetail id={r.exerciseId} />)}
                />
              )
            })}
          </List>
        </>
      )}

      {v.muscles.length > 0 && (
        <>
          <SectionTitle>Muscle balance</SectionTitle>
          <Card>
            {v.muscles.slice(0, 7).map((m) => (
              <HBar key={m.muscle} label={MUSCLES.find((x) => x.id === m.muscle)?.label ?? m.muscle} pct={(m.pct / maxShare) * 100} color={m.pct >= 12 ? 'var(--green)' : 'var(--orange)'} note={`${m.pct}%`} />
            ))}
          </Card>
        </>
      )}

      <SectionTitle>Last 12 weeks</SectionTitle>
      <Card><HeatMap weeks={v.heat} today={dayKey()} /></Card>

      <SectionTitle action="See all" onAction={() => nav.push(() => <HistoryList />)}>History</SectionTitle>
      <List>
        {data.workouts.slice(0, 3).map((w) => (
          <Row key={w.id} emoji="✅" title={w.name} sub={workoutLine(w)} chevron onClick={() => nav.push(() => <WorkoutDetail id={w.id} />)} />
        ))}
      </List>
    </Screen>
  )
}

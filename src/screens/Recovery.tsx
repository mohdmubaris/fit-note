import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { MUSCLES } from '../db/seed/exercises'
import { loadTraining } from '../db/queries'
import { activeWorkout, live, startPlanDay } from '../db/workouts'
import { estimateMinutes, nextDayIndex } from '../logic/nextDay'
import { freshestDay, hardWeeksInRow, muscleReadiness, overallReadiness, waitLabel } from '../logic/recovery'
import { lbToKg } from '../logic/units'
import { nav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Btn, Card, List, Rise, Row, SectionTitle, Skeleton } from '../ui/basics'
import { HBar } from '../ui/charts'
import { AnimatedNumber } from '../ui/numbers'
import { Ring } from '../ui/Ring'
import { toast } from '../ui/feedback'

export async function loadRecovery() {
  const t = await loadTraining()
  const states = muscleReadiness(t.sets, t.exById)
  const plan = live(await db.plans.where('active').equals(1).toArray())[0]
  const next = plan ? nextDayIndex(plan, t.workouts) : 0
  return {
    states,
    overall: overallReadiness(states),
    plan,
    next,
    best: plan ? freshestDay(plan.days, next, t.exById, states) : null,
    hardWeeks: hardWeeksInRow(t.workouts.map((w) => w.startedAt)),
    trained: t.workouts.length > 0,
  }
}

const label = (m: string) => MUSCLES.find((x) => x.id === m)?.label ?? m

/** Short verdict for the overall score. */
export function verdict(score: number): { title: string; color: string } {
  if (score >= 80) return { title: 'Ready to train', color: 'var(--teal)' }
  if (score >= 55) return { title: 'Good for a lighter day', color: 'var(--orange)' }
  return { title: 'A rest day will pay off', color: 'var(--red)' }
}

export function Recovery() {
  const s = useSettings()
  const data = useLiveQuery(loadRecovery, [])
  if (!s || !data) return <Screen title="Recovery" pushed><Skeleton h={300} r={28} /></Screen>

  const v = verdict(data.overall)
  const sorted = [...data.states].sort((a, b) => b.pct - a.pct)
  const fresh = sorted.filter((m) => m.ready).slice(0, 3).map((m) => label(m.muscle).toLowerCase())
  const tired = sorted.filter((m) => !m.ready)
  const day = data.plan && data.best ? data.plan.days[data.best.index] : undefined

  const start = async () => {
    if (!data.plan || !data.best) return
    if (await activeWorkout()) toast('🏋️', 'You already have a workout going')
    else await startPlanDay(data.plan, data.best.index, s.weightUnit === 'lb' ? lbToKg(5) : 2.5)
    nav.go('workout')
  }

  return (
    <Screen title="Recovery" pushed>
      <Card hero glassy style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <Ring value={data.overall / 100} color={v.color} size={104} stroke={12} label="Recovery score">
          <div className="hero-num" style={{ fontSize: 30 }}><AnimatedNumber value={data.overall} /></div>
        </Ring>
        <div className="grow">
          <div className="title">{v.title}</div>
          <p className="sub">
            {!data.trained ? 'Log a workout and this fills in.' : tired.length === 0 ? 'Every muscle is fresh.' : `${tired.length} ${tired.length === 1 ? 'muscle is' : 'muscles are'} still recovering.`}
          </p>
        </div>
      </Card>

      {day && data.best && (
        <Rise className="hint" style={{ marginTop: 14 }}>
          🎯 Best today: <b>{day.name}</b> — {data.best.pct}% fresh{data.best.index !== data.next ? ', better than what is next in your plan' : ''}.
          <Btn variant="primary" sm block style={{ marginTop: 10 }} onClick={() => void start()}>▶ Start {day.name} · ~{estimateMinutes(day)} min</Btn>
        </Rise>
      )}
      {!data.plan && fresh.length > 0 && data.trained && (
        <Rise className="hint" style={{ marginTop: 14 }}>🎯 Freshest now: {fresh.join(', ')}.</Rise>
      )}

      <SectionTitle>Muscles</SectionTitle>
      <Card>
        {sorted.map((m) => (
          <HBar key={m.muscle} label={label(m.muscle)} pct={m.pct} color={m.ready ? 'var(--green)' : m.pct >= 50 ? 'var(--orange)' : 'var(--red)'} note={waitLabel(m)} />
        ))}
      </Card>

      <SectionTitle>Coach</SectionTitle>
      <List>
        {data.hardWeeks >= 5 && (
          <Row emoji="📉" title="Time for an easier week" sub={`${data.hardWeeks} solid weeks in a row — drop the weights ~10% this week`} end={<span className="tag" style={{ ['--c' as string]: 'var(--teal)' }}>Tip</span>} />
        )}
        {tired.length > 0 && (
          <Row emoji="🧘" title={`Stretch your ${label(tired[tired.length - 1].muscle).toLowerCase()}`} sub="Five easy minutes helps you feel ready sooner" />
        )}
        <Row emoji="💧" title="Drink and sleep well" sub="The two biggest recovery tools are free" chevron onClick={() => nav.go('today')} />
      </List>
      <p className="sub" style={{ margin: '12px 18px 0' }}>An estimate from your logged sets: big muscles need about 3 days, small ones about 2. Listen to your body first.</p>
    </Screen>
  )
}

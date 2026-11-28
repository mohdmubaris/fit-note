import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'framer-motion'
import { db } from '../db/db'
import { newId } from '../db/ids'
import { loadBadges, loadTraining } from '../db/queries'
import type { Exercise } from '../db/types'
import { goalProgress, goalReached, workoutsThisWeek, type Goal } from '../logic/goals'
import { bestSet, epley1RM, perfKind } from '../logic/pr'
import { fromDisplayWeight, toDisplayWeight, trimNum } from '../logic/units'
import { setSetting, useSettings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Card, Empty, List, Row, SectionTitle, Skeleton } from '../ui/basics'
import { HBar } from '../ui/charts'
import { KeypadSheet } from '../ui/Keypad'
import { AnimatedNumber } from '../ui/numbers'
import { Ring } from '../ui/Ring'
import { Confirm, Sheet } from '../ui/Sheet'
import { toast } from '../ui/feedback'
import { popItem, staggerParent } from '../ui/motion'
import { ExercisePicker } from './workout/ExercisePicker'

async function load(waterGoalMl: number) {
  const t = await loadTraining()
  const best1RM = new Map<number, number>()
  for (const [id] of t.exById) {
    const best = bestSet(t.sets.filter((x) => x.exerciseId === id && perfKind(x) === 'load'))
    if (best) best1RM.set(id, epley1RM(best.kg!, best.reps!))
  }
  const weight = (await db.body.orderBy('at').reverse().filter((b) => !b.del && b.weightKg != null).first())?.weightKg
  return { week: workoutsThisWeek(t.workouts.map((w) => w.startedAt)), best1RM, weight, exById: t.exById, badges: await loadBadges(waterGoalMl) }
}

export function Goals() {
  const s = useSettings()
  const data = useLiveQuery(() => load(s?.waterGoalMl ?? 2000), [s?.waterGoalMl])
  const [add, setAdd] = useState(false)
  const [pick, setPick] = useState(false)
  const [lift, setLift] = useState<Exercise | null>(null)
  const [kp, setKp] = useState<'target' | 'weight' | 'week' | null>(null)
  const [del, setDel] = useState<Goal | null>(null)

  if (!s || !data) return <Screen title="Goals" pushed><Skeleton h={300} r={28} /></Screen>

  const unit = s.weightUnit
  const disp = (kg: number) => trimNum(toDisplayWeight(kg, unit))
  const current = (g: Goal) => (g.kind === 'lift' ? data.best1RM.get(g.exerciseId!) : data.weight)
  const earned = data.badges.filter((b) => b.earned).length
  const left = Math.max(0, s.weeklyTarget - data.week)

  const save = (g: Omit<Goal, 'id' | 'createdAt'>) => {
    const now = Date.now()
    void setSetting('goals', [...s.goals, { ...g, id: newId(now), createdAt: now }])
    toast('🎯', 'Goal set — you got this')
  }

  return (
    <Screen title="Goals" pushed>
      <Card hero glassy style={{ display: 'flex', alignItems: 'center', gap: 18 }} onClick={() => setKp('week')} role="button" tabIndex={0}>
        <Ring value={data.week / s.weeklyTarget} color="var(--orange)" size={104} stroke={12} label="Workouts this week">
          <div className="hero-num" style={{ fontSize: 28 }}><AnimatedNumber value={data.week} />/{s.weeklyTarget}</div>
        </Ring>
        <div className="grow">
          <span className="tag" style={{ ['--c' as string]: 'var(--orange)' }}>This week</span>
          <div className="title" style={{ marginTop: 6 }}>{s.weeklyTarget} workouts</div>
          <p className="sub">{left === 0 ? 'Target hit — nice! 🎉' : `${left} more by Sunday 💪`} · tap to change</p>
        </div>
      </Card>

      <SectionTitle action="Add" onAction={() => setAdd(true)}>My goals</SectionTitle>
      {s.goals.length === 0 ? (
        <Card><Empty emoji="🎯" title="No goals yet" text="Pick a lift or a body weight to aim for. Small steps count." action="Add a goal" onAction={() => setAdd(true)} /></Card>
      ) : (
        <Card>
          {s.goals.map((g) => {
            const cur = current(g)
            const done = goalReached(g, cur)
            const name = g.kind === 'lift' ? data.exById.get(g.exerciseId!)?.name ?? 'Lift' : 'Weight'
            return (
              <button key={g.id} type="button" style={{ display: 'block', width: '100%', textAlign: 'left' }} aria-label={`${name} goal. Tap to remove`} onClick={() => setDel(g)}>
                <HBar
                  label={name} pct={goalProgress(g, cur) * 100} color={done ? 'var(--green)' : g.kind === 'lift' ? 'var(--purple)' : 'var(--blue)'}
                  note={done ? 'Done ✓' : `${cur != null ? disp(cur) : '—'} → ${disp(g.target)}`}
                />
              </button>
            )
          })}
          <p className="sub" style={{ marginTop: 8 }}>Lift goals use your estimated 1RM, in {unit}.</p>
        </Card>
      )}

      <SectionTitle action={`${earned} of ${data.badges.length}`}>Badges</SectionTitle>
      <motion.div className="bdgs" variants={staggerParent}>
        {[...data.badges].sort((a, b) => Number(b.earned) - Number(a.earned)).map((b) => (
          <motion.div key={b.id} className={`bdg ${b.earned ? '' : 'dim'}`} variants={popItem} whileHover={{ y: -3 }} aria-label={`${b.title}: ${b.earned ? 'earned' : `${b.value} of ${b.target}`}`}>
            <span aria-hidden="true">{b.emoji}</span>{b.title}
            <small>{b.earned ? 'Earned' : `${b.value.toLocaleString()} of ${b.target.toLocaleString()}`}</small>
          </motion.div>
        ))}
      </motion.div>

      <Sheet open={add} onClose={() => setAdd(false)} title="New goal">
        <List>
          <Row emoji="🏋️" title="Lift goal" sub="Reach an estimated 1RM on a lift" chevron onClick={() => { setAdd(false); setPick(true) }} />
          <Row emoji="⚖️" title="Body weight goal" sub={data.weight != null ? `You're at ${disp(data.weight)} ${unit}` : 'Log your weight first for a starting point'} chevron onClick={() => { setAdd(false); setKp('weight') }} />
        </List>
      </Sheet>

      <ExercisePicker open={pick} onClose={() => setPick(false)} title="Which lift?" onPick={(e) => { setLift(e); setKp('target') }} />

      <KeypadSheet
        open={kp === 'target'} onClose={() => setKp(null)} title={lift ? `${lift.name} · 1RM goal` : ''} unit={unit} decimals={1}
        hint={lift && data.best1RM.get(lift.id) != null ? `Now about ${disp(data.best1RM.get(lift.id)!)} ${unit}` : 'No sets logged yet — starts from 0'}
        onSubmit={(v) => { if (lift) save({ kind: 'lift', exerciseId: lift.id, target: fromDisplayWeight(v, unit), start: data.best1RM.get(lift.id) ?? 0 }) }}
      />
      <KeypadSheet
        open={kp === 'weight'} onClose={() => setKp(null)} title="Body weight goal" unit={unit} decimals={1}
        initial={data.weight != null ? Number(disp(data.weight)) : undefined}
        onSubmit={(v) => save({ kind: 'weight', target: fromDisplayWeight(v, unit), start: data.weight ?? fromDisplayWeight(v, unit) })}
      />
      <KeypadSheet
        open={kp === 'week'} onClose={() => setKp(null)} title="Workouts per week" unit="per week" decimals={0} initial={s.weeklyTarget}
        presets={[3, 4, 5].map((n) => ({ label: `${n} a week`, value: n }))}
        onSubmit={(v) => void setSetting('weeklyTarget', Math.min(14, Math.max(1, Math.round(v))))}
      />
      <Confirm
        open={!!del} onClose={() => setDel(null)} title="Remove this goal?" text="Your workouts and history stay as they are." action="Remove goal"
        onConfirm={() => { if (del) void setSetting('goals', s.goals.filter((g) => g.id !== del.id)) }}
      />
    </Screen>
  )
}

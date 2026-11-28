import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'framer-motion'
import { db } from '../db/db'
import { addWater, logWeight, setSteps } from '../db/actions'
import { DAY, WEEKDAYS, dayKey, startOfDay, weekKeys } from '../logic/dates'
import { currentStreak } from '../logic/streak'
import { workoutsThisWeek } from '../logic/goals'
import { claimNewBadges } from '../db/queries'
import { Diet } from './Diet'
import { Goals } from './Goals'
import { Recovery, loadRecovery, verdict } from './Recovery'
import { estimateMinutes, nextDayIndex } from '../logic/nextDay'
import { fmtMl, fromDisplayWeight, lbToKg, toDisplayWeight, trimNum } from '../logic/units'
import { activeWorkout, startPlanDay } from '../db/workouts'
import type { Plan } from '../db/types'
import { setSetting, useSettings, type Settings } from '../state/settings'
import { nav } from '../state/nav'
import { Screen } from '../ui/Screen'
import { Btn, Card, Chip, IconBtn, Rise, Row, SectionTitle, Skeleton } from '../ui/basics'
import { Icon } from '../ui/Icon'
import { Ring } from '../ui/Ring'
import { AnimatedNumber } from '../ui/numbers'
import { KeypadSheet } from '../ui/Keypad'
import { Sheet } from '../ui/Sheet'
import { celebrate, toast } from '../ui/feedback'
import { bouncy, popItem, softSpring, staggerParent } from '../ui/motion'

type RingId = 'move' | 'workout' | 'steps' | 'water'
type LogKind = 'water' | 'weight' | 'steps'

/** Starts today's plan day (or returns to the workout already in progress). */
async function startToday(plan: Plan, dayIndex: number, stepKg: number): Promise<void> {
  if (!(await activeWorkout())) await startPlanDay(plan, dayIndex, stepKg)
  nav.go('workout')
}

async function loadToday() {
  const sod = startOfDay()
  const water = (await db.water.where('at').aboveOrEqual(sod).toArray()).filter((w) => !w.del).reduce((a, w) => a + w.ml, 0)
  const steps = (await db.steps.where('day').equals(dayKey()).first())?.steps ?? 0
  const all = (await db.workouts.where('startedAt').aboveOrEqual(sod - 400 * DAY).toArray()).filter((w) => !w.del && w.endedAt)
  const today = all.filter((w) => w.startedAt >= sod)
  const plan = (await db.plans.where('active').equals(1).toArray()).find((p) => !p.del)
  const lastWeight = (await db.body.orderBy('at').reverse().filter((b) => !b.del && b.weightKg != null).first())?.weightKg
  return {
    water,
    steps,
    kcal: today.reduce((a, w) => a + (w.kcal ?? 0), 0),
    minutes: Math.round(today.reduce((a, w) => a + ((w.endedAt ?? w.startedAt) - w.startedAt), 0) / 60000),
    trained: all.map((w) => dayKey(w.startedAt)),
    weekCount: workoutsThisWeek(all.map((w) => w.startedAt)),
    notices: await db.notices.orderBy('at').reverse().limit(30).toArray(),
    plan,
    nextDay: plan ? nextDayIndex(plan, all) : 0,
    lastWeight,
  }
}

export function Today() {
  const s = useSettings()
  const data = useLiveQuery(loadToday, [])
  const [detail, setDetail] = useState<RingId | null>(null)
  const [log, setLog] = useState<LogKind | null>(null)
  const [bell, setBell] = useState(false)
  const rec = useLiveQuery(loadRecovery, [])
  const finished = data?.trained.length ?? -1
  const waterToday = data?.water
  const waterGoal = s?.waterGoalMl

  // New badges are celebrated once, then listed under the bell.
  useEffect(() => {
    if (finished < 0 || waterGoal == null) return
    void claimNewBadges(waterGoal).then((fresh) => {
      if (fresh.length === 0) return
      celebrate()
      toast(fresh[0].emoji, fresh.length === 1 ? `New badge: ${fresh[0].title}` : `${fresh.length} new badges!`)
    })
  }, [finished, waterGoal, waterToday])

  const closeBell = () => {
    setBell(false)
    void db.notices.where('id').above(0).modify({ read: 1 })
  }

  const date = new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  const header = {
    left: <motion.span className="date-pill" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }}>{date}</motion.span>,
    right: (
      <>
        <IconBtn
          label={s?.hideNumbers ? 'Show numbers' : 'Hide numbers'}
          onClick={() => s && setSetting('hideNumbers', !s.hideNumbers)}
        >
          <Icon name={s?.hideNumbers ? 'eyeOff' : 'eye'} size={20} />
        </IconBtn>
        <IconBtn label="Notifications" badge={data?.notices.filter((n) => !n.read).length || undefined} onClick={() => setBell(true)}><Icon name="bell" size={20} /></IconBtn>
      </>
    ),
  }

  if (!s || !data) {
    return (
      <Screen title="Today" {...header}>
        <div className="stack">
          <Skeleton h={190} r={28} /><Skeleton h={150} r={20} /><Skeleton h={120} r={20} />
        </div>
      </Screen>
    )
  }

  const rings: { id: RingId; label: string; emoji: string; color: string; value: number; goal: number; unit: string }[] = [
    { id: 'move', label: 'Move', emoji: '🔥', color: 'var(--red)', value: data.kcal, goal: s.moveGoalKcal, unit: 'kcal' },
    { id: 'workout', label: 'Workout', emoji: '🏋️', color: 'var(--green)', value: data.minutes, goal: s.workoutGoalMin, unit: 'min' },
    { id: 'steps', label: 'Steps', emoji: '👣', color: 'var(--blue)', value: data.steps, goal: s.stepsGoal, unit: 'steps' },
    { id: 'water', label: 'Water', emoji: '💧', color: 'var(--teal)', value: data.water, goal: s.waterGoalMl, unit: 'ml' },
  ]
  const hide = s.hideNumbers
  const week = weekKeys()
  const trained = new Set(data.trained)
  const todayKey = dayKey()
  const streak = currentStreak(trained, todayKey)
  const weekCount = data.weekCount
  const day = data.plan?.days[data.nextDay]
  const active = rings.find((r) => r.id === detail)

  const submit = async (kind: LogKind, v: number) => {
    if (kind === 'water') {
      await addWater(v)
      const reached = data.water < s.waterGoalMl && data.water + v >= s.waterGoalMl
      if (reached) { celebrate(); toast('🎉', 'Water goal reached!') } else toast('💧', `+${fmtMl(v)} water`)
    } else if (kind === 'weight') {
      await logWeight(fromDisplayWeight(v, s.weightUnit))
      toast('⚖️', `${trimNum(v)} ${s.weightUnit} logged`)
    } else {
      await setSteps(Math.round(v))
      if (data.steps < s.stepsGoal && v >= s.stepsGoal) { celebrate(); toast('🎉', 'Step goal reached!') } else toast('👣', `${Math.round(v).toLocaleString()} steps today`)
    }
  }

  return (
    <Screen title="Today" {...header}>
      <div className="grid">
        <Card hero glassy className="span2">
          <div className="rings-row">
            {rings.map((r) => (
              <motion.button
                key={r.id} type="button" className="ring-cell" variants={popItem}
                whileTap={{ scale: 0.92 }} whileHover={{ y: -3 }}
                aria-label={`${r.label}: ${r.value} of ${r.goal} ${r.unit}`}
                onClick={() => setDetail(r.id)}
              >
                <Ring value={r.value / r.goal} color={r.color} size={66} stroke={8}>
                  <span aria-hidden="true" style={{ fontSize: 22 }}>{r.emoji}</span>
                </Ring>
                <span className="ring-val">{hide ? '•••' : <AnimatedNumber value={r.value} />}</span>
                <span className="ring-lbl">{r.label}</span>
              </motion.button>
            ))}
          </div>
        </Card>

        <Card>
          <div className="row-h between" style={{ marginBottom: 6 }}>
            <span className="tag">Today's plan</span>
            {day && <span className="sub">Day {data.nextDay + 1} of {data.plan!.days.length}</span>}
          </div>
          {day ? (
            <>
              <h2 className="title">{data.plan!.emoji} {day.name}</h2>
              <p className="sub" style={{ margin: '4px 0 16px' }}>
                {day.items.length} exercises · ~{estimateMinutes(day)} min
              </p>
              <Btn variant="primary" block onClick={() => void startToday(data.plan!, data.nextDay, s.weightUnit === 'lb' ? lbToKg(5) : 2.5)}>
                <Icon name="play" size={18} stroke={2.2} /> Start
              </Btn>
            </>
          ) : (
            <>
              <h2 className="title">No plan yet</h2>
              <p className="sub" style={{ margin: '4px 0 16px' }}>Pick a template and you're set in one tap.</p>
              <Btn variant="primary" block onClick={() => nav.go('plans')}>Pick a plan</Btn>
            </>
          )}
        </Card>

        <Card onClick={() => nav.push(() => <Goals />)} role="button" tabIndex={0} aria-label="Open goals">
          <div className="row-h" style={{ marginBottom: 14 }}>
            <motion.span
              aria-hidden="true" style={{ fontSize: 34, lineHeight: 1, display: 'inline-block', transformOrigin: '50% 90%' }}
              animate={streak ? { scale: [1, 1.12, 1], rotate: [0, -4, 4, 0] } : {}}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
            >
              🔥
            </motion.span>
            <div className="grow">
              <div className="title num">
                {streak ? <><AnimatedNumber value={streak} /> {streak === 1 ? 'day' : 'days'} in a row</> : 'Ready when you are'}
              </div>
              <div className="sub">{weekCount} of {s.weeklyTarget} workouts this week</div>
            </div>
          </div>
          <div className="prog" style={{ marginBottom: 14, background: 'none' }} aria-hidden="true">
            {Array.from({ length: s.weeklyTarget }, (_, i) => (
              <motion.i key={i} style={{ flex: 1, background: i < weekCount ? 'var(--orange)' : 'var(--card-2)' }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ ...softSpring, delay: i * 0.05 }} />
            ))}
          </div>
          <motion.div className="dots" variants={staggerParent}>
            {week.map((k, i) => (
              <div key={k} className="dot-day">
                <motion.span
                  className={`dot ${trained.has(k) ? 'on' : ''} ${k === todayKey ? 'today' : ''}`}
                  variants={popItem} aria-label={`${k}${trained.has(k) ? ', trained' : ''}`}
                >
                  {trained.has(k) && <Icon name="check" size={16} stroke={3} />}
                </motion.span>
                {WEEKDAYS[i]}
              </div>
            ))}
          </motion.div>
        </Card>
      </div>

      {rec && rec.trained && (
        <Rise className="hint teal" style={{ marginTop: 14, cursor: 'pointer' }} role="button" tabIndex={0} onClick={() => nav.push(() => <Recovery />)}>
          🔋 Recovery {rec.overall} — {verdict(rec.overall).title.toLowerCase()}
          {rec.plan && rec.best && rec.best.index !== rec.next ? `. ${rec.plan.days[rec.best.index].name} is fresher today` : ''}
        </Rise>
      )}

      <SectionTitle>Quick log</SectionTitle>
      <Rise className="chips">
        <Chip onClick={() => setLog('water')}>💧 Water</Chip>
        <Chip onClick={() => setLog('weight')}>⚖️ Weight</Chip>
        <Chip onClick={() => setLog('steps')}>👣 Steps</Chip>
        <Chip onClick={() => nav.push(() => <Diet />)}>🍽 Food</Chip>
      </Rise>

      <KeypadSheet
        open={log === 'water'} onClose={() => setLog(null)} title="Add water" unit="ml" decimals={0}
        initial={s.glassMl}
        presets={[{ label: `+ ${s.glassMl} ml`, value: s.glassMl }, { label: '+ 500 ml', value: 500 }, { label: '+ 750 ml', value: 750 }]}
        hint={`${fmtMl(data.water)} of ${fmtMl(s.waterGoalMl)} today`}
        onSubmit={(v) => submit('water', v)}
      />
      <KeypadSheet
        open={log === 'weight'} onClose={() => setLog(null)} title="Body weight" unit={s.weightUnit} decimals={1}
        initial={data.lastWeight != null ? Number(trimNum(toDisplayWeight(data.lastWeight, s.weightUnit))) : undefined}
        hint={data.lastWeight != null ? 'Last time shown — type to change' : 'Log your first weight'}
        onSubmit={(v) => submit('weight', v)}
      />
      <KeypadSheet
        open={log === 'steps'} onClose={() => setLog(null)} title="Steps today" unit="steps" decimals={0}
        initial={data.steps || undefined} hint={`Goal ${s.stepsGoal.toLocaleString()}`}
        onSubmit={(v) => submit('steps', v)}
      />

      <Sheet open={!!active} onClose={() => setDetail(null)} title={active?.label ?? ''}>
        {active && <RingDetail ring={active} hide={hide} onLog={(k) => { setDetail(null); setLog(k) }} />}
      </Sheet>

      <Sheet open={bell} onClose={closeBell} title="Notifications">
        {data.notices.length === 0 ? (
          <div className="empty" style={{ padding: '20px 20px 30px' }}>
            <motion.div className="empty-emoji" initial={{ rotate: -25, scale: 0.5 }} animate={{ rotate: [-25, 18, -10, 0], scale: 1 }} transition={bouncy}>🔔</motion.div>
            <h2 className="title">All quiet</h2>
            <p>New badges and records will show up here.</p>
          </div>
        ) : (
          <div className="list" style={{ background: 'var(--card-2)' }}>
            {data.notices.map((n) => (
              <Row key={n.id} emoji={n.emoji} title={n.text} sub={new Date(n.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} end={n.read ? undefined : <span className="tag">New</span>} />
            ))}
          </div>
        )}
      </Sheet>
    </Screen>
  )
}

function RingDetail({ ring, hide, onLog }: {
  ring: { id: RingId; label: string; emoji: string; color: string; value: number; goal: number; unit: string }
  hide: boolean
  onLog: (k: LogKind) => void
}) {
  const left = Math.max(0, ring.goal - ring.value)
  const hints: Record<RingId, string> = {
    move: 'Calories from your workouts today.',
    workout: 'Minutes you trained today.',
    steps: 'Log your steps, or connect Health later.',
    water: 'Small sips add up.',
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: '6px 0 4px' }}>
      <Ring value={ring.value / ring.goal} color={ring.color} size={190} stroke={16} label={ring.label}>
        <div>
          <div className="hero-num" style={{ fontSize: 44 }}>{hide ? '•••' : <AnimatedNumber value={ring.value} />}</div>
          <div className="sub">of {ring.goal.toLocaleString()} {ring.unit}</div>
        </div>
      </Ring>
      <p className="sub" style={{ textAlign: 'center' }}>
        {left > 0 ? `${left.toLocaleString()} ${ring.unit} to go. ` : 'Goal done — nice! 🎉 '}{hints[ring.id]}
      </p>
      {ring.id === 'water' && <Btn variant="primary" block onClick={() => onLog('water')}>💧 Add water</Btn>}
      {ring.id === 'steps' && <Btn variant="primary" block onClick={() => onLog('steps')}>👣 Log steps</Btn>}
      {(ring.id === 'move' || ring.id === 'workout') && <Btn variant="primary" block onClick={() => nav.go('workout')}>Start a workout</Btn>}
    </div>
  )
}

export type { Settings }

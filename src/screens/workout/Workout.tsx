import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AnimatePresence, motion } from 'framer-motion'
import { db } from '../../db/db'
import { seedId } from '../../db/seed/exercises'
import type { Exercise, SetRow, Workout as WorkoutRow } from '../../db/types'
import {
  activeWorkout, addExercise, addSet, addWarmups, completeSet, discardWorkout, finishWorkout, lastSetsFor, live,
  removeExercise, removeSet, repeatWorkout, startPlanDay, startWorkout, swapExercise, toggleClock, uncompleteSet, updateSet,
} from '../../db/workouts'
import { estimateMinutes, nextDayIndex } from '../../logic/nextDay'
import { PLATES, platesPerSide, warmupSets } from '../../logic/plates'
import { epley1RM } from '../../logic/pr'
import { clockUsed, volumeKg, workoutElapsedMs } from '../../logic/workoutMath'
import { cleanGroups, groupOf, supersetNext, toggleLink } from '../../logic/superset'
import { exportWorkoutToHealth, takeSetDone, watchSteps, type StepReading } from '../../platform/bridge'
import { renderShareCard, shareImage } from '../../platform/share'
import {
  fmtDistance, fmtDuration, fromDisplayDistance, fromDisplayWeight, lbToKg, toDisplayDistance, toDisplayWeight, trimNum,
} from '../../logic/units'
import { rest, useNow } from '../../state/rest'
import { nav } from '../../state/nav'
import { useSettings, type Settings } from '../../state/settings'
import { Screen } from '../../ui/Screen'
import { Btn, Card, Chip, Empty, IconBtn, Label, List, Rise, Row, Segmented, Skeleton } from '../../ui/basics'
import { Icon } from '../../ui/Icon'
import { KeypadSheet } from '../../ui/Keypad'
import { Roll } from '../../ui/numbers'
import { Confirm, Sheet } from '../../ui/Sheet'
import { celebrate, toast } from '../../ui/feedback'
import { bouncy, haptic, popItem, softSpring, spring, staggerParent } from '../../ui/motion'
import { ExercisePicker } from './ExercisePicker'
import { ExerciseThumb } from '../../ui/ExerciseDemo'
import { ExerciseIcon } from '../../ui/ExerciseAnim'
import { WorkoutDetail } from '../History'

type Mode = 'reps' | 'time' | 'cardio'
/** Exercises where the phone's step counter is useful. */
const STEP_EXERCISES = new Set(['Walking', 'Incline Walk', 'Running', 'Treadmill Run', 'Hiking', 'Sprints'])
export const modeOf = (s: SetRow): Mode => (s.meters != null ? 'cardio' : s.seconds != null ? 'time' : 'reps')
const stepKgOf = (s: Settings) => (s.weightUnit === 'lb' ? lbToKg(5) : 2.5)

export function setText(x: SetRow, s: Settings): string {
  const m = modeOf(x)
  if (m === 'cardio') return fmtDuration(x.seconds ?? 0) + (x.meters ? ` · ${fmtDistance(x.meters, s.distanceUnit)}` : '')
  if (m === 'time') return fmtDuration(x.seconds ?? 0)
  return (x.kg ?? 0) > 0 ? `${trimNum(toDisplayWeight(x.kg!, s.weightUnit), 2)} × ${x.reps ?? 0}` : `${x.reps ?? 0} reps`
}

interface SummaryView {
  workoutId: number
  name: string
  seconds: number
  volumeKg: number
  sets: number
  kcal: number
  prs: { emoji: string; name: string; text: string }[]
}

export function Workout() {
  const s = useSettings()
  const w = useLiveQuery(() => activeWorkout().then((x) => x ?? null), [])
  const [summary, setSummary] = useState<SummaryView | null>(null)
  const [note, setNote] = useState('')

  const share = async () => {
    if (!summary || !s) return
    try {
      const blob = await renderShareCard({
        title: summary.name,
        date: new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
        stats: [
          { label: 'Duration', value: fmtDuration(summary.seconds) },
          { label: 'Volume', value: `${Math.round(toDisplayWeight(summary.volumeKg, s.weightUnit)).toLocaleString()} ${s.weightUnit}` },
          { label: 'Sets', value: String(summary.sets) },
          { label: 'Burned', value: `${summary.kcal} kcal` },
        ],
        prs: summary.prs.map((p) => `${p.name} — ${p.text}`),
      })
      const how = await shareImage(blob, 'fit-note-workout.png', `${summary.name} done 💪`)
      if (how === 'saved') toast('🖼️', 'Image saved')
    } catch { toast('⚠️', "Couldn't make the image") }
  }

  const closeSummary = () => {
    if (summary && note.trim()) void db.workouts.update(summary.workoutId, { notes: note.trim(), mt: Date.now() })
    setSummary(null)
    setNote('')
    nav.go('today')
  }

  return (
    <>
      {!s || w === undefined ? (
        <Screen title="Workout"><div className="stack"><Skeleton h={90} r={20} /><Skeleton h={300} r={28} /></div></Screen>
      ) : w ? (
        <Live key={w.id} w={w} s={s} onFinished={setSummary} />
      ) : (
        <StartScreen s={s} />
      )}

      <Sheet open={!!summary} onClose={closeSummary} title="Workout done" full>
        {summary && s && (
          <>
            <div style={{ textAlign: 'center', padding: '4px 0 16px' }}>
              <motion.div style={{ fontSize: 60, lineHeight: 1.1 }} initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={bouncy}>🎉</motion.div>
              <h2 className="title" style={{ marginTop: 6 }}>Nice work!</h2>
              <p className="sub">{summary.name} · {new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
            </div>
            <motion.div className="stats" variants={staggerParent}>
              <motion.div className="stat" variants={popItem}><b>{fmtDuration(summary.seconds)}</b><span>⏱ Duration</span></motion.div>
              <motion.div className="stat" variants={popItem}><b>{Math.round(toDisplayWeight(summary.volumeKg, s.weightUnit)).toLocaleString()} {s.weightUnit}</b><span>🏋️ Volume</span></motion.div>
              <motion.div className="stat" variants={popItem}><b>{summary.sets}</b><span>✅ Sets</span></motion.div>
              <motion.div className="stat" variants={popItem}><b>{summary.kcal} kcal</b><span>🔥 Burned (estimate)</span></motion.div>
            </motion.div>
            {summary.prs.length > 0 && (
              <>
                <div className="label" style={{ margin: '18px 4px 8px' }}>New records</div>
                <div className="list" style={{ background: 'var(--card-2)' }}>
                  {summary.prs.map((p, i) => (
                    <Row key={i} emoji={p.emoji} title={p.name} sub={p.text} end={<span className="tag" style={{ ['--c' as string]: 'var(--purple)' }}>PR</span>} />
                  ))}
                </div>
              </>
            )}
            <textarea className="note" style={{ marginTop: 14 }} placeholder="📝 Add a note…" aria-label="Workout note" value={note} onChange={(e) => setNote(e.target.value)} />
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <Btn style={{ flex: 1 }} onClick={() => void share()}>Share</Btn>
              <Btn variant="primary" style={{ flex: 2 }} onClick={closeSummary}>Done</Btn>
            </div>
          </>
        )}
      </Sheet>
    </>
  )
}

// ---------------------------------------------------------------- Start

const CARDIO: [string, string][] = [['🏃 Run', 'Running'], ['🚶 Walk', 'Walking'], ['🚴 Cycle', 'Cycling'], ['🚣 Row', 'Rowing Machine'], ['🏊 Swim', 'Swimming']]

function Opt({ emoji, title, sub, main, onClick }: { emoji: string; title: string; sub: string; main?: boolean; onClick: () => void }) {
  return (
    <motion.button
      type="button" className={`big-opt ${main ? 'main' : ''}`} variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0, transition: softSpring } }}
      whileTap={{ scale: 0.97 }} whileHover={{ y: -2 }} onClick={onClick}
    >
      <span aria-hidden="true">{emoji}</span>
      <span className="grow">{title}<small>{sub}</small></span>
      <Icon name="chevron" size={18} stroke={2.4} />
    </motion.button>
  )
}

function StartScreen({ s }: { s: Settings }) {
  const data = useLiveQuery(async () => {
    const plan = live(await db.plans.where('active').equals(1).toArray())[0]
    const finished = live(await db.workouts.orderBy('startedAt').reverse().limit(300).toArray()).filter((w) => w.endedAt)
    return { plan, nextDay: plan ? nextDayIndex(plan, finished) : 0, recent: finished.slice(0, 5) }
  }, [])
  const step = stepKgOf(s)
  const go = (p: Promise<unknown>) => { haptic('success'); void p }
  const day = data?.plan?.days[data.nextDay]
  const last = data?.recent[0]

  return (
    <Screen title="Workout">
      {!data ? <Skeleton h={220} r={20} /> : (
        <>
          <div className="stack" style={{ gap: 10 }}>
            {day && data.plan && (
              <Opt main emoji="▶" title={day.name} sub={`Next in ${data.plan.name} · ~${estimateMinutes(day)} min`} onClick={() => go(startPlanDay(data.plan!, data.nextDay, step))} />
            )}
            {last && <Opt emoji="🔁" title="Repeat last workout" sub={`${last.name} · ${new Date(last.startedAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`} onClick={() => go(repeatWorkout(last, step))} />}
            <Opt main={!day} emoji="✨" title="Empty workout" sub="Add exercises as you go" onClick={() => go(startWorkout({ name: 'Workout', items: [] }))} />
            {!data.plan && <Opt emoji="🗓️" title="Pick a plan" sub="Push/Pull/Legs, Full body, 5×5…" onClick={() => nav.go('plans')} />}
          </div>

          <Label>Cardio</Label>
          <Rise className="chips">
            {CARDIO.map(([label, name]) => (
              <Chip key={name} onClick={() => go(startWorkout({ name, items: [{ exerciseId: seedId(name), sets: 1, reps: 0, rest: 0 }] }))}>{label}</Chip>
            ))}
          </Rise>

          {data.recent.length > 0 && (
            <>
              <Label>Recent</Label>
              <List>
                {data.recent.map((w) => (
                  <Row
                    key={w.id} emoji="✅" title={w.name} chevron onClick={() => nav.push(() => <WorkoutDetail id={w.id} />)}
                    sub={`${new Date(w.startedAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${Math.max(1, Math.round(((w.endedAt ?? w.startedAt) - w.startedAt) / 60000))} min${w.kcal ? ` · ${w.kcal} kcal` : ''}`}
                  />
                ))}
              </List>
            </>
          )}
        </>
      )}
    </Screen>
  )
}

// ---------------------------------------------------------------- Live workout

interface KP { title: string; unit: string; decimals: number; initial?: number; apply: (v: number) => void }

function Live({ w, s, onFinished }: { w: WorkoutRow; s: Settings; onFinished: (v: SummaryView | null) => void }) {
  const orderKey = w.order.join()
  const sets = useLiveQuery(() => db.sets.where('workoutId').equals(w.id).filter((x) => !x.del).sortBy('order'), [w.id])
  const exs = useLiveQuery(() => db.exercises.bulkGet(w.order), [orderKey])
  const prev = useLiveQuery(async () => {
    const m: Record<number, SetRow[]> = {}
    for (const id of w.order) m[id] = await lastSetsFor(id, db, w.id)
    return m
  }, [orderKey, w.id])
  const bodyKg = useLiveQuery(async () => (await db.body.orderBy('at').reverse().filter((b) => !b.del && b.weightKg != null).first())?.weightKg, [])
  const now = useNow(1000)

  const [curEx, setCurEx] = useState<number | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [picker, setPicker] = useState<'add' | 'swap' | null>(null)
  const [kp, setKp] = useState<KP | null>(null)
  const [tool, setTool] = useState<'plates' | 'note' | null>(null)
  const [confirm, setConfirm] = useState<'discard' | 'remove' | null>(null)
  const [busy, setBusy] = useState(false)
  const logRef = useRef<() => void>(() => {})
  const [walk, setWalk] = useState<StepReading | null>(null)
  const onFoot = (exs ?? []).some((e) => !!e && STEP_EXERCISES.has(e.name))
  const clockOn = w.clockStart != null

  // Count steps from the phone while the clock runs on a walk, run or hike.
  useEffect(() => {
    if (!onFoot || !clockOn) return
    return watchSteps(setWalk)
  }, [onFoot, clockOn])

  // "Set done" from a widget, the lock screen or a notification.
  useEffect(() => {
    const on = () => { if (takeSetDone()) logRef.current() }
    window.addEventListener('fit:set-done', on)
    // the tap may have opened the app: give the workout a moment to load, then apply it
    const late = setTimeout(on, 700)
    return () => { clearTimeout(late); window.removeEventListener('fit:set-done', on) }
  }, [])

  const byEx = useMemo(() => {
    const m = new Map<number, SetRow[]>()
    for (const x of sets ?? []) m.set(x.exerciseId, [...(m.get(x.exerciseId) ?? []), x])
    return m
  }, [sets])

  // An empty workout opens the picker straight away.
  useEffect(() => { if (w.order.length === 0) setPicker('add') }, [w.order.length])

  if (!sets || !exs) return <Screen title={w.name}><Skeleton h={320} r={28} /></Screen>

  const hasUndone = (id: number) => byEx.get(id)?.some((x) => !x.done) ?? false
  const cur = curEx != null && w.order.includes(curEx) ? curEx : w.order.find(hasUndone) ?? w.order[0] ?? null
  const ex = exs.find((e): e is Exercise => e?.id === cur)
  const exSets = cur != null ? byEx.get(cur) ?? [] : []
  const curSet = exSets.find((x) => x.id === sel && !x.done) ?? exSets.find((x) => !x.done) ?? null
  const work = sets.filter((x) => !x.warm)
  const doneN = work.filter((x) => x.done).length
  const vol = volumeKg(sets)
  const unit = s.weightUnit
  const mode = curSet ? modeOf(curSet) : 'reps'
  const rest_ = cur != null ? w.rests?.[cur] ?? s.restSeconds : s.restSeconds
  const prevSets = cur != null ? (prev?.[cur] ?? []).filter((x) => !x.warm) : []
  const idx = curSet ? exSets.filter((x) => !x.warm).findIndex((x) => x.id === curSet.id) : -1
  const prevSet = idx >= 0 ? prevSets[idx] ?? prevSets[prevSets.length - 1] : undefined

  const patch = (p: Partial<SetRow>) => { if (curSet) { haptic(); void updateSet(curSet.id, p) } }
  /** Changing the weight also changes the remaining sets that had the same weight. */
  const setKg = (kg: number) => {
    if (!curSet) return
    haptic()
    const same = exSets.filter((x) => !x.done && !x.warm === !curSet.warm && x.order >= curSet.order && (x.kg ?? 0) === (curSet.kg ?? 0))
    for (const x of same) void updateSet(x.id, { kg })
  }
  const dispW = (kg: number) => Number(trimNum(toDisplayWeight(kg, unit), 2))
  const wStep = unit === 'lb' ? 5 : 2.5

  const log = async () => {
    if (!curSet || !ex || cur == null || busy) return
    setBusy(true)
    try {
      const pr = await completeSet(curSet)
      if (pr) { celebrate(); toast('🏆', `New PR on ${ex.name} 💪`) } else haptic('success')
      // Inside a superset: go straight to the next exercise, rest only after the round.
      const link = supersetNext(w.order, w.supersets, cur, (id) => (id === cur ? exSets.some((x) => !x.done && x.id !== curSet.id) : hasUndone(id)))
      if (s.autoRest && mode !== 'cardio' && rest_ > 0 && link.rest) rest.start(rest_)
      setSel(null)
      if (link.next != null) setCurEx(link.next)
      else if (!exSets.some((x) => !x.done && x.id !== curSet.id)) {
        const next = w.order.find((id) => id !== cur && hasUndone(id))
        if (next != null) setCurEx(next)
        else { setCurEx(cur); toast('✅', 'All sets done — finish when ready') }
      }
    } finally { setBusy(false) }
  }

  logRef.current = () => void log()

  const linked = cur != null ? groupOf(w.order, w.supersets, cur) : []
  const link = () => {
    if (cur == null) return
    const next = cleanGroups(w.order, toggleLink(w.order, w.supersets, cur))
    void db.workouts.update(w.id, { supersets: next, mt: Date.now() })
    toast('🔗', next[cur] != null ? 'Linked with the next exercise' : 'Superset removed')
  }

  const finish = async () => {
    haptic('success')
    rest.stop()
    const sum = await finishWorkout(w, bodyKg)
    if (!sum) { toast('👋', 'Nothing logged — workout discarded'); return }
    exportWorkoutToHealth({ start: w.startedAt, end: Date.now(), kcal: sum.kcal, name: w.name, cardio: exs.every((e) => e?.kind === 'cardio') })
    celebrate()
    const byId = new Map(exs.filter((e): e is Exercise => !!e).map((e) => [e.id, e]))
    onFinished({
      ...sum,
      prs: sum.prs.map(({ exerciseId, set }) => {
        const e = byId.get(exerciseId)
        const rm = (set.kg ?? 0) > 0 && (set.reps ?? 0) > 1 ? ` · est. 1RM ${trimNum(toDisplayWeight(epley1RM(set.kg!, set.reps!), unit))} ${unit}` : ''
        return { emoji: e?.emoji ?? '🏋️', name: e?.name ?? 'Exercise', text: setText(set, s) + rm }
      }),
    })
  }

  const header = {
    right: <IconBtn label="Discard workout" onClick={() => setConfirm('discard')}><Icon name="trash" size={19} /></IconBtn>,
  }

  return (
    <Screen title={w.name} {...header}>
      <div className="timer-bar">
        <div>
          <div className="hero-num" style={{ fontSize: 40, opacity: w.clockStart != null ? 1 : 0.55 }}><Roll value={fmtDuration(workoutElapsedMs(w, now) / 1000)} /></div>
          <div className="sub">
            {doneN} of {work.length} sets{vol > 0 ? ` · ${Math.round(toDisplayWeight(vol, unit)).toLocaleString()} ${unit} lifted` : ''}
          </div>
        </div>
        <div className="row-h" style={{ gap: 8 }}>
          <Btn sm style={{ height: 44, padding: '0 16px' }} aria-label={w.clockStart != null ? 'Pause the clock' : 'Start the clock'} onClick={() => void toggleClock(w)}>
            {w.clockStart != null ? '⏸ Pause' : clockUsed(w) ? '▶ Resume' : '▶ Start'}
          </Btn>
          <Btn variant="primary" sm style={{ height: 44, padding: '0 20px' }} onClick={() => void finish()}>Finish</Btn>
        </div>
      </div>
      <div className="prog" role="progressbar" aria-label="Workout progress" aria-valuemin={0} aria-valuemax={work.length} aria-valuenow={doneN}>
        <motion.i animate={{ width: `${work.length ? (doneN / work.length) * 100 : 0}%` }} transition={softSpring} />
      </div>

      {!ex || cur == null ? (
        <Card glassy hero style={{ marginTop: 14 }}>
          <Empty emoji="✨" title="Add your first exercise" text="Search 170+ exercises or pick a recent one." action="Add exercise" onAction={() => setPicker('add')} />
        </Card>
      ) : (
        <>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={cur} className="card hero" style={{ marginTop: 14 }}
              initial={{ opacity: 0, x: 40, scale: 0.97 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: -40, scale: 0.97 }}
              transition={softSpring}
            >
              <div className="ex-head">
                <ExerciseThumb id={ex.id} name={ex.name} emoji={ex.emoji} />
                <div className="grow">
                  <div className="ex-name">{ex.name}</div>
                  <div className="sub">
                    {curSet
                      ? `${curSet.warm ? 'Warm-up' : `Set ${idx + 1} of ${exSets.filter((x) => !x.warm).length}`}${prevSet ? ` · last time ${setText(prevSet, s)}` : ''}`
                      : 'All sets done ✅'}
                  </div>
                </div>
              </div>

              {curSet ? (
                <>
                  {mode === 'reps' && (
                    <>
                      <Stepper
                        label="Weight" value={(curSet.kg ?? 0) > 0 ? String(dispW(curSet.kg!)) : ex.kind === 'bodyweight' ? 'BW' : '0'} unit={(curSet.kg ?? 0) > 0 || ex.kind !== 'bodyweight' ? unit : ''}
                        onMinus={() => setKg(fromDisplayWeight(Math.max(0, dispW(curSet.kg ?? 0) - wStep), unit))}
                        onPlus={() => setKg(fromDisplayWeight(dispW(curSet.kg ?? 0) + wStep, unit))}
                        onTap={() => setKp({ title: 'Weight', unit, decimals: 2, initial: (curSet.kg ?? 0) > 0 ? dispW(curSet.kg!) : undefined, apply: (v) => setKg(fromDisplayWeight(v, unit)) })}
                      />
                      <Stepper
                        label="Reps" value={String(curSet.reps ?? 0)} unit=""
                        onMinus={() => patch({ reps: Math.max(1, (curSet.reps ?? 1) - 1) })}
                        onPlus={() => patch({ reps: (curSet.reps ?? 0) + 1 })}
                        onTap={() => setKp({ title: 'Reps', unit: 'reps', decimals: 0, initial: curSet.reps, apply: (v) => patch({ reps: Math.round(v) }) })}
                      />
                    </>
                  )}
                  {mode === 'time' && (
                    <Stepper
                      label="Time" value={fmtDuration(curSet.seconds ?? 0)} unit=""
                      onMinus={() => patch({ seconds: Math.max(5, (curSet.seconds ?? 0) - 5) })}
                      onPlus={() => patch({ seconds: (curSet.seconds ?? 0) + 5 })}
                      onTap={() => setKp({ title: 'Seconds', unit: 'sec', decimals: 0, initial: curSet.seconds, apply: (v) => patch({ seconds: Math.round(v) }) })}
                    />
                  )}
                  {mode === 'cardio' && (
                    <>
                      <Stepper
                        label="Time" value={String(Math.round((curSet.seconds ?? 0) / 60))} unit="min"
                        onMinus={() => patch({ seconds: Math.max(60, (curSet.seconds ?? 0) - 60) })}
                        onPlus={() => patch({ seconds: (curSet.seconds ?? 0) + 60 })}
                        onTap={() => setKp({ title: 'Minutes', unit: 'min', decimals: 0, initial: Math.round((curSet.seconds ?? 0) / 60) || undefined, apply: (v) => patch({ seconds: Math.round(v * 60) }) })}
                      />
                      <Stepper
                        label="Distance" value={trimNum(toDisplayDistance(curSet.meters ?? 0, s.distanceUnit), 2)} unit={s.distanceUnit}
                        onMinus={() => patch({ meters: Math.max(0, fromDisplayDistance(toDisplayDistance(curSet.meters ?? 0, s.distanceUnit) - 0.5, s.distanceUnit)) })}
                        onPlus={() => patch({ meters: fromDisplayDistance(toDisplayDistance(curSet.meters ?? 0, s.distanceUnit) + 0.5, s.distanceUnit) })}
                        onTap={() => setKp({ title: 'Distance', unit: s.distanceUnit, decimals: 2, initial: curSet.meters ? Number(trimNum(toDisplayDistance(curSet.meters, s.distanceUnit), 2)) : undefined, apply: (v) => patch({ meters: fromDisplayDistance(v, s.distanceUnit) }) })}
                      />
                    </>
                  )}

                  {mode === 'reps' && (
                    <div className="chips" style={{ margin: '6px -18px 0', padding: '2px 18px' }} aria-label="Quick picks">
                      {prevSet && (prevSet.reps ?? 0) > 0 && (
                        <Chip color="var(--teal)" onClick={() => { setKg(prevSet.kg ?? 0); void updateSet(curSet.id, { reps: prevSet.reps }) }}>↺ Same as last</Chip>
                      )}
                      {[5, 6, 8, 10, 12, 15].map((n) => <Chip key={n} on={curSet.reps === n} onClick={() => patch({ reps: n })}>{n}</Chip>)}
                    </div>
                  )}
                  {mode === 'cardio' && walk && walk.steps > 0 && (
                    <div className="hint teal" style={{ margin: '8px 0 0' }}>
                      👣 {walk.steps.toLocaleString()} steps{walk.distanceM ? ` · ${fmtDistance(walk.distanceM, s.distanceUnit)}` : ''} counted by your phone
                      {walk.distanceM && !(curSet.meters ?? 0) ? <Btn sm style={{ marginLeft: 8 }} onClick={() => patch({ meters: Math.round(walk.distanceM!) })}>Use</Btn> : null}
                    </div>
                  )}
                  <div className="hint" style={{ margin: '8px 0 12px' }}>
                    {prevSet ? `🎯 Beat last time — ${setText(prevSet, s)}` : mode === 'reps' ? '🌱 First time — pick a weight you can control' : '🌱 First time — set your baseline'}
                  </div>
                  <Btn variant="primary" block disabled={busy} style={{ height: 60, fontSize: 19 }} onClick={() => void log()}>
                    <Icon name="check" size={24} stroke={2.8} /> Log set
                  </Btn>
                </>
              ) : (
                <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                  <Btn style={{ flex: 1 }} onClick={() => void addSet(w.id, cur)}>+ One more set</Btn>
                  {w.order.some((id) => id !== cur && hasUndone(id)) && (
                    <Btn variant="primary" style={{ flex: 1 }} onClick={() => setCurEx(w.order.find((id) => id !== cur && hasUndone(id)) ?? cur)}>Next exercise</Btn>
                  )}
                </div>
              )}

              <div className="setchips">
                {exSets.map((x, i) => {
                  const n = x.warm ? 'W' : String(exSets.slice(0, i + 1).filter((y) => !y.warm).length)
                  const isCur = x.id === curSet?.id
                  return (
                    <motion.button
                      key={x.id} type="button" layout
                      className={`sc ${x.done ? (x.isPR ? 'prc' : 'done') : isCur ? 'cur' : ''}`}
                      initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} whileTap={{ scale: 0.92 }} transition={spring}
                      aria-label={`Set ${n}: ${setText(x, s)}${x.done ? ', done. Tap to edit' : ''}`}
                      onClick={() => { haptic(); if (x.done) void uncompleteSet(x.id); setSel(x.id) }}
                    >
                      {n} · {setText(x, s)}{x.done ? (x.isPR ? ' · PR' : ' ✓') : ''}
                    </motion.button>
                  )
                })}
                <motion.button type="button" className="sc act" whileTap={{ scale: 0.92 }} transition={spring} onClick={() => { haptic(); void addSet(w.id, cur) }}>+ Set</motion.button>
                {exSets.length > 1 && !exSets[exSets.length - 1].done && (
                  <motion.button type="button" className="sc act" whileTap={{ scale: 0.92 }} transition={spring} aria-label="Remove last set" onClick={() => { haptic(); void removeSet(exSets[exSets.length - 1].id) }}>− Set</motion.button>
                )}
              </div>
            </motion.div>
          </AnimatePresence>

          <Rise className="tools">
            {mode === 'reps' && ex.equipment === 'barbell'
              ? <ToolBtn emoji="🧮" label="Plates" onClick={() => setTool('plates')} />
              : <ToolBtn emoji="⏱" label={fmtDuration(rest_)} onClick={() => setKp({ title: 'Rest time', unit: 'sec', decimals: 0, initial: rest_, apply: (v) => void db.workouts.update(w.id, { rests: { ...w.rests, [cur]: Math.round(v) }, mt: Date.now() }) })} />}
            <ToolBtn emoji="🔁" label="Swap" onClick={() => setPicker('swap')} />
            <ToolBtn emoji="📝" label={w.exNotes?.[cur] ? 'Note ✓' : 'Note'} onClick={() => setTool('note')} />
            {w.order.length > 1 && <ToolBtn emoji="🔗" label={linked.length > 1 ? 'Linked' : 'Superset'} onClick={link} />}
            <ToolBtn emoji="🗑️" label="Remove" onClick={() => setConfirm('remove')} />
          </Rise>

          <Label>{w.order.length > 1 ? 'Exercises' : 'More'}</Label>
          <List>
            {w.order.filter((id) => id !== cur).map((id) => {
              const e = exs.find((y) => y?.id === id)
              const mine = (byEx.get(id) ?? []).filter((x) => !x.warm)
              const d = mine.filter((x) => x.done).length
              if (!e) return null
              return (
                <Row
                  key={id} icon={<ExerciseIcon id={e.id} emoji={e.emoji} size={36} />} color="transparent" title={e.name} sub={`${linked.includes(id) && linked.length > 1 ? '🔗 Superset · ' : ''}${d} of ${mine.length} sets${mine[0] ? ` · ${setText(mine[0], s)}` : ''}`}
                  end={d === mine.length && d > 0 ? <span style={{ color: 'var(--green)' }}><Icon name="check" size={20} stroke={2.8} /></span> : undefined}
                  chevron onClick={() => { setCurEx(id); setSel(null) }}
                />
              )
            })}
            <Row emoji="➕" title="Add exercise" onClick={() => setPicker('add')} />
          </List>
        </>
      )}

      <ExercisePicker
        open={picker !== null} onClose={() => setPicker(null)} title={picker === 'swap' ? 'Swap exercise' : 'Add exercise'} exclude={w.order}
        onPick={(e) => {
          if (picker === 'swap' && cur != null) void swapExercise(w, cur, e.id)
          else void addExercise(w, e.id, s.restSeconds)
          setCurEx(e.id)
          setSel(null)
        }}
      />

      <KeypadSheet
        open={!!kp} onClose={() => setKp(null)} title={kp?.title ?? ''} unit={kp?.unit ?? ''} decimals={kp?.decimals ?? 0}
        initial={kp?.initial} onSubmit={(v) => kp?.apply(v)}
      />

      {ex && cur != null && (
        <>
          <PlatesSheet
            open={tool === 'plates'} onClose={() => setTool(null)} target={dispW(curSet?.kg ?? exSets[exSets.length - 1]?.kg ?? 0)} unit={unit}
            canAdd={!exSets.some((x) => x.warm)}
            onAdd={(list) => { void addWarmups(w.id, cur, list.map((l) => ({ kg: fromDisplayWeight(l.weight, unit), reps: l.reps }))); toast('🔥', 'Warm-up sets added') }}
          />
          <Sheet open={tool === 'note'} onClose={() => setTool(null)} title={`Note · ${ex.name}`}>
            <NoteEditor initial={w.exNotes?.[cur] ?? ''} onSave={(text) => { void db.workouts.update(w.id, { exNotes: { ...w.exNotes, [cur]: text }, mt: Date.now() }); setTool(null) }} />
          </Sheet>
        </>
      )}

      <Confirm
        open={confirm === 'discard'} onClose={() => setConfirm(null)} title="Discard workout?"
        text="Everything logged in this workout will be removed." action="Discard workout"
        onConfirm={() => { rest.stop(); void discardWorkout(w); toast('👋', 'Workout discarded') }}
      />
      <Confirm
        open={confirm === 'remove'} onClose={() => setConfirm(null)} title={`Remove ${ex?.name ?? 'exercise'}?`}
        text="Its sets in this workout will be removed." action="Remove exercise"
        onConfirm={() => { if (cur != null) { void removeExercise(w, cur); setCurEx(null); setSel(null) } }}
      />
    </Screen>
  )
}

export function Stepper({ label, value, unit, onMinus, onPlus, onTap }: { label: string; value: string; unit: string; onMinus: () => void; onPlus: () => void; onTap: () => void }) {
  return (
    <div className="stp">
      <label>{label}</label>
      <motion.button type="button" className="st-btn" aria-label={`Less ${label.toLowerCase()}`} whileTap={{ scale: 0.86 }} transition={spring} onClick={onMinus}>
        <Icon name="minus" size={24} stroke={2.4} />
      </motion.button>
      <motion.button type="button" className="val" aria-label={`${label} ${value} ${unit}. Tap to type`} whileTap={{ scale: 0.95 }} transition={spring} onClick={onTap}>
        <Roll value={value} />{unit && <small>{unit}</small>}
      </motion.button>
      <motion.button type="button" className="st-btn" aria-label={`More ${label.toLowerCase()}`} whileTap={{ scale: 0.86 }} transition={spring} onClick={onPlus}>
        <Icon name="plus" size={24} stroke={2.4} />
      </motion.button>
    </div>
  )
}

function ToolBtn({ emoji, label, onClick }: { emoji: string; label: string; onClick: () => void }) {
  return (
    <motion.button type="button" className="tool" whileTap={{ scale: 0.93 }} whileHover={{ y: -2 }} transition={spring} onClick={() => { haptic(); onClick() }}>
      <span aria-hidden="true">{emoji}</span>{label}
    </motion.button>
  )
}

function NoteEditor({ initial, onSave }: { initial: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(initial)
  return (
    <>
      <textarea className="note" autoFocus placeholder="Seat height, grip, how it felt…" aria-label="Exercise note" value={text} onChange={(e) => setText(e.target.value)} />
      <Btn variant="primary" block style={{ marginTop: 12 }} onClick={() => onSave(text.trim())}>Save note</Btn>
    </>
  )
}

const PLATE_LOOK: Record<number, [height: number, color: string]> = {
  25: [104, 'var(--red)'], 45: [104, 'var(--blue)'], 20: [96, 'var(--blue)'], 35: [92, 'var(--yellow)'], 15: [84, 'var(--yellow)'],
  10: [72, 'var(--green)'], 5: [58, '#f2f2f7'], 2.5: [46, '#8e8e93'], 1.25: [38, '#8e8e93'],
}

export function PlatesSheet({ open, onClose, target, unit, canAdd, onAdd }: {
  open: boolean
  onClose: () => void
  target: number
  unit: 'kg' | 'lb'
  canAdd: boolean
  onAdd: (list: { weight: number; reps: number }[]) => void
}) {
  const cfg = PLATES[unit]
  const [bar, setBar] = useState<number>(cfg.bars[0])
  const { side, rest: left } = platesPerSide(target, bar, cfg.plates)
  const warm = warmupSets(target, bar, cfg.step)
  return (
    <Sheet open={open} onClose={onClose} title="Plates & warm-up" full>
      <div style={{ textAlign: 'center' }}>
        <div className="hero-num">{trimNum(target, 2)} <span className="kp-unit">{unit}</span></div>
        <div className="sub" style={{ marginTop: 4 }}>
          {target <= bar ? 'Just the bar' : `Each side: ${side.join(' + ')} ${unit}`}{left > 0 ? ` · ${trimNum(left, 2)} ${unit} can't be loaded` : ''}
        </div>
      </div>
      <div className="barbell" aria-hidden="true">
        <i style={{ width: 44, height: 8, background: 'var(--card-3)' }} />
        <i style={{ width: 10, height: 26, background: '#8e8e93' }} />
        {side.map((p, i) => (
          <motion.i
            key={`${p}-${i}`} style={{ width: Math.max(8, 8 + p / 2.5), height: PLATE_LOOK[p]?.[0] ?? 50, background: PLATE_LOOK[p]?.[1] ?? '#8e8e93' }}
            initial={{ scaleY: 0, opacity: 0 }} animate={{ scaleY: 1, opacity: 1 }} transition={{ ...bouncy, delay: i * 0.06 }}
          />
        ))}
        <i style={{ width: 8, height: 22, background: 'var(--card-3)' }} />
        <i style={{ width: 60, height: 8, background: 'var(--card-3)' }} />
      </div>
      <div className="row-h between" style={{ marginBottom: 8 }}>
        <span className="sub">Bar</span>
        <div style={{ width: 220 }}>
          <Segmented label="Bar weight" value={String(bar)} onChange={(v) => setBar(Number(v))} options={cfg.bars.map((b) => ({ id: String(b), label: `${b} ${unit}` }))} />
        </div>
      </div>
      {warm.length > 0 && (
        <>
          <div className="label" style={{ margin: '16px 4px 8px' }}>Warm-up sets</div>
          <div className="list" style={{ background: 'var(--card-2)' }}>
            {warm.map((x, i) => {
              const p = platesPerSide(x.weight, bar, cfg.plates).side
              return <Row key={i} emoji={['1️⃣', '2️⃣', '3️⃣', '4️⃣'][i]} title={`${trimNum(x.weight, 2)} ${unit} × ${x.reps}`} sub={`${x.label}${p.length ? ` · ${p.join(' + ')} per side` : ''}`} />
            })}
          </div>
          {canAdd && <Btn variant="primary" block style={{ marginTop: 14 }} onClick={() => { onAdd(warm); onClose() }}>Add warm-up sets</Btn>}
        </>
      )}
    </Sheet>
  )
}

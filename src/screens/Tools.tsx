import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { INTERVAL_PRESETS, intervalState, percentTable, totalSeconds, type IntervalConfig } from '../logic/interval'
import { epley1RM } from '../logic/pr'
import { fmtDuration, trimNum } from '../logic/units'
import { softChime, useNow } from '../state/rest'
import { useSettings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Btn, Card, Chip, Label, List, Rise, Row } from '../ui/basics'
import { KeypadSheet } from '../ui/Keypad'
import { Roll } from '../ui/numbers'
import { Ring } from '../ui/Ring'
import { haptic, softSpring } from '../ui/motion'
import { timerStart, timerStop } from '../platform/bridge'
import { Stepper } from './workout/Workout'

export function OneRmCalc() {
  const s = useSettings()
  const [weight, setWeight] = useState(80)
  const [reps, setReps] = useState(5)
  const [kp, setKp] = useState(false)
  const unit = s?.weightUnit ?? 'kg'
  const step = unit === 'lb' ? 5 : 2.5
  const oneRm = epley1RM(weight, reps)
  return (
    <Screen title="1RM calculator" pushed>
      <Card hero glassy>
        <Stepper label="Weight" value={trimNum(weight, 2)} unit={unit} onMinus={() => setWeight(Math.max(step, weight - step))} onPlus={() => setWeight(weight + step)} onTap={() => setKp(true)} />
        <Stepper label="Reps" value={String(reps)} unit="" onMinus={() => setReps(Math.max(1, reps - 1))} onPlus={() => setReps(Math.min(30, reps + 1))} onTap={() => {}} />
        <div style={{ textAlign: 'center', marginTop: 14 }}>
          <div className="sub">Estimated one-rep max</div>
          <div className="hero-num"><Roll value={trimNum(oneRm, 1)} /> <span className="kp-unit">{unit}</span></div>
        </div>
      </Card>
      <Label>What to load</Label>
      <List>
        {percentTable(oneRm).map((r) => (
          <Row key={r.pct} title={<span className="num">{r.pct}%</span>} sub={r.reps === 1 ? 'About 1 rep' : `About ${r.reps} reps`} end={<b className="num" style={{ color: 'var(--text)' }}>{trimNum(Math.round(r.weight / step) * step, 2)} {unit}</b>} />
        ))}
      </List>
      <p className="sub" style={{ margin: '12px 18px 0' }}>An estimate (Epley formula). It is most accurate for sets of 10 reps or fewer.</p>
      <KeypadSheet open={kp} onClose={() => setKp(false)} title="Weight" unit={unit} decimals={2} initial={weight} onSubmit={setWeight} />
    </Screen>
  )
}

const PHASE = {
  prepare: { label: 'Get ready', color: 'var(--orange)' },
  work: { label: 'Go!', color: 'var(--red)' },
  rest: { label: 'Rest', color: 'var(--teal)' },
  done: { label: 'Done 🎉', color: 'var(--green)' },
} as const

export function IntervalTimer() {
  const [config, setConfig] = useState<IntervalConfig>(INTERVAL_PRESETS[0].config)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const running = startedAt !== null && pausedAt === null
  const now = useNow(200, running)
  const elapsed = startedAt === null ? 0 : ((pausedAt ?? now) - startedAt) / 1000
  const st = startedAt === null ? null : intervalState(config, elapsed)
  const last = useRef('')
  const lastShown = useRef('')

  // Chime and buzz on every phase change.
  useEffect(() => {
    if (!st) { last.current = ''; lastShown.current = ''; return }
    const key = `${st.phase}-${st.round}`
    if (last.current && last.current !== key) { softChime(); haptic('success') }
    // the timer outside the app follows phase changes and pause / resume
    const shown = `${key}-${pausedAt === null ? 'run' : 'hold'}`
    if (lastShown.current !== shown) {
      lastShown.current = shown
      if (st.phase === 'done') timerStop('interval')
      else {
        const len = st.phase === 'prepare' ? config.prepare : st.phase === 'work' ? config.work : config.rest
        timerStart({
          id: 'interval', mode: 'down', title: PHASE[st.phase].label, emoji: st.phase === 'rest' ? '😮‍💨' : '⚡',
          subtitle: st.round > 0 ? `Round ${st.round} of ${config.rounds}` : `${config.rounds} rounds`,
          color: st.phase === 'rest' ? '#64D2FF' : '#FF453A', endsAt: Date.now() + st.left * 1000, total: len,
          paused: pausedAt !== null, pausedText: pausedAt !== null ? fmtDuration(Math.ceil(st.left)) : undefined,
        })
      }
    }
    last.current = key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st, pausedAt])

  useEffect(() => () => timerStop('interval'), [])

  const set = (patch: Partial<IntervalConfig>) => { haptic(); setConfig({ ...config, ...patch }) }
  const stop = () => { setStartedAt(null); setPausedAt(null); timerStop('interval') }
  const toggle = () => {
    haptic()
    if (startedAt === null) { setStartedAt(Date.now()); setPausedAt(null) } else if (pausedAt === null) setPausedAt(Date.now())
    else { setStartedAt(startedAt + (Date.now() - pausedAt)); setPausedAt(null) }
  }

  return (
    <Screen title="Interval timer" pushed>
      {st ? (
        <Card hero glassy style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <motion.div key={st.phase} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={softSpring}>
            <Ring value={1 - st.progress} color={PHASE[st.phase].color} size={230} stroke={18} label="Interval">
              <div>
                <div className="title" style={{ color: PHASE[st.phase].color }}>{PHASE[st.phase].label}</div>
                <div className="hero-num" style={{ fontSize: 60 }}><Roll value={st.phase === 'done' ? '0:00' : fmtDuration(st.left)} /></div>
                <div className="sub">{st.round > 0 ? `Round ${st.round} of ${config.rounds}` : `${config.rounds} rounds`}</div>
              </div>
            </Ring>
          </motion.div>
          <div style={{ display: 'flex', gap: 10, width: '100%' }}>
            <Btn style={{ flex: 1 }} onClick={stop}>{st.phase === 'done' ? 'Close' : 'Stop'}</Btn>
            {st.phase !== 'done' && <Btn variant="primary" style={{ flex: 2 }} onClick={toggle}>{running ? 'Pause' : 'Resume'}</Btn>}
          </div>
        </Card>
      ) : (
        <>
          <Rise className="chips">
            {INTERVAL_PRESETS.map((p) => (
              <Chip key={p.id} on={JSON.stringify(p.config) === JSON.stringify(config)} onClick={() => setConfig(p.config)}>{p.emoji} {p.name}</Chip>
            ))}
          </Rise>
          <Card style={{ marginTop: 14 }}>
            <Stepper label="Work" value={fmtDuration(config.work)} unit="" onMinus={() => set({ work: Math.max(5, config.work - 5) })} onPlus={() => set({ work: Math.min(1800, config.work + 5) })} onTap={() => {}} />
            <Stepper label="Rest" value={fmtDuration(config.rest)} unit="" onMinus={() => set({ rest: Math.max(0, config.rest - 5) })} onPlus={() => set({ rest: Math.min(900, config.rest + 5) })} onTap={() => {}} />
            <Stepper label="Rounds" value={String(config.rounds)} unit="" onMinus={() => set({ rounds: Math.max(1, config.rounds - 1) })} onPlus={() => set({ rounds: Math.min(60, config.rounds + 1) })} onTap={() => {}} />
            <p className="sub" style={{ textAlign: 'center', margin: '8px 0 14px' }}>Total {fmtDuration(totalSeconds(config))} · {config.prepare} s to get ready</p>
            <Btn variant="primary" block onClick={toggle}>▶ Start</Btn>
          </Card>
          <p className="sub" style={{ margin: '12px 18px 0' }}>Keep this screen open while the timer runs. A soft chime marks each change.</p>
        </>
      )}
    </Screen>
  )
}

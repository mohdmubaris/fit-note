import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { db } from '../db/db'
import { logWeight } from '../db/actions'
import { fromDisplayWeight } from '../logic/units'
import { nav } from '../state/nav'
import type { Settings } from '../state/settings'
import { Btn, Chip } from '../ui/basics'
import { Icon } from '../ui/Icon'
import { toast } from '../ui/feedback'
import { accountRequired } from '../sync/auth'
import { bouncy, haptic, softSpring, spring } from '../ui/motion'

type Goal = Settings['goal']
type Exp = Settings['experience']

const GOALS: { id: Goal; emoji: string; title: string; sub: string; patch: Partial<Settings> }[] = [
  { id: 'muscle', emoji: '💪', title: 'Build muscle', sub: 'Lift heavier, grow stronger', patch: { workoutGoalMin: 60, moveGoalKcal: 400 } },
  { id: 'lose', emoji: '🔥', title: 'Lose fat', sub: 'Burn more, move daily', patch: { moveGoalKcal: 500, stepsGoal: 10000 } },
  { id: 'fit', emoji: '🏃', title: 'Get fitter', sub: 'Cardio, energy, health', patch: { workoutGoalMin: 30, stepsGoal: 9000 } },
  { id: 'strength', emoji: '🏋️', title: 'Get stronger', sub: 'Bigger lifts, new PRs', patch: { workoutGoalMin: 60, restSeconds: 150 } },
]
const LEVELS: { id: Exp; emoji: string; title: string; sub: string }[] = [
  { id: 'new', emoji: '🌱', title: 'New to this', sub: 'Show me the basics' },
  { id: 'some', emoji: '🙂', title: 'Some experience', sub: 'I know my way around' },
  { id: 'pro', emoji: '🦾', title: 'Experienced', sub: 'Just let me log' },
]
const STEPS = [
  { emoji: '🎯', title: "What's your goal?", sub: "We'll tune your rings. Change it any time." },
  { emoji: '⚖️', title: 'Your units', sub: 'Pick what your gym and scale use.' },
  { emoji: '🏅', title: 'Your experience', sub: 'So tips match where you are.' },
  { emoji: '🧍', title: 'About you', sub: 'For your BMI, calories and diet ideas. All optional.' },
]
const LAST = STEPS.length - 1
const CM_PER_IN = 2.54
const num = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : 0 }

export function Onboarding() {
  const [step, setStep] = useState(0)
  const [goal, setGoal] = useState<Goal>('muscle')
  const [weightUnit, setWeightUnit] = useState<Settings['weightUnit']>('kg')
  const [distanceUnit, setDistanceUnit] = useState<Settings['distanceUnit']>('km')
  const [experience, setExperience] = useState<Exp>('some')
  const [sex, setSex] = useState<Settings['sex']>(null)
  const [age, setAge] = useState('')
  const [height, setHeight] = useState('')
  const [weight, setWeight] = useState('')
  const imperial = weightUnit === 'lb'

  const finish = async (skipped: boolean) => {
    haptic('success')
    const values: Partial<Settings> = skipped ? {} : { goal, weightUnit, distanceUnit, experience, ...GOALS.find((g) => g.id === goal)!.patch }
    if (!skipped) {
      const a = Math.round(num(age))
      const cm = imperial ? num(height) * CM_PER_IN : num(height)
      if (sex) values.sex = sex
      if (a >= 10 && a <= 100) values.birthYear = new Date().getFullYear() - a
      if (cm >= 100 && cm <= 250) values.heightCm = Math.round(cm * 10) / 10
      const kg = fromDisplayWeight(num(weight), weightUnit)
      if (kg >= 25 && kg <= 400) await logWeight(kg)
    }
    await db.settings.bulkPut(Object.entries({ ...values, onboarded: true }).map(([key, value]) => ({ key, value })))
    if (!skipped) { nav.go('plans'); toast('🗓️', 'Pick a plan to get going') }
  }

  const field = (label: string, value: string, set: (v: string) => void, placeholder: string) => (
    <label style={{ flex: 1, minWidth: 0 }}>
      <span className="sub" style={{ display: 'block', margin: '0 4px 4px', fontSize: 12.5 }}>{label}</span>
      <input className="field" style={{ background: 'var(--card)' }} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} aria-label={label} />
    </label>
  )

  const head = STEPS[step]
  return (
    <div className="onb">
      <div className="steps" role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
        {STEPS.map((_, i) => <i key={i} className={i <= step ? 'on' : ''} />)}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} transition={softSpring} style={{ flex: 1 }}>
          <motion.div style={{ textAlign: 'center', fontSize: 64, lineHeight: 1 }} initial={{ scale: 0.4, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={bouncy} aria-hidden="true">{head.emoji}</motion.div>
          <h1 className="large-title" style={{ textAlign: 'center', padding: '12px 0 6px' }}>{head.title}</h1>
          <p className="sub" style={{ textAlign: 'center', marginBottom: 22, fontSize: 15 }}>{head.sub}</p>
          <div className="stack" style={{ gap: 10 }}>
            {step === 0 && GOALS.map((g) => <Opt key={g.id} on={goal === g.id} emoji={g.emoji} title={g.title} sub={g.sub} onClick={() => setGoal(g.id)} />)}
            {step === 1 && (
              <>
                <div className="label" style={{ margin: '0 4px' }}>Weight</div>
                <div className="opt-pair">
                  <Opt on={weightUnit === 'kg'} emoji="🏋️" title="kg" sub="Kilograms" onClick={() => setWeightUnit('kg')} />
                  <Opt on={weightUnit === 'lb'} emoji="🏋️" title="lb" sub="Pounds" onClick={() => setWeightUnit('lb')} />
                </div>
                <div className="label" style={{ margin: '10px 4px 0' }}>Distance</div>
                <div className="opt-pair">
                  <Opt on={distanceUnit === 'km'} emoji="🏃" title="km" sub="Kilometres" onClick={() => setDistanceUnit('km')} />
                  <Opt on={distanceUnit === 'mi'} emoji="🏃" title="mi" sub="Miles" onClick={() => setDistanceUnit('mi')} />
                </div>
              </>
            )}
            {step === 2 && LEVELS.map((l) => <Opt key={l.id} on={experience === l.id} emoji={l.emoji} title={l.title} sub={l.sub} onClick={() => setExperience(l.id)} />)}
            {step === 3 && (
              <>
                <div className="chips wrap" style={{ justifyContent: 'center' }}>
                  <Chip on={sex === 'male'} onClick={() => setSex('male')}>♂ Male</Chip>
                  <Chip on={sex === 'female'} onClick={() => setSex('female')}>♀ Female</Chip>
                  <Chip on={sex === null} onClick={() => setSex(null)}>Rather not say</Chip>
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                  {field('Age', age, setAge, 'years')}
                  {field(imperial ? 'Height (inches)' : 'Height (cm)', height, setHeight, imperial ? '69' : '175')}
                  {field(`Weight (${weightUnit})`, weight, setWeight, imperial ? '165' : '75')}
                </div>
                <p className="sub" style={{ textAlign: 'center', marginTop: 4 }}>Leave anything blank — you can add it later under More → Body stats.</p>
              </>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
      <div style={{ display: 'flex', gap: 10, marginTop: 22 }}>
        {step > 0 && <Btn style={{ width: 96 }} onClick={() => setStep(step - 1)}>Back</Btn>}
        <Btn variant="primary" style={{ flex: 1 }} onClick={() => (step < LAST ? setStep(step + 1) : void finish(false))}>{step < LAST ? 'Continue' : "Let's go"}</Btn>
      </div>
      <Btn block style={{ background: 'none', color: 'var(--text-2)', marginTop: 4 }} onClick={() => void finish(true)}>Skip for now</Btn>
      <p className="sub" style={{ textAlign: 'center', marginTop: 6, fontSize: 12.5 }}>{accountRequired() ? '🔒 Private: no ads, no tracking. Your data syncs only to your account.' : '🔒 No account needed. Everything stays on this device.'}</p>
    </div>
  )
}

function Opt({ on, emoji, title, sub, onClick }: { on: boolean; emoji: string; title: string; sub: string; onClick: () => void }) {
  return (
    <motion.button type="button" className={`opt ${on ? 'on' : ''}`} aria-pressed={on} whileTap={{ scale: 0.97 }} transition={spring} onClick={() => { haptic(); onClick() }}>
      <span aria-hidden="true">{emoji}</span>
      <span className="grow">{title}<small>{sub}</small></span>
      {on && <motion.span style={{ color: 'var(--accent)' }} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={bouncy}><Icon name="check" size={22} stroke={2.8} /></motion.span>}
    </motion.button>
  )
}

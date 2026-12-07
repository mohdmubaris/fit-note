import { useState } from 'react'
import { motion } from 'framer-motion'
import { logWeight } from '../db/actions'
import { ACTIVITY, bmiBand, weeksToGoal, type FitGoal } from '../logic/nutrition'
import { fmtMl, fromDisplayWeight, toDisplayWeight, trimNum } from '../logic/units'
import { nav } from '../state/nav'
import { setSetting } from '../state/settings'
import { useTargets } from '../state/targets'
import { Screen } from '../ui/Screen'
import { Btn, Card, Chip, Label, List, Rise, Row, SectionTitle, Skeleton } from '../ui/basics'
import { HBar } from '../ui/charts'
import { KeypadSheet } from '../ui/Keypad'
import { AnimatedNumber } from '../ui/numbers'
import { toast } from '../ui/feedback'
import { softSpring } from '../ui/motion'
import { Body } from './Body'
import { Diet } from './Diet'

const GOALS: { id: FitGoal; label: string }[] = [
  { id: 'lose', label: '🔥 Lose fat' }, { id: 'fit', label: '🏃 Stay fit' }, { id: 'muscle', label: '💪 Build muscle' }, { id: 'strength', label: '🏋️ Get stronger' },
]
const CM_PER_IN = 2.54

export function BodyStats() {
  const t = useTargets()
  const [kp, setKp] = useState<'height' | 'age' | 'weight' | 'kcal' | null>(null)
  if (!t) return <Screen title="Body stats" pushed><Skeleton h={320} r={28} /></Screen>

  const s = t.settings
  const unit = s.weightUnit
  const imperial = unit === 'lb'
  const w = (kg: number) => `${trimNum(toDisplayWeight(kg, unit))} ${unit}`
  const heightText = s.heightCm ? (imperial ? `${Math.floor(s.heightCm / CM_PER_IN / 12)} ft ${Math.round((s.heightCm / CM_PER_IN) % 12)} in` : `${trimNum(s.heightCm)} cm`) : 'Add'
  const band = t.bmi ? bmiBand(t.bmi) : null
  const goalWeight = s.goals.find((g) => g.kind === 'weight')?.target
  const marker = t.bmi ? Math.min(100, Math.max(0, ((t.bmi - 15) / 20) * 100)) : 0

  return (
    <Screen title="Body stats" pushed>
      <Label>About you</Label>
      <List>
        <Row emoji="📏" title="Height" end={heightText} chevron onClick={() => setKp('height')} />
        <Row emoji="⚖️" title="Weight" end={t.weightKg ? w(t.weightKg) : 'Add'} chevron onClick={() => setKp('weight')} />
        <Row emoji="🎂" title="Age" end={t.age ? `${t.age} years` : 'Add'} chevron onClick={() => setKp('age')} />
      </List>
      <Rise className="chips" style={{ marginTop: 10 }}>
        <Chip on={s.sex === 'male'} onClick={() => void setSetting('sex', 'male')}>♂ Male</Chip>
        <Chip on={s.sex === 'female'} onClick={() => void setSetting('sex', 'female')}>♀ Female</Chip>
        <Chip on={s.sex == null} onClick={() => void setSetting('sex', null)}>Rather not say</Chip>
      </Rise>

      <Label>How active are you?</Label>
      <List>
        {ACTIVITY.map((a) => (
          <Row key={a.id} title={a.label} sub={a.sub} end={s.activity === a.id ? <span className="tag">Selected</span> : undefined} onClick={() => void setSetting('activity', a.id)} />
        ))}
      </List>

      <Label>Your goal</Label>
      <Rise className="chips">
        {GOALS.map((g) => <Chip key={g.id} on={s.goal === g.id} onClick={() => void setSetting('goal', g.id)}>{g.label}</Chip>)}
      </Rise>

      {!t.complete ? (
        <Card style={{ marginTop: 16 }}>
          <p className="sub" style={{ textAlign: 'center' }}>📝 Add your height, weight and age above to see your BMI, calories and more.</p>
        </Card>
      ) : (
        <>
          <SectionTitle>BMI</SectionTitle>
          <Card hero glassy>
            <div className="row-h between">
              <div>
                <div className="hero-num"><AnimatedNumber value={t.bmi!} decimals={1} /></div>
                <div className="sub" style={{ color: band!.color, fontWeight: 600 }}>{band!.label}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="sub">Healthy weight</div>
                <b className="num">{trimNum(toDisplayWeight(t.healthyKg![0], unit), 0)}–{trimNum(toDisplayWeight(t.healthyKg![1], unit), 0)} {unit}</b>
              </div>
            </div>
            <div className="bmi-scale" aria-hidden="true">
              <motion.i initial={{ left: '0%' }} animate={{ left: `${marker}%` }} transition={softSpring} />
            </div>
            <div className="row-h between sub" style={{ fontSize: 11.5 }}><span>15</span><span>18.5</span><span>25</span><span>30</span><span>35</span></div>
            <p className="sub" style={{ marginTop: 10 }}>{band!.note}</p>
          </Card>

          <SectionTitle>Daily energy</SectionTitle>
          <div className="stats">
            <div className="stat" style={{ background: 'var(--card)' }}><b><AnimatedNumber value={t.bmr!} /></b><span>😴 Burned at rest (BMR)</span></div>
            <div className="stat" style={{ background: 'var(--card)' }}><b><AnimatedNumber value={t.tdee!} /></b><span>🔥 Burned in a day (TDEE)</span></div>
          </div>
          <Card style={{ marginTop: 10 }}>
            <div className="row-h between">
              <div>
                <div className="sub">Eat about</div>
                <div className="title num">{t.kcal.toLocaleString()} kcal a day</div>
              </div>
              <Btn sm onClick={() => setKp('kcal')}>{s.kcalTarget != null ? 'Custom' : 'Change'}</Btn>
            </div>
            <div style={{ marginTop: 10 }}>
              <HBar label="Protein" pct={((t.macros.protein * 4) / t.kcal) * 100} color="var(--red)" note={`${t.macros.protein} g`} />
              <HBar label="Carbs" pct={((t.macros.carbs * 4) / t.kcal) * 100} color="var(--orange)" note={`${t.macros.carbs} g`} />
              <HBar label="Fat" pct={((t.macros.fat * 9) / t.kcal) * 100} color="var(--purple)" note={`${t.macros.fat} g`} />
            </div>
            {s.kcalTarget != null && <Btn sm block style={{ marginTop: 10 }} onClick={() => void setSetting('kcalTarget', null)}>Back to the calculated number</Btn>}
            <Btn variant="primary" block style={{ marginTop: 10 }} onClick={() => nav.push(() => <Diet />)}>🍽 See diet plans for this</Btn>
          </Card>

          <SectionTitle>More numbers</SectionTitle>
          <List>
            <Row
              emoji="💧" title="Water to aim for" sub="About 35 ml per kg of body weight" end={<b className="num" style={{ color: 'var(--text)' }}>{fmtMl(t.waterMl!)}</b>}
              onClick={s.waterGoalMl === t.waterMl ? undefined : () => { void setSetting('waterGoalMl', t.waterMl!); toast('💧', `Water goal set to ${fmtMl(t.waterMl!)}`) }}
            />
            {t.bodyFat != null ? (
              <>
                <Row emoji="📐" title="Body fat (estimate)" sub="From your waist and neck measurements" end={<b className="num" style={{ color: 'var(--text)' }}>{trimNum(t.bodyFat)}%</b>} />
                <Row emoji="💪" title="Lean mass" sub={`Muscle index (FFMI) ${trimNum(t.ffmi!)}`} end={<b className="num" style={{ color: 'var(--text)' }}>{w(t.leanKg!)}</b>} />
              </>
            ) : (
              <Row emoji="📐" title="Body fat estimate" sub={s.sex ? `Add waist${s.sex === 'female' ? ', hips' : ''} and neck in Body` : 'Pick male or female above, then add waist and neck'} chevron onClick={() => nav.push(() => <Body />)} />
            )}
            {goalWeight != null && t.weightKg != null && Math.abs(goalWeight - t.weightKg) > 0.2 && (
              <Row emoji="🎯" title={`Goal weight ${w(goalWeight)}`} sub="At a steady, safe pace" end={`~${weeksToGoal(t.weightKg, goalWeight)} weeks`} />
            )}
          </List>
          {s.waterGoalMl !== t.waterMl && <p className="sub" style={{ margin: '8px 18px 0' }}>Tap the water row to use it as your daily water goal.</p>}
        </>
      )}
      <p className="sub" style={{ margin: '16px 18px 0' }}>These are general estimates for healthy adults, not medical advice. If you are pregnant, under 18 or have a health condition, check with a doctor first.</p>

      <KeypadSheet
        open={kp === 'height'} onClose={() => setKp(null)} title="Height" unit={imperial ? 'in' : 'cm'} decimals={1}
        initial={s.heightCm ? Number(trimNum(imperial ? s.heightCm / CM_PER_IN : s.heightCm)) : undefined} hint={imperial ? '5 ft 9 in = 69 in' : undefined}
        onSubmit={(v) => { const cm = imperial ? v * CM_PER_IN : v; if (cm >= 100 && cm <= 250) void setSetting('heightCm', Math.round(cm * 10) / 10); else toast('🤔', 'That height looks off — try again') }}
      />
      <KeypadSheet
        open={kp === 'age'} onClose={() => setKp(null)} title="Age" unit="years" decimals={0} initial={t.age ?? undefined}
        onSubmit={(v) => { if (v >= 10 && v <= 100) void setSetting('birthYear', new Date().getFullYear() - Math.round(v)); else toast('🤔', 'Enter an age between 10 and 100') }}
      />
      <KeypadSheet
        open={kp === 'weight'} onClose={() => setKp(null)} title="Body weight" unit={unit} decimals={1}
        initial={t.weightKg ? Number(trimNum(toDisplayWeight(t.weightKg, unit))) : undefined}
        onSubmit={(v) => { void logWeight(fromDisplayWeight(v, unit)); toast('⚖️', `${trimNum(v)} ${unit} logged`) }}
      />
      <KeypadSheet
        open={kp === 'kcal'} onClose={() => setKp(null)} title="Daily calories" unit="kcal" decimals={0} initial={t.kcal}
        onSubmit={(v) => { if (v >= 800 && v <= 8000) void setSetting('kcalTarget', Math.round(v)); else toast('🤔', 'Enter between 800 and 8,000 kcal') }}
      />
    </Screen>
  )
}

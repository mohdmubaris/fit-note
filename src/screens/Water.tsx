import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'framer-motion'
import { db } from '../db/db'
import { addWater } from '../db/actions'
import { live } from '../db/workouts'
import { DAY, startOfDay } from '../logic/dates'
import { bucketSums, buckets } from '../logic/stats'
import { fmtMl } from '../logic/units'
import { setSetting, useSettings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Btn, Card, Label, List, Row, SectionTitle, Skeleton } from '../ui/basics'
import { Bars } from '../ui/charts'
import { Icon } from '../ui/Icon'
import { KeypadSheet } from '../ui/Keypad'
import { AnimatedNumber } from '../ui/numbers'
import { Ring } from '../ui/Ring'
import { celebrate, toast } from '../ui/feedback'
import { bouncy } from '../ui/motion'

export function Water() {
  const s = useSettings()
  const rows = useLiveQuery(async () => live(await db.water.where('at').aboveOrEqual(startOfDay() - 6 * DAY).toArray()), [])
  const [kp, setKp] = useState<'add' | 'goal' | 'glass' | null>(null)

  if (!s || !rows) return <Screen title="Water" pushed><Skeleton h={340} r={28} /></Screen>

  const sod = startOfDay()
  const today = rows.filter((r) => r.at >= sod).sort((a, b) => b.at - a.at)
  const total = today.reduce((a, r) => a + r.ml, 0)
  const left = Math.max(0, s.waterGoalMl - total)
  const glasses = Math.max(1, Math.min(16, Math.round(s.waterGoalMl / s.glassMl)))
  const week = buckets('week')

  const add = async (ml: number) => {
    await addWater(ml)
    if (total < s.waterGoalMl && total + ml >= s.waterGoalMl) { celebrate(); toast('🎉', 'Water goal reached!') } else toast('💧', `+${fmtMl(ml)}`)
  }

  return (
    <Screen title="Water" pushed>
      <Card hero glassy style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <Ring value={total / s.waterGoalMl} color="var(--teal)" size={200} stroke={18} label="Water today">
          <div>
            <div aria-hidden="true" style={{ fontSize: 30 }}>💧</div>
            <div className="hero-num" style={{ fontSize: 40 }}><AnimatedNumber value={total} /></div>
            <div className="sub">of {s.waterGoalMl.toLocaleString()} ml</div>
          </div>
        </Ring>
        <p className="sub">{left > 0 ? `${fmtMl(left)} to go — small sips add up.` : 'Goal done — nice! 🎉'}</p>
        <div style={{ display: 'flex', gap: 10, width: '100%' }}>
          <Btn style={{ flex: 1 }} onClick={() => void add(s.glassMl)}>+ {s.glassMl} ml</Btn>
          <Btn variant="primary" style={{ flex: 1 }} onClick={() => void add(500)}>+ 500 ml</Btn>
          <Btn style={{ width: 52, padding: 0 }} aria-label="Add another amount" onClick={() => setKp('add')}><Icon name="plus" size={22} stroke={2.4} /></Btn>
        </div>
      </Card>

      <Card style={{ marginTop: 14 }}>
        <div className="row-h between"><div className="sub">Glasses today</div><b className="num">{Math.min(glasses, Math.floor(total / s.glassMl))} of {glasses}</b></div>
        <div className="glasses" style={{ gridTemplateColumns: `repeat(${Math.min(glasses, 8)}, 1fr)` }}>
          {Array.from({ length: glasses }, (_, i) => (
            <motion.i key={i} className={(i + 1) * s.glassMl <= total ? 'on' : ''} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...bouncy, delay: i * 0.03 }} />
          ))}
        </div>
      </Card>

      <Card style={{ marginTop: 14 }}>
        <div className="sub">Last 7 days</div>
        <Bars data={week.map((b, i) => ({ label: b.label, value: bucketSums(week, rows.map((r) => ({ at: r.at, value: r.ml })))[i] }))} color="var(--teal)" height={100} format={fmtMl} />
      </Card>

      {today.length > 0 && (
        <>
          <SectionTitle>Today</SectionTitle>
          <List>
            {today.map((r) => (
              <Row
                key={r.id} emoji="💧" title={<span className="num">{r.ml} ml</span>}
                sub={new Date(r.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                end={<span style={{ color: 'var(--text-3)' }}><Icon name="trash" size={18} /></span>}
                onClick={() => { void db.water.update(r.id, { del: 1, mt: Date.now() }); toast('🗑️', 'Removed') }}
              />
            ))}
          </List>
        </>
      )}

      <Label>Settings</Label>
      <List>
        <Row emoji="🎯" title="Daily goal" end={fmtMl(s.waterGoalMl)} chevron onClick={() => setKp('goal')} />
        <Row emoji="🥛" title="Glass size" end={`${s.glassMl} ml`} chevron onClick={() => setKp('glass')} />
      </List>

      <KeypadSheet open={kp === 'add'} onClose={() => setKp(null)} title="Add water" unit="ml" decimals={0} onSubmit={(v) => void add(Math.round(v))} />
      <KeypadSheet open={kp === 'goal'} onClose={() => setKp(null)} title="Daily goal" unit="ml" decimals={0} initial={s.waterGoalMl} onSubmit={(v) => void setSetting('waterGoalMl', Math.max(250, Math.round(v)))} />
      <KeypadSheet open={kp === 'glass'} onClose={() => setKp(null)} title="Glass size" unit="ml" decimals={0} initial={s.glassMl} onSubmit={(v) => void setSetting('glassMl', Math.max(50, Math.round(v)))} />
    </Screen>
  )
}

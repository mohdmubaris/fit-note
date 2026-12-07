import { motion } from 'framer-motion'
import { PALETTES, setSetting, useSettings, type Palette } from '../state/settings'
import { nav } from '../state/nav'
import { Screen } from '../ui/Screen'
import { Card, Label, List, Row, Segmented } from '../ui/basics'
import { Icon } from '../ui/Icon'
import { bouncy, haptic, popItem, staggerParent } from '../ui/motion'
import { fmtDuration } from '../logic/units'
import { Body } from './Body'
import { Water } from './Water'
import { DailyGoals, DataScreen, PrivacyLock, WorkoutOptions } from './Settings'
import { IntervalTimer, OneRmCalc } from './Tools'
import { HealthScreen, WidgetCheck } from './Devices'
import { Reminders } from './Reminders'
import { Account } from './Account'
import { accountRequired } from '../sync/auth'
import { version as APP_VERSION } from '../../package.json'
import { desktop } from '../platform/bridge'

/** Opens a page of the Fit Note website in the browser (Safari / Chrome / the default browser). */
function openLink(path: string): void {
  const url = `https://fit-note-app.web.app${path}`
  if (desktop) desktop.openExternal(url)
  else window.open(url, '_blank', 'noopener')
}
import { BodyStats } from './BodyStats'
import { Diet } from './Diet'
import { Goals } from './Goals'
import { Recovery } from './Recovery'
import { Library } from './Exercises'
import { HistoryList } from './History'

const TILES: [emoji: string, label: string, render: () => React.JSX.Element][] = [
  ['⚖️', 'Body', () => <Body />], ['🧮', 'Body stats', () => <BodyStats />], ['🥗', 'Diet', () => <Diet />], ['💧', 'Water', () => <Water />], ['📚', 'Exercises', () => <Library />], ['🗓️', 'History', () => <HistoryList />],
  ['🎯', 'Goals', () => <Goals />], ['🔋', 'Recovery', () => <Recovery />],
]

export function More() {
  const s = useSettings()
  return (
    <Screen title="More">
      <motion.div className="tiles" variants={staggerParent}>
        {TILES.map(([emoji, label, render]) => (
          <motion.button key={label} type="button" className="tile" variants={popItem} whileTap={{ scale: 0.94 }} whileHover={{ y: -2 }} onClick={() => { haptic(); nav.push(render) }}>
            <span aria-hidden="true">{emoji}</span>{label}
          </motion.button>
        ))}
      </motion.div>

      <Label>Tools</Label>
      <List>
        <Row emoji="📐" title="1RM calculator" chevron onClick={() => nav.push(() => <OneRmCalc />)} />
        <Row emoji="⏱" title="Interval timer" sub="Tabata, EMOM, custom" chevron onClick={() => nav.push(() => <IntervalTimer />)} />
      </List>

      <Label>Settings</Label>
      <List>
        <Row
          icon={<Icon name="dumbbell" size={18} />} color="var(--orange)" title="Workout options"
          end={s ? `Rest ${fmtDuration(s.restSeconds)}` : ''} chevron onClick={() => nav.push(() => <WorkoutOptions />)}
        />
        <Row icon={<Icon name="bell" size={18} />} color="var(--pink)" title="Reminders" chevron onClick={() => nav.push(() => <Reminders />)} />
        <Row icon={<Icon name="today" size={18} />} color="var(--red)" title="Daily goals" chevron onClick={() => nav.push(() => <DailyGoals />)} />
        <Row
          icon={<Icon name="palette" size={18} />} color="var(--purple)" title="Appearance"
          end={s ? `${cap(s.theme)} · ${cap(s.palette)}` : ''} chevron onClick={() => nav.push(() => <Appearance />)}
        />
        <Row
          icon={<Icon name="ruler" size={18} />} color="var(--blue)" title="Units"
          end={s ? `${s.weightUnit} · ${s.distanceUnit}` : ''} chevron onClick={() => nav.push(() => <Units />)}
        />
      </List>

      <Label>Devices</Label>
      <List>
        <Row emoji="🧩" title="Widgets" sub="Home Screen, Lock Screen, bubble" chevron onClick={() => nav.push(() => <WidgetCheck />)} />
        <Row emoji="❤️" title="Health" sub="Apple Health · Health Connect" chevron onClick={() => nav.push(() => <HealthScreen />)} />
      </List>

      <Label>Data & privacy</Label>
      <List>
        <Row icon={<Icon name="user" size={18} />} color="var(--blue)" title="Account & sync" sub={accountRequired() ? 'Your account, sync, sign out, delete' : 'Optional — keep devices in step'} chevron onClick={() => nav.push(() => <Account />)} />
        <Row icon={<Icon name="shield" size={18} />} color="var(--green)" title="Privacy lock" end={s?.pin ? 'On' : 'Off'} chevron onClick={() => nav.push(() => <PrivacyLock />)} />
        <Row icon={<Icon name="data" size={18} />} color="var(--teal)" title="Backup & export" chevron onClick={() => nav.push(() => <DataScreen />)} />
      </List>

      <Label>About</Label>
      <List>
        <Row icon={<Icon name="help" size={18} />} color="var(--pink)" title="Fit Note" sub={accountRequired() ? 'No ads. No tracking.' : 'No ads. On this device only, unless you sign in to sync.'} end={APP_VERSION} />
        <Row emoji="🛟" title="Help & support" chevron onClick={() => openLink('/support')} />
        <Row emoji="🔒" title="Privacy Policy" chevron onClick={() => openLink('/privacy')} />
        <Row emoji="📄" title="Terms of Use" chevron onClick={() => openLink('/terms')} />
      </List>
    </Screen>
  )
}

const cap = (v: string) => v[0].toUpperCase() + v.slice(1)

const SWATCH: Record<Palette, string> = {
  ember: '#ff453a', ocean: '#0a84ff', aurora: '#bf5af2', forest: '#30d158', candy: '#ff375f',
  lagoon: '#64d2ff', royal: '#5e5ce6', azure: '#409cff', pure: '#ff9f0a', mono: '#8e8e93',
}

function Appearance() {
  const s = useSettings()
  if (!s) return <Screen title="Appearance" pushed>{null}</Screen>
  return (
    <Screen title="Appearance" pushed>
      <Label>Theme</Label>
      <Card>
        <Segmented
          label="Theme" value={s.theme} onChange={(v) => void setSetting('theme', v)}
          options={[{ id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }, { id: 'system', label: 'System' }]}
        />
      </Card>

      <Label>Colour</Label>
      <Card>
        <motion.div variants={staggerParent} style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 14, justifyItems: 'center' }}>
          {PALETTES.map((p) => (
            <motion.button
              key={p} type="button" variants={popItem} whileTap={{ scale: 0.88 }} whileHover={{ scale: 1.1 }}
              className={`swatch ${s.palette === p ? 'on' : ''}`} style={{ background: SWATCH[p] }}
              aria-label={`${cap(p)} colour`} aria-pressed={s.palette === p}
              onClick={() => { haptic(); void setSetting('palette', p) }}
            >
              {s.palette === p && (
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={bouncy}>
                  <Icon name="check" size={20} stroke={3} />
                </motion.span>
              )}
            </motion.button>
          ))}
        </motion.div>
      </Card>

      <Label>Style</Label>
      <Card>
        <Segmented
          label="Style" value={s.style} onChange={(v) => void setSetting('style', v)}
          options={[{ id: 'glass', label: 'Glass' }, { id: 'solid', label: 'Solid' }, { id: 'minimal', label: 'Minimal' }]}
        />
        <p className="sub" style={{ marginTop: 12 }}>
          {s.style === 'glass' ? 'Blurred glass and soft colour.' : s.style === 'solid' ? 'No blur — faster on older phones.' : 'Flat cards, no background colour.'}
        </p>
      </Card>
    </Screen>
  )
}

function Units() {
  const s = useSettings()
  if (!s) return <Screen title="Units" pushed>{null}</Screen>
  return (
    <Screen title="Units" pushed>
      <Label>Weight</Label>
      <Card>
        <Segmented
          label="Weight unit" value={s.weightUnit} onChange={(v) => void setSetting('weightUnit', v)}
          options={[{ id: 'kg', label: 'Kilograms (kg)' }, { id: 'lb', label: 'Pounds (lb)' }]}
        />
      </Card>
      <Label>Distance</Label>
      <Card>
        <Segmented
          label="Distance unit" value={s.distanceUnit} onChange={(v) => void setSetting('distanceUnit', v)}
          options={[{ id: 'km', label: 'Kilometres (km)' }, { id: 'mi', label: 'Miles (mi)' }]}
        />
      </Card>
    </Screen>
  )
}

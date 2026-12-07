import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
  applySchedule, ensurePermission, isPaused, MEALS, NOTIF_KINDS, PAUSE_FOREVER, pauseUntil, permissionState, platform, playTone,
  saveReminders, sendTest, toneEmoji, toneName, TONES, useReminders,
  type KindPref, type MealKey, type NotifKind, type PermissionState, type Reminders as ReminderSettings, type ToneKey,
} from '../platform/notify'
import { Icon } from '../ui/Icon'
import { KeypadSheet } from '../ui/Keypad'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { Btn, Card, IconBtn, Label, List, Row, Toggle } from '../ui/basics'
import { toast } from '../ui/feedback'
import { haptic } from '../ui/motion'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** Shown Monday first, like the rest of the app. */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]

const timeStyle: CSSProperties = { width: 'auto', minWidth: 112, height: 40, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }
const dayBtn = (on: boolean): CSSProperties => ({
  width: 40, height: 40, flex: 'none', borderRadius: '50%', display: 'grid', placeItems: 'center',
  font: '650 15px var(--font)',
  background: on ? 'var(--accent)' : 'var(--card-2)',
  color: on ? 'var(--on-accent)' : 'var(--text-2)',
  transition: 'background-color .25s, color .25s',
})

function TimeInput({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  return (
    <input
      className="field" type="time" aria-label={label} style={timeStyle} value={value}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => { if (e.target.value) onChange(e.target.value) }}
    />
  )
}

function DaySelect({ value, label, onChange }: { value: number; label: string; onChange: (day: number) => void }) {
  return (
    <select className="field" aria-label={label} style={{ width: 'auto', height: 40 }} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {DAY_ORDER.map((d) => <option key={d} value={d}>{DAYS[d]}</option>)}
    </select>
  )
}

/** Space between two lists that share one section label. */
const Gap = () => <div style={{ height: 12 }} aria-hidden="true" />

function pausedText(until: number): string {
  if (until >= PAUSE_FOREVER) return 'Paused until you turn it back on'
  const d = new Date(until)
  const midnight = d.getHours() === 0 && d.getMinutes() === 0
  const day = d.toLocaleDateString(undefined, { weekday: 'long' })
  return midnight ? `Paused until ${day}` : `Paused until ${day}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}

/** Settings → Reminders: every reminder, its time, Priority / Time Sensitive, tone, pause and quiet hours. */
export function Reminders() {
  const r = useReminders()
  const [perm, setPerm] = useState<PermissionState>('granted')
  const [toneFor, setToneFor] = useState<NotifKind | null>(null)
  const [everyOpen, setEveryOpen] = useState(false)
  const [pauseOpen, setPauseOpen] = useState(false)
  const plat = platform()
  const priorityName = plat === 'ios' ? 'Time Sensitive' : 'Priority'

  useEffect(() => {
    let alive = true
    const check = () => { void permissionState().then((p) => { if (alive) setPerm(p) }) }
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    check()
    document.addEventListener('visibilitychange', onVisible)
    return () => { alive = false; document.removeEventListener('visibilitychange', onVisible) }
  }, [])

  if (!r) return <Screen title="Reminders" pushed>{null}</Screen>

  const save = async (next: ReminderSettings) => {
    await saveReminders(next)
    void applySchedule(undefined, { force: true })
  }
  const ask = async () => {
    const p = await ensurePermission()
    setPerm(p)
    if (p === 'granted') void applySchedule(undefined, { force: true })
    return p
  }
  const setKind = (kind: NotifKind, patch: Partial<KindPref>) => {
    void save({ ...r, kinds: { ...r.kinds, [kind]: { ...r.kinds[kind], ...patch } } })
    // switching something on is a tap → a good moment to ask, once
    if (patch.on && perm === 'prompt') void ask()
  }
  const setMeal = (key: MealKey, patch: Partial<{ on: boolean; at: string }>) => {
    void save({ ...r, meals: { ...r.meals, [key]: { ...r.meals[key], ...patch } } })
  }
  const toggleDay = (d: number) => {
    haptic()
    const days = r.workout.days.includes(d) ? r.workout.days.filter((x) => x !== d) : [...r.workout.days, d]
    void save({ ...r, workout: { ...r.workout, days } })
  }
  const chooseTone = (sound: ToneKey) => {
    if (!toneFor) return
    setKind(toneFor, { sound })
    void playTone(sound)
    toast(toneEmoji(sound), `Sound: ${toneName(sound)}`)
    setToneFor(null)
  }
  const test = async (kind: NotifKind) => {
    const p = perm === 'prompt' ? await ask() : perm
    if (p !== 'granted') { toast('🔔', p === 'unsupported' ? "This browser can't show notifications" : 'Allow notifications first'); return }
    toast('🔔', (await sendTest(kind)) ? 'Sent — check your notifications' : "Couldn't send — try again")
  }
  const pause = (choice: 'tomorrow' | 'week' | 'forever') => {
    void save({ ...r, pausedUntil: pauseUntil(choice) })
    setPauseOpen(false)
    toast('⏸', choice === 'tomorrow' ? 'Paused until tomorrow' : choice === 'week' ? 'Paused for a week' : 'Reminders paused')
  }

  const paused = isPaused(r)
  const meta = (kind: NotifKind) => NOTIF_KINDS.find((k) => k.kind === kind)!
  const current = toneFor ? r.kinds[toneFor].sound : undefined

  /** One list per kind: the switch, and — only while it is on — its own rows, priority, sound and a test. */
  const kindList = (kind: NotifKind, details?: ReactNode) => {
    const m = meta(kind)
    const k = r.kinds[kind]
    return (
      <List>
        <Row emoji={m.emoji} title={m.title} sub={m.sub} end={<Toggle on={k.on} label={m.title} onChange={(on) => setKind(kind, { on })} />} />
        {k.on && (
          <>
            {details}
            <Row
              emoji="⏰" title={priorityName}
              sub={plat === 'ios' ? 'Stays on the Lock Screen, comes through Focus' : 'Pops up on screen'}
              end={<Toggle on={k.priority} label={`${m.title}: ${priorityName}`} onChange={(priority) => setKind(kind, { priority })} />}
            />
            <Row emoji={toneEmoji(k.sound)} title="Sound" end={toneName(k.sound)} chevron onClick={() => setToneFor(kind)} />
            <Row emoji="🔔" title="Send a test" chevron onClick={() => void test(kind)} />
          </>
        )}
      </List>
    )
  }

  return (
    <Screen title="Reminders" pushed>
      {perm !== 'granted' && (
        <Card glassy style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
          <span aria-hidden="true" style={{ fontSize: 32, lineHeight: 1 }}>🔔</span>
          <div className="grow">
            <div style={{ font: '650 17px var(--font)' }}>Allow notifications</div>
            <div className="sub">
              {perm === 'denied'
                ? 'Turned off for Fit Note — switch them on in your device or browser settings.'
                : perm === 'unsupported'
                  ? "This browser can't show notifications. Reminders work in the phone and Windows apps."
                  : 'So reminders can reach you at the right time.'}
            </div>
          </div>
          {perm === 'prompt' && <Btn variant="primary" sm onClick={() => void ask()}>Allow</Btn>}
        </Card>
      )}

      <List>
        <Row
          emoji="⏸" title="Pause all reminders"
          sub={paused && r.pausedUntil != null ? pausedText(r.pausedUntil) : 'Take a break — the rest timer still rings'}
          end={<Toggle on={paused} label="Pause all reminders" onChange={(on) => { if (on) setPauseOpen(true); else { void save({ ...r, pausedUntil: null }); toast('▶️', 'Reminders are back on') } }} />}
        />
      </List>

      <Label>Training</Label>
      {kindList('workout', (
        <>
          <Row emoji="🕕" title="Time" end={<TimeInput value={r.workout.at} label="Workout reminder time" onChange={(at) => void save({ ...r, workout: { ...r.workout, at } })} />} />
          <div className="row" style={{ justifyContent: 'space-between', gap: 4, paddingTop: 10, paddingBottom: 10 }} role="group" aria-label="Training days">
            {DAY_ORDER.map((d) => {
              const on = r.workout.days.includes(d)
              return (
                <button key={d} type="button" aria-label={DAYS[d]} aria-pressed={on} style={dayBtn(on)} onClick={() => toggleDay(d)}>
                  {DAYS[d][0]}
                </button>
              )
            })}
          </div>
        </>
      ))}
      <Gap />
      {kindList('plan', (
        <Row emoji="🌅" title="Time" sub="On your training days" end={<TimeInput value={r.plan.at} label="Today's plan reminder time" onChange={(at) => void save({ ...r, plan: { at } })} />} />
      ))}
      <Gap />
      {kindList('rest')}
      <Gap />
      {kindList('streak', (
        <Row emoji="🌆" title="Time" end={<TimeInput value={r.streak.at} label="Streak reminder time" onChange={(at) => void save({ ...r, streak: { at } })} />} />
      ))}

      <Label>Food & water</Label>
      {kindList('meals', MEALS.map((m) => (
        <Row
          key={m.key} emoji={m.emoji} title={m.label}
          end={
            <>
              {r.meals[m.key].on && <TimeInput value={r.meals[m.key].at} label={`${m.label} reminder time`} onChange={(at) => setMeal(m.key, { at })} />}
              <Toggle on={r.meals[m.key].on} label={`${m.label} reminder`} onChange={(on) => setMeal(m.key, { on })} />
            </>
          }
        />
      )))}
      <Gap />
      {kindList('food', (
        <Row emoji="🌙" title="Time" end={<TimeInput value={r.food.at} label="Food log reminder time" onChange={(at) => void save({ ...r, food: { at } })} />} />
      ))}
      <Gap />
      {kindList('water', (
        <>
          <Row emoji="🌅" title="From" end={<TimeInput value={r.water.start} label="Water reminders from" onChange={(start) => void save({ ...r, water: { ...r.water, start } })} />} />
          <Row emoji="🌙" title="Until" end={<TimeInput value={r.water.end} label="Water reminders until" onChange={(end) => void save({ ...r, water: { ...r.water, end } })} />} />
          <Row emoji="🔁" title="Every" end={`${r.water.everyHours} h`} chevron onClick={() => setEveryOpen(true)} />
        </>
      ))}

      <Label>Activity & body</Label>
      {kindList('steps', (
        <Row emoji="🕒" title="Time" end={<TimeInput value={r.steps.at} label="Steps reminder time" onChange={(at) => void save({ ...r, steps: { at } })} />} />
      ))}
      <Gap />
      {kindList('weigh', (
        <>
          <Row emoji="📅" title="Day" end={<DaySelect value={r.weigh.day} label="Weigh-in day" onChange={(day) => void save({ ...r, weigh: { ...r.weigh, day } })} />} />
          <Row emoji="🕗" title="Time" end={<TimeInput value={r.weigh.at} label="Weigh-in reminder time" onChange={(at) => void save({ ...r, weigh: { ...r.weigh, at } })} />} />
        </>
      ))}
      <Gap />
      {kindList('summary', (
        <>
          <Row emoji="📅" title="Day" end={<DaySelect value={r.summary.day} label="Weekly summary day" onChange={(day) => void save({ ...r, summary: { ...r.summary, day } })} />} />
          <Row emoji="🕕" title="Time" end={<TimeInput value={r.summary.at} label="Weekly summary time" onChange={(at) => void save({ ...r, summary: { ...r.summary, at } })} />} />
        </>
      ))}

      <Label>Quiet hours</Label>
      <List>
        <Row
          emoji="😴" title="Quiet hours" sub="Only the rest timer comes through"
          end={<Toggle on={r.quiet.on} label="Quiet hours" onChange={(on) => void save({ ...r, quiet: { ...r.quiet, on } })} />}
        />
        {r.quiet.on && (
          <>
            <Row emoji="🌙" title="From" end={<TimeInput value={r.quiet.start} label="Quiet hours from" onChange={(start) => void save({ ...r, quiet: { ...r.quiet, start } })} />} />
            <Row emoji="☀️" title="Until" end={<TimeInput value={r.quiet.end} label="Quiet hours until" onChange={(end) => void save({ ...r, quiet: { ...r.quiet, end } })} />} />
          </>
        )}
      </List>

      <p className="sub" style={{ margin: '12px 18px 0' }}>
        {plat === 'web'
          ? 'On the website and Windows, reminders show while Fit Note is open. The phone apps deliver them even when the app is closed.'
          : plat === 'ios'
            ? "If Time Sensitive doesn't show: iPhone Settings → Notifications → Fit Note → Time Sensitive Notifications."
            : 'Reminders arrive even when Fit Note is closed.'}
      </p>

      <KeypadSheet
        open={everyOpen} onClose={() => setEveryOpen(false)} title="Remind every" unit="h" decimals={0} initial={r.water.everyHours}
        presets={[1, 2, 3, 4].map((h) => ({ label: `${h} h`, value: h }))}
        onSubmit={(v) => void save({ ...r, water: { ...r.water, everyHours: Math.min(12, Math.max(1, Math.round(v))) } })}
      />

      <Sheet open={pauseOpen} onClose={() => setPauseOpen(false)} title="Pause all reminders">
        <p className="sub" style={{ textAlign: 'center', margin: '0 12px 16px' }}>They start again by themselves. The rest timer still rings.</p>
        <div className="stack" style={{ gap: 10 }}>
          <Btn variant="primary" block onClick={() => pause('tomorrow')}>Until tomorrow</Btn>
          <Btn block onClick={() => pause('week')}>For a week</Btn>
          <Btn block onClick={() => pause('forever')}>Until I turn it back on</Btn>
        </div>
      </Sheet>

      <Sheet open={!!toneFor} onClose={() => setToneFor(null)} title={toneFor ? `Sound · ${meta(toneFor).title}` : 'Sound'}>
        <p className="sub" style={{ margin: '0 4px 12px' }}>Tap ▶ to listen, tap the name to choose.</p>
        <div className="list">
          {TONES.map((t) => (
            <div key={t.key} className="row">
              <button
                type="button" aria-pressed={current === t.key}
                style={{ flex: 1, minWidth: 0, minHeight: 44, display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left' }}
                onClick={() => { haptic(); chooseTone(t.key) }}
              >
                <span className="row-emoji" aria-hidden="true">{t.emoji}</span>
                <span className="row-title grow">{t.name}</span>
                {current === t.key && <span style={{ color: 'var(--accent)', display: 'grid' }}><Icon name="check" size={20} stroke={2.6} /></span>}
              </button>
              {t.key !== 'silent' && (
                <IconBtn label={`Play ${t.name}`} onClick={() => void playTone(t.key)}>
                  <Icon name="play" size={16} />
                </IconBtn>
              )}
            </div>
          ))}
        </div>
      </Sheet>
    </Screen>
  )
}

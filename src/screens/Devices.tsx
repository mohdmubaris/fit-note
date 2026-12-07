import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { addWater } from '../db/actions'
import { FitWidgets, currentSummary, desktop, enableSteps, healthAvailable, healthOn, importHealth, isNative, platform, pushSummary, setHealthOn, setStepsOn, stepsAvailable, stepsOn, FitHealth } from '../platform/bridge'
import { fmtDuration, fmtMl } from '../logic/units'
import { rest, useNow, useRest } from '../state/rest'
import { Screen } from '../ui/Screen'
import { Btn, Card, Label, List, Row, Toggle } from '../ui/basics'
import { Ring } from '../ui/Ring'
import { Roll } from '../ui/numbers'
import { toast } from '../ui/feedback'

type Status = Awaited<ReturnType<typeof FitWidgets.status>>

/** "Widget connection" check — shows whether widgets can read what the app writes. */
export function WidgetCheck() {
  const [status, setStatus] = useState<Status | null | 'none'>(null)
  const sum = useLiveQuery(currentSummary, [])
  const check = async () => {
    if (!isNative) { setStatus('none'); return }
    try {
      pushSummary()
      await new Promise((r) => setTimeout(r, 700))
      setStatus(await FitWidgets.status())
    } catch { setStatus('none') }
  }
  useEffect(() => { void check() }, [])
  const ok = status && status !== 'none' && status.writable && status.hasSummary

  return (
    <Screen title="Widgets" pushed>
      <Card hero glassy>
        <div className="row-h">
          <span aria-hidden="true" style={{ fontSize: 40 }}>{status === null ? '⏳' : ok ? '✅' : isNative ? '⚠️' : '📱'}</span>
          <div className="grow">
            <div className="title">{status === null ? 'Checking…' : ok ? 'Widgets are connected' : isNative ? 'Widgets need attention' : 'Widgets live in the phone apps'}</div>
            <p className="sub">
              {ok ? 'Your rings, streak and next workout are being shared with your widgets.'
                : isNative ? 'The app could not share data with its widgets. Reinstalling the app usually fixes this.'
                  : 'Install Fit Note on iPhone or Android to add Home Screen and Lock Screen widgets.'}
            </p>
          </div>
        </div>
        {isNative && <Btn block style={{ marginTop: 14 }} onClick={() => { void check(); void FitWidgets.reload().catch(() => {}); toast('🔄', 'Widgets refreshed') }}>Check again</Btn>}
      </Card>

      {status && status !== 'none' && (
        <>
          <Label>Details</Label>
          <List>
            <Row emoji="📦" title="Shared group" sub={status.group || 'Not found'} />
            <Row emoji="✍️" title="Can write" end={status.writable ? 'Yes' : 'No'} />
            <Row emoji="📄" title="Summary saved" end={status.hasSummary ? 'Yes' : 'No'} />
            <Row emoji="🧩" title="Widgets added" end={String(status.widgetCount)} />
          </List>
        </>
      )}

      <Label>What widgets show right now</Label>
      <List>
        <Row emoji="🔥" title="Move" end={sum ? `${sum.rings.move.value} / ${sum.rings.move.goal} kcal` : ''} />
        <Row emoji="💧" title="Water" end={sum ? `${fmtMl(sum.rings.water.value)} / ${fmtMl(sum.rings.water.goal)}` : ''} />
        <Row emoji="👣" title="Steps" end={sum ? `${sum.rings.steps.value.toLocaleString()} / ${sum.rings.steps.goal.toLocaleString()}` : ''} />
        <Row emoji="🗓️" title="Next workout" end={sum?.next ? sum.next.name : 'None'} />
        <Row emoji="🔥" title="Streak" end={sum ? `${sum.streak} days` : ''} />
      </List>

      <Label>How to add</Label>
      <List>
        <Row emoji="🍎" title="iPhone" sub="Touch and hold the Home Screen → + → Fit Note" />
        <Row emoji="🤖" title="Android" sub="Touch and hold the Home Screen → Widgets → Fit Note" />
        <Row emoji="🪟" title="Windows" sub="Press Ctrl + Alt + F for the floating bubble" end={desktop ? <Btn sm onClick={() => desktop?.toggleBubble()}>Show</Btn> : undefined} />
      </List>
    </Screen>
  )
}

/** Apple Health / Health Connect — everything optional, behind a clear permission screen. */
export function HealthScreen() {
  const [available, setAvailable] = useState<boolean | null>(null)
  const [on, setOn] = useState(healthOn())
  const [stepSensor, setStepSensor] = useState(false)
  const [counting, setCounting] = useState(stepsOn())
  useEffect(() => { void healthAvailable().then(setAvailable); void stepsAvailable().then(setStepSensor) }, [])
  const name = platform === 'ios' ? 'Apple Health' : 'Health Connect'

  const connect = async (next: boolean) => {
    if (!next) { setHealthOn(false); setOn(false); toast('👋', `${name} disconnected`); return }
    try {
      const { granted } = await FitHealth.requestAccess()
      if (!granted) { toast('🔒', 'Access was not allowed'); return }
      setHealthOn(true)
      setOn(true)
      const r = await importHealth()
      toast('❤️', r?.steps ? `${Math.round(r.steps).toLocaleString()} steps imported` : `${name} connected`)
    } catch { toast('⚠️', `Could not reach ${name}`) }
  }

  return (
    <Screen title="Health" pushed>
      <Card hero glassy>
        <div style={{ textAlign: 'center', fontSize: 56, lineHeight: 1.1 }} aria-hidden="true">❤️</div>
        <h2 className="title" style={{ textAlign: 'center', marginTop: 8 }}>Connect {isNative ? name : 'your health data'}</h2>
        <p className="sub" style={{ textAlign: 'center', marginTop: 6 }}>
          {available === false && isNative ? `${name} is not available on this device.`
            : !isNative ? 'Available in the iPhone and Android apps. On the web you can log steps and weight by hand.'
              : 'Optional. Fit Note works fully without it.'}
        </p>
      </Card>
      <Label>Step counting</Label>
      <List>
        <Row
          emoji="👣" title="Count steps with this phone"
          sub={!isNative ? 'In the iPhone and Android apps' : stepSensor ? (counting ? 'On — your Steps ring fills by itself' : 'Uses the motion sensor, no GPS') : 'This device has no step sensor'}
          end={isNative && stepSensor ? (
            <Toggle
              on={counting} label="Count steps with this phone"
              onChange={(v) => { if (!v) { setStepsOn(false); setCounting(false); return } void enableSteps().then((ok) => { setCounting(ok); toast(ok ? '👣' : '🔒', ok ? 'Step counting is on' : 'Motion access was not allowed') }) }}
            />
          ) : undefined}
        />
        <Row emoji="⌚" title="Apple Watch and other watches" sub={`Steps from a watch arrive through ${platform === 'ios' ? 'Apple Health' : 'Health Connect'} — connect it below`} />
      </List>

      <Label>What is shared</Label>
      <List>
        <Row emoji="👣" title="Reads steps" sub="Fills your Steps ring automatically" />
        <Row emoji="🔥" title="Reads active energy and heart rate" sub="Shown alongside your workouts" />
        <Row emoji="⚖️" title="Reads body weight" sub="Only when it is newer than yours" />
        <Row emoji="🏋️" title="Writes your workouts" sub="Duration and estimated calories" />
      </List>
      {isNative && available && (
        <>
          <Label>Connection</Label>
          <List><Row emoji="🔗" title={`Use ${name}`} sub={on ? 'Connected' : 'Off'} end={<Toggle on={on} label={`Use ${name}`} onChange={(v) => void connect(v)} />} /></List>
        </>
      )}
      <p className="sub" style={{ margin: '12px 18px 0' }}>Health data never leaves your device through Fit Note. You can turn this off here or in your phone's settings at any time.</p>
    </Screen>
  )
}

/**
 * The Windows floating bubble (loaded at #bubble): a small draggable coin that opens into a panel
 * with the rest timer and quick-log buttons.
 */
export function Bubble() {
  const r = useRest()
  const now = useNow(250, !!r)
  const left = r ? Math.max(0, r.endsAt - now) : 0
  const sum = useLiveQuery(currentSummary, [])
  const [open, setOpen] = useState(false)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  useEffect(() => { document.documentElement.classList.add('bubble') }, [])
  useEffect(() => desktop?.onBubble(setOpen), [])

  const resting = !!r && left > 0
  const glass = sum?.glassMl ?? 250

  if (!open) {
    return (
      <button
        type="button" className="coin" aria-label="Open Fit Note bubble"
        onPointerDown={(e) => { drag.current = { x: e.screenX, y: e.screenY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); desktop?.bubbleDrag('start', 0, 0) }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const dx = e.screenX - d.x
          const dy = e.screenY - d.y
          if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true
          if (d.moved) desktop?.bubbleDrag('move', dx, dy)
        }}
        onPointerUp={(e) => {
          const d = drag.current
          drag.current = null
          desktop?.bubbleDrag('end', d ? e.screenX - d.x : 0, d ? e.screenY - d.y : 0)
          if (d && !d.moved) desktop?.bubbleExpand(true)
        }}
      >
        {resting ? fmtDuration(Math.ceil(left / 1000)) : <span aria-hidden="true" style={{ fontSize: 28 }}>🏋️</span>}
      </button>
    )
  }

  return (
    <div className="glass-strong" style={{ position: 'fixed', inset: 0, borderRadius: 24, padding: 16, display: 'flex', flexDirection: 'column', gap: 12, overflow: 'hidden' }}>
      <div className="row-h between">
        <b style={{ font: '800 18px var(--font-display)' }}>Fit Note</b>
        <button type="button" className="sheet-x" style={{ position: 'static' }} aria-label="Close" onClick={() => desktop?.bubbleExpand(false)}>✕</button>
      </div>
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <Ring value={resting ? left / (r!.total * 1000) : (sum?.rings.water.value ?? 0) / (sum?.rings.water.goal || 1)} color="var(--teal)" size={64} stroke={7}>
          <span aria-hidden="true" style={{ fontSize: 22 }}>{resting ? '😮‍💨' : '💧'}</span>
        </Ring>
        <div className="grow">
          <div className="rest-time">{resting ? <Roll value={fmtDuration(Math.ceil(left / 1000))} /> : sum ? fmtMl(sum.rings.water.value) : '—'}</div>
          <div className="sub" style={{ fontSize: 12.5 }}>{resting ? 'Rest — breathe' : sum ? `of ${fmtMl(sum.rings.water.goal)} water today` : ''}</div>
        </div>
      </div>
      {resting && (
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="pill-btn" style={{ flex: 1 }} onClick={() => rest.add(-15)}>−15</button>
          <button type="button" className="pill-btn" style={{ flex: 1 }} onClick={() => rest.add(15)}>+15</button>
          <button type="button" className="pill-btn skip" style={{ flex: 1 }} onClick={() => rest.stop()}>Skip</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <Btn style={{ flex: 1 }} onClick={() => void addWater(glass).then(() => toast('💧', `+${glass} ml`))}>💧 +{glass} ml</Btn>
        <Btn style={{ flex: 1 }} onClick={() => void addWater(500).then(() => toast('💧', '+500 ml'))}>+500 ml</Btn>
      </div>
      <div className="card" style={{ padding: 14 }}>
        <div className="sub">Next workout</div>
        <div className="ex-name">{sum?.next ? sum.next.name : 'No plan yet'}</div>
        {sum?.next && <div className="sub">{sum.next.exercises} exercises · ~{sum.next.minutes} min</div>}
      </div>
      <Btn variant="primary" block onClick={() => { desktop?.showMain('start'); desktop?.bubbleExpand(false) }}>▶ Start workout</Btn>
      <Btn block onClick={() => { desktop?.showMain(); desktop?.bubbleExpand(false) }}>Open Fit Note</Btn>
      <p className="sub" style={{ textAlign: 'center', marginTop: 'auto', fontSize: 12 }}>🔥 {sum?.streak ?? 0} day streak · Ctrl + Alt + F hides this</p>
    </div>
  )
}

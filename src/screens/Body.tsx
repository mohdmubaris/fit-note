import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { logWeight } from '../db/actions'
import { newId } from '../db/ids'
import { live } from '../db/workouts'
import { rangeStart, type Range } from '../logic/stats'
import { fromDisplayWeight, toDisplayWeight, trimNum } from '../logic/units'
import { useSettings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Btn, Card, Empty, List, Rise, Row, SectionTitle, Segmented, Skeleton } from '../ui/basics'
import { LineChart } from '../ui/charts'
import { Icon } from '../ui/Icon'
import { KeypadSheet } from '../ui/Keypad'
import { AnimatedNumber } from '../ui/numbers'
import { Confirm, Sheet } from '../ui/Sheet'
import { toast } from '../ui/feedback'

const PARTS: { key: string; label: string; emoji: string }[] = [
  { key: 'waist', label: 'Waist', emoji: '📏' }, { key: 'chest', label: 'Chest', emoji: '📏' }, { key: 'arms', label: 'Arms', emoji: '💪' },
  { key: 'thighs', label: 'Thighs', emoji: '🦵' }, { key: 'hips', label: 'Hips', emoji: '📏' }, { key: 'neck', label: 'Neck', emoji: '📏' },
]
const CM_PER_IN = 2.54
const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** Shrinks a photo so a year of them stays small. */
async function shrink(file: File, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read that photo'))), 'image/jpeg', 0.85))
}

export function Body() {
  const s = useSettings()
  const entries = useLiveQuery(async () => live(await db.body.orderBy('at').toArray()), [])
  const photos = useLiveQuery(() => db.photos.orderBy('at').reverse().toArray(), [])
  const [range, setRange] = useState<Range>('month')
  const [kp, setKp] = useState<'weight' | string | null>(null)
  const [del, setDel] = useState<number | null>(null)
  const [view, setView] = useState<number | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const urls = useMemo(() => new Map((photos ?? []).map((p) => [p.id, URL.createObjectURL(p.blob)])), [photos])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])

  if (!s || !entries) return <Screen title="Body" pushed><Skeleton h={300} r={28} /></Screen>

  const unit = s.weightUnit
  const len = unit === 'lb' ? 'in' : 'cm'
  const toLen = (cm: number) => (len === 'in' ? cm / CM_PER_IN : cm)
  const weights = entries.filter((e) => e.weightKg != null)
  const latest = weights[weights.length - 1]
  const inRange = weights.filter((e) => e.at >= rangeStart(range))
  const first = inRange[0]
  const diff = latest && first ? latest.weightKg! - first.weightKg! : 0
  const lastPart = (key: string) => [...entries].reverse().find((e) => e.measurements?.[key] != null)
  const part = PARTS.find((p) => p.key === kp)
  const viewing = photos?.find((p) => p.id === view)

  const addPhoto = async (f: File | undefined) => {
    if (!f) return
    try {
      const now = Date.now()
      await db.photos.add({ id: newId(now), at: now, blob: await shrink(f) })
      toast('📷', 'Photo saved on this device')
    } catch { toast('⚠️', "Couldn't read that photo") }
  }

  return (
    <Screen title="Body" pushed>
      <Card hero glassy>
        {latest ? (
          <>
            <div className="row-h between">
              <div>
                <div className="sub">Weight · {fmtDate(latest.at)}</div>
                <div className="hero-num"><AnimatedNumber value={toDisplayWeight(latest.weightKg!, unit)} decimals={1} /> <span className="kp-unit">{unit}</span></div>
              </div>
              {inRange.length > 1 && <span className="delta">{diff <= 0 ? '▼' : '▲'} {trimNum(Math.abs(toDisplayWeight(diff, unit)))} {unit}</span>}
            </div>
            {inRange.length >= 2
              ? <LineChart key={range} points={inRange.map((e) => e.weightKg!)} label="Body weight trend" />
              : <p className="sub" style={{ margin: '14px 0 4px' }}>Log a few more days to see your trend.</p>}
            <div style={{ marginTop: 14 }}>
              <Segmented label="Period" value={range} onChange={setRange} options={[{ id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }, { id: 'all', label: 'All' }]} />
            </div>
          </>
        ) : (
          <Empty emoji="⚖️" title="No weight yet" text="Log your weight now and then — the trend matters more than any single day." />
        )}
        <Btn variant="primary" block style={{ marginTop: 14 }} onClick={() => setKp('weight')}>⚖️ Log weight</Btn>
      </Card>

      {weights.length > 0 && (
        <>
          <SectionTitle>Recent</SectionTitle>
          <List>
            {[...weights].reverse().slice(0, 6).map((e) => (
              <Row
                key={e.id} emoji="⚖️" title={<span className="num">{trimNum(toDisplayWeight(e.weightKg!, unit))} {unit}</span>}
                sub={new Date(e.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
                end={<span style={{ color: 'var(--text-3)' }}><Icon name="trash" size={18} /></span>} onClick={() => setDel(e.id)}
              />
            ))}
          </List>
        </>
      )}

      <SectionTitle>Measurements</SectionTitle>
      <List>
        {PARTS.map((p) => {
          const e = lastPart(p.key)
          return (
            <Row
              key={p.key} emoji={p.emoji} title={p.label} sub={e ? fmtDate(e.at) : 'Not measured yet'}
              end={e ? <span className="num">{trimNum(toLen(e.measurements![p.key]))} {len}</span> : 'Add'} chevron onClick={() => setKp(p.key)}
            />
          )
        })}
      </List>

      <SectionTitle>Photos</SectionTitle>
      <Rise className="photos">
        <button type="button" className="photo add" aria-label="Add progress photo" onClick={() => file.current?.click()}><Icon name="plus" size={26} stroke={2} /></button>
        {(photos ?? []).map((p) => (
          <button key={p.id} type="button" className="photo" aria-label={`Photo from ${fmtDate(p.at)}`} onClick={() => setView(p.id)}>
            <img src={urls.get(p.id)} alt="" /><span>{fmtDate(p.at)}</span>
          </button>
        ))}
      </Rise>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void addPhoto(e.target.files?.[0]); e.target.value = '' }} />
      <p className="sub" style={{ textAlign: 'center', marginTop: 12 }}>🔒 Photos stay on this device only — never synced or backed up.</p>

      <KeypadSheet
        open={kp === 'weight'} onClose={() => setKp(null)} title="Body weight" unit={unit} decimals={1}
        initial={latest ? Number(trimNum(toDisplayWeight(latest.weightKg!, unit))) : undefined}
        onSubmit={(v) => { void logWeight(fromDisplayWeight(v, unit)); toast('⚖️', `${trimNum(v)} ${unit} logged`) }}
      />
      <KeypadSheet
        open={!!part} onClose={() => setKp(null)} title={part?.label ?? ''} unit={len} decimals={1}
        initial={part && lastPart(part.key) ? Number(trimNum(toLen(lastPart(part.key)!.measurements![part.key]))) : undefined}
        onSubmit={(v) => {
          if (!part) return
          const now = Date.now()
          void db.body.add({ id: newId(now), at: now, mt: now, measurements: { [part.key]: len === 'in' ? v * CM_PER_IN : v } })
          toast('📏', `${part.label} ${trimNum(v)} ${len}`)
        }}
      />
      <Confirm
        open={del !== null} onClose={() => setDel(null)} title="Delete this entry?" text="This weight entry will be removed." action="Delete entry"
        onConfirm={() => { if (del !== null) void db.body.update(del, { del: 1, mt: Date.now() }) }}
      />
      <Sheet open={!!viewing} onClose={() => setView(null)} title={viewing ? fmtDate(viewing.at) : ''} full>
        {viewing && (
          <>
            <img src={urls.get(viewing.id)} alt="Progress photo" style={{ width: '100%', borderRadius: 16, display: 'block' }} />
            <Btn variant="danger" block style={{ marginTop: 14 }} onClick={() => { void db.photos.delete(viewing.id); setView(null) }}>Delete photo</Btn>
          </>
        )}
      </Sheet>
    </Screen>
  )
}

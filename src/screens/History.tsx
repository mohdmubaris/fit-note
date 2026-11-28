import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { SetRow, Workout } from '../db/types'
import { activeWorkout, discardWorkout, live, removeSet, repeatWorkout, updateSet } from '../db/workouts'
import { groupLabel } from '../logic/stats'
import { volumeKg } from '../logic/workoutMath'
import { fmtBig, fmtDuration, fromDisplayWeight, lbToKg, toDisplayWeight, trimNum } from '../logic/units'
import { nav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Btn, Card, Empty, Label, List, Row, Skeleton } from '../ui/basics'
import { Confirm, Sheet } from '../ui/Sheet'
import { toast } from '../ui/feedback'
import { Stepper, modeOf, setText } from './workout/Workout'

const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const minutes = (w: Workout) => Math.max(1, Math.round(((w.endedAt ?? w.startedAt) - w.startedAt) / 60000))

export function workoutLine(w: Workout): string {
  return `${fmtDate(w.startedAt)} · ${minutes(w)} min${w.kcal ? ` · ${w.kcal} kcal` : ''}`
}

export function HistoryList() {
  const workouts = useLiveQuery(async () => live(await db.workouts.orderBy('startedAt').reverse().toArray()).filter((w) => w.endedAt), [])
  if (!workouts) return <Screen title="History" pushed><Skeleton h={220} r={20} /></Screen>

  const groups: { label: string; items: Workout[] }[] = []
  for (const w of workouts) {
    const label = groupLabel(w.startedAt)
    const g = groups[groups.length - 1]
    if (g?.label === label) g.items.push(w)
    else groups.push({ label, items: [w] })
  }

  return (
    <Screen title="History" pushed>
      {workouts.length === 0 && (
        <Card glassy hero><Empty emoji="🗓️" title="No workouts yet" text="Your finished workouts will be listed here." action="Start a workout" onAction={() => nav.go('workout')} /></Card>
      )}
      {groups.map((g) => (
        <div key={g.label}>
          <Label>{g.label} · {g.items.length} {g.items.length === 1 ? 'workout' : 'workouts'}</Label>
          <List>
            {g.items.map((w) => (
              <Row key={w.id} emoji="✅" title={w.name} sub={workoutLine(w)} chevron onClick={() => nav.push(() => <WorkoutDetail id={w.id} />)} />
            ))}
          </List>
        </div>
      ))}
    </Screen>
  )
}

export function WorkoutDetail({ id }: { id: number }) {
  const s = useSettings()
  const data = useLiveQuery(async () => {
    const w = await db.workouts.get(id)
    if (!w || w.del) return null
    const sets = live(await db.sets.where('workoutId').equals(id).sortBy('order')).filter((x) => x.done)
    const exs = await db.exercises.bulkGet([...new Set([...w.order, ...sets.map((x) => x.exerciseId)])])
    return { w, sets, exs }
  }, [id])
  const [edit, setEdit] = useState<number | null>(null)
  const [del, setDel] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  if (!s || data === undefined) return <Screen title="Workout" pushed><Skeleton h={240} r={20} /></Screen>
  if (data === null) return <Screen title="Workout" pushed><Empty emoji="👋" title="Workout removed" text="This workout is no longer in your history." /></Screen>

  const { w, sets, exs } = data
  const unit = s.weightUnit
  const order = [...new Set([...w.order, ...sets.map((x) => x.exerciseId)])]
  const editing = sets.find((x) => x.id === edit)
  const step = unit === 'lb' ? 5 : 2.5
  const dispW = (kg: number) => Number(trimNum(toDisplayWeight(kg, unit), 2))
  const patch = (p: Partial<SetRow>) => { if (editing) void updateSet(editing.id, p) }

  const repeat = async () => {
    if (await activeWorkout()) { toast('🏋️', 'Finish your current workout first'); nav.go('workout'); return }
    await repeatWorkout(w, unit === 'lb' ? lbToKg(5) : 2.5)
    nav.go('workout')
  }

  return (
    <Screen title={w.name} pushed>
      <p className="sub" style={{ margin: '4px 2px 12px' }}>{fmtDate(w.startedAt)} · {new Date(w.startedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</p>
      <div className="stats">
        <div className="stat" style={{ background: 'var(--card)' }}><b>{fmtDuration(((w.endedAt ?? w.startedAt) - w.startedAt) / 1000)}</b><span>⏱ Duration</span></div>
        <div className="stat" style={{ background: 'var(--card)' }}><b>{fmtBig(volumeKg(sets), unit)}</b><span>🏋️ Volume</span></div>
        <div className="stat" style={{ background: 'var(--card)' }}><b>{sets.filter((x) => !x.warm).length}</b><span>✅ Sets</span></div>
        <div className="stat" style={{ background: 'var(--card)' }}><b>{w.kcal ?? 0} kcal</b><span>🔥 Burned (estimate)</span></div>
      </div>

      {order.map((exId) => {
        const e = exs.find((x) => x?.id === exId)
        const mine = sets.filter((x) => x.exerciseId === exId)
        if (!e || mine.length === 0) return null
        let n = 0
        return (
          <div key={exId}>
            <Label>{e.emoji} {e.name}</Label>
            <List>
              {mine.map((x) => (
                <Row
                  key={x.id} title={<span className="num">{x.warm ? 'Warm-up' : `Set ${++n}`}</span>}
                  end={<><b className="num" style={{ color: 'var(--text)' }}>{setText(x, s)}{modeOf(x) === 'reps' && (x.kg ?? 0) > 0 ? ` ${unit}` : ''}</b>{x.isPR ? <span className="tag" style={{ ['--c' as string]: 'var(--purple)' }}>PR</span> : null}</>}
                  chevron onClick={() => setEdit(x.id)}
                />
              ))}
            </List>
            {w.exNotes?.[exId] && <p className="sub" style={{ margin: '8px 18px 0' }}>📝 {w.exNotes[exId]}</p>}
          </div>
        )
      })}

      <Label>Note</Label>
      <List><Row emoji="📝" title={w.notes || 'Add a note'} chevron onClick={() => setNote(w.notes ?? '')} /></List>

      <div className="stack" style={{ gap: 10, marginTop: 22 }}>
        <Btn variant="primary" block onClick={() => void repeat()}>🔁 Repeat this workout</Btn>
        <Btn variant="danger" block onClick={() => setDel(true)}>Delete workout</Btn>
      </div>

      <Sheet open={!!editing} onClose={() => setEdit(null)} title="Edit set">
        {editing && (
          <>
            {modeOf(editing) === 'reps' && (
              <>
                <Stepper
                  label="Weight" value={String(dispW(editing.kg ?? 0))} unit={unit}
                  onMinus={() => patch({ kg: fromDisplayWeight(Math.max(0, dispW(editing.kg ?? 0) - step), unit) })}
                  onPlus={() => patch({ kg: fromDisplayWeight(dispW(editing.kg ?? 0) + step, unit) })} onTap={() => {}}
                />
                <Stepper
                  label="Reps" value={String(editing.reps ?? 0)} unit=""
                  onMinus={() => patch({ reps: Math.max(1, (editing.reps ?? 1) - 1) })} onPlus={() => patch({ reps: (editing.reps ?? 0) + 1 })} onTap={() => {}}
                />
              </>
            )}
            {modeOf(editing) !== 'reps' && (
              <Stepper
                label="Time" value={fmtDuration(editing.seconds ?? 0)} unit=""
                onMinus={() => patch({ seconds: Math.max(5, (editing.seconds ?? 0) - (modeOf(editing) === 'cardio' ? 60 : 5)) })}
                onPlus={() => patch({ seconds: (editing.seconds ?? 0) + (modeOf(editing) === 'cardio' ? 60 : 5) })} onTap={() => {}}
              />
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <Btn variant="danger" style={{ flex: 1 }} onClick={() => { void removeSet(editing.id); setEdit(null) }}>Delete set</Btn>
              <Btn variant="primary" style={{ flex: 2 }} onClick={() => setEdit(null)}>Done</Btn>
            </div>
          </>
        )}
      </Sheet>

      <Sheet open={note !== null} onClose={() => setNote(null)} title="Workout note">
        <textarea className="note" autoFocus placeholder="How did it go?" aria-label="Workout note" value={note ?? ''} onChange={(e) => setNote(e.target.value)} />
        <Btn variant="primary" block style={{ marginTop: 12 }} onClick={() => { void db.workouts.update(id, { notes: (note ?? '').trim(), mt: Date.now() }); setNote(null) }}>Save note</Btn>
      </Sheet>

      <Confirm
        open={del} onClose={() => setDel(false)} title="Delete workout?" text="This workout and its sets will be removed from your history." action="Delete workout"
        onConfirm={() => { void discardWorkout(w); nav.pop(); toast('🗑️', 'Workout deleted') }}
      />
    </Screen>
  )
}

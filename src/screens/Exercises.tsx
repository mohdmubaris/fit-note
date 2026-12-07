import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'framer-motion'
import { db } from '../db/db'
import { newId } from '../db/ids'
import { MUSCLES } from '../db/seed/exercises'
import type { Equipment, ExerciseKind, Muscle, SetRow } from '../db/types'
import { live } from '../db/workouts'
import { bestSet, epley1RM, perfKind } from '../logic/pr'
import { sessionSeries } from '../logic/stats'
import { toDisplayWeight, trimNum } from '../logic/units'
import { nav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Screen } from '../ui/Screen'
import { Btn, Card, Chip, Empty, IconBtn, Label, List, Rise, Row, SectionTitle, Skeleton } from '../ui/basics'
import { LineChart } from '../ui/charts'
import { Icon } from '../ui/Icon'
import { Confirm, Sheet } from '../ui/Sheet'
import { toast } from '../ui/feedback'
import { bouncy, haptic } from '../ui/motion'
import { WorkoutDetail } from './History'
import { ExerciseVisual, HowTo, hasDemo } from '../ui/ExerciseDemo'
import { ExerciseIcon } from '../ui/ExerciseAnim'
import { setText } from './workout/Workout'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const KINDS: { id: ExerciseKind; label: string }[] = [
  { id: 'strength', label: '🏋️ Strength' }, { id: 'bodyweight', label: '🤸 Bodyweight' }, { id: 'cardio', label: '🏃 Cardio' }, { id: 'stretch', label: '🧘 Stretch' },
]
const EQUIPMENT: Equipment[] = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'other']
const EMOJI = ['🏋️', '💪', '🤸', '🦵', '🔥', '🏃', '🚴', '🧘', '🔗', '⚙️', '🔔', '⭐']

function Heart({ on }: { on: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20s-7.5-4.6-7.5-10.200A4.300 4.300 0 0 1 12 7.500a4.300 4.300 0 0 1 7.500 2.300C19.500 15.400 12 20 12 20Z" />
    </svg>
  )
}

export function Library() {
  const all = useLiveQuery(async () => (await db.exercises.toArray()).filter((e) => !e.del && !e.archived).sort((a, b) => a.name.localeCompare(b.name)), [])
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<ExerciseKind | 'all' | 'fav' | 'custom'>('all')
  const [muscle, setMuscle] = useState<Muscle | 'all'>('all')
  const [create, setCreate] = useState(false)

  const list = useMemo(() => {
    const text = q.trim().toLowerCase()
    return (all ?? []).filter((e) =>
      (!text || e.name.toLowerCase().includes(text) || e.equipment.includes(text) || e.muscles.some((m) => m.includes(text))) &&
      (kind === 'all' || (kind === 'fav' ? !!e.fav : kind === 'custom' ? !!e.custom : e.kind === kind)) &&
      (muscle === 'all' || e.muscles.includes(muscle)))
  }, [all, q, kind, muscle])

  return (
    <Screen title="Exercises" pushed right={<IconBtn label="New exercise" onClick={() => setCreate(true)}><Icon name="plus" size={20} stroke={2.4} /></IconBtn>}>
      <Rise className="search" style={{ marginTop: 6 }}>
        <Icon name="search" size={20} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${all?.length ?? ''} exercises`} aria-label="Search exercises" />
      </Rise>
      <Rise className="chips" style={{ marginBottom: 10 }}>
        <Chip on={kind === 'all'} onClick={() => setKind('all')}>All</Chip>
        <Chip on={kind === 'fav'} onClick={() => setKind('fav')}>⭐ Favourites</Chip>
        {KINDS.map((k) => <Chip key={k.id} on={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</Chip>)}
        <Chip on={kind === 'custom'} onClick={() => setKind('custom')}>✏️ Mine</Chip>
      </Rise>
      <Rise className="chips">
        <Chip on={muscle === 'all'} color="var(--purple)" onClick={() => setMuscle('all')}>Any muscle</Chip>
        {MUSCLES.map((m) => <Chip key={m.id} on={muscle === m.id} color="var(--purple)" onClick={() => setMuscle(m.id)}>{m.label}</Chip>)}
      </Rise>

      {!all ? <Skeleton h={300} r={20} /> : list.length === 0 ? (
        <Card style={{ marginTop: 16 }}><Empty emoji="🔍" title="Nothing found" text="Try another word or filter — or make your own." action="New exercise" onAction={() => setCreate(true)} /></Card>
      ) : (
        <>
          <Label>{list.length} {list.length === 1 ? 'exercise' : 'exercises'}</Label>
          <List>
            {list.slice(0, 120).map((e) => (
              <Row
                key={e.id} icon={<ExerciseIcon id={e.id} emoji={e.emoji} size={40} />} color="transparent" title={e.name} sub={`${cap(e.muscles[0])} · ${cap(e.equipment)}`}
                end={e.fav ? <span className="heart"><Heart on /></span> : undefined}
                chevron onClick={() => nav.push(() => <ExerciseDetail id={e.id} />)}
              />
            ))}
          </List>
        </>
      )}
      <NewExercise open={create} onClose={() => setCreate(false)} />
    </Screen>
  )
}

function NewExercise({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('🏋️')
  const [kind, setKind] = useState<ExerciseKind>('strength')
  const [muscle, setMuscle] = useState<Muscle>('chest')
  const [equipment, setEquipment] = useState<Equipment>('barbell')

  const save = async () => {
    const clean = name.trim()
    if (!clean) return
    const now = Date.now()
    await db.exercises.add({ id: newId(now), mt: now, name: clean, emoji, muscles: [kind === 'cardio' ? 'cardio' : muscle], equipment, kind, custom: 1, archived: 0 })
    toast('✨', `${clean} added`)
    setName('')
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title="New exercise" full>
      <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Landmine Press" aria-label="Exercise name" maxLength={60} />
      <div className="label" style={{ margin: '16px 4px 8px' }}>Icon</div>
      <div className="chips wrap">{EMOJI.map((x) => <Chip key={x} on={emoji === x} onClick={() => setEmoji(x)} aria-label={`Icon ${x}`}>{x}</Chip>)}</div>
      <div className="label" style={{ margin: '16px 4px 8px' }}>Type</div>
      <div className="chips wrap">{KINDS.map((k) => <Chip key={k.id} on={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</Chip>)}</div>
      {kind !== 'cardio' && (
        <>
          <div className="label" style={{ margin: '16px 4px 8px' }}>Main muscle</div>
          <div className="chips wrap">{MUSCLES.filter((m) => m.id !== 'cardio').map((m) => <Chip key={m.id} on={muscle === m.id} color="var(--purple)" onClick={() => setMuscle(m.id)}>{m.label}</Chip>)}</div>
        </>
      )}
      <div className="label" style={{ margin: '16px 4px 8px' }}>Equipment</div>
      <div className="chips wrap">{EQUIPMENT.map((x) => <Chip key={x} on={equipment === x} color="var(--orange)" onClick={() => setEquipment(x)}>{cap(x)}</Chip>)}</div>
      <Btn variant="primary" block disabled={!name.trim()} style={{ marginTop: 20 }} onClick={() => void save()}>Add exercise</Btn>
    </Sheet>
  )
}

export function ExerciseDetail({ id }: { id: number }) {
  const s = useSettings()
  const data = useLiveQuery(async () => {
    const ex = await db.exercises.get(id)
    if (!ex) return null
    const sets = live(await db.sets.where('[exerciseId+done]').equals([id, 1]).toArray())
    const workouts = await db.workouts.bulkGet([...new Set(sets.map((x) => x.workoutId))])
    const ok = new Set(workouts.filter((w) => w && !w.del && w.endedAt).map((w) => w!.id))
    return { ex, sets: sets.filter((x) => ok.has(x.workoutId)), names: new Map(workouts.filter((w) => w).map((w) => [w!.id, w!])) }
  }, [id])
  const [del, setDel] = useState(false)

  if (!s || data === undefined) return <Screen title="Exercise" pushed><Skeleton h={260} r={20} /></Screen>
  if (data === null) return <Screen title="Exercise" pushed><Empty emoji="👋" title="Exercise removed" text="This exercise no longer exists." /></Screen>

  const { ex, sets } = data
  const unit = s.weightUnit
  const best = bestSet(sets)
  const loaded = best && perfKind(best) === 'load'
  const series = sessionSeries(sets)
  const first = series[0]
  const last = series[series.length - 1]
  const byWorkout = (wid: number): SetRow[] => sets.filter((x) => x.workoutId === wid && !x.warm).sort((a, b) => a.order - b.order)
  const fmtScore = (v: number) => (loaded ? `${trimNum(toDisplayWeight(v, unit))} ${unit}` : trimNum(v))
  const toggleFav = () => { haptic(); void db.exercises.update(id, { fav: ex.fav ? 0 : 1, mt: Date.now() }) }

  return (
    <Screen
      title={ex.name} pushed
      right={<IconBtn label={ex.fav ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={!!ex.fav} onClick={toggleFav}><span className={ex.fav ? 'heart' : ''}><Heart on={!!ex.fav} /></span></IconBtn>}
    >
      <Rise className="row-h" style={{ margin: '6px 0 16px' }}>
        <motion.span style={{ display: 'grid' }} initial={{ scale: 0.5, rotate: -15 }} animate={{ scale: 1, rotate: 0 }} transition={bouncy} aria-hidden="true"><ExerciseIcon id={ex.id} emoji={ex.emoji} size={60} /></motion.span>
        <div className="grow">
          <h1 className="title">{ex.name}</h1>
          <div className="chips wrap" style={{ gap: 6, marginTop: 6 }}>
            {ex.muscles.map((m, i) => <span key={m} className="tag" style={{ ['--c' as string]: i ? 'var(--teal)' : 'var(--purple)' }}>{m}</span>)}
            <span className="tag" style={{ ['--c' as string]: 'var(--orange)' }}>{ex.equipment}</span>
          </div>
        </div>
      </Rise>

      <Rise><ExerciseVisual id={ex.id} name={ex.name} /></Rise>
      {hasDemo(ex.id) && <><SectionTitle>How to do it</SectionTitle><Card><HowTo id={ex.id} /></Card></>}
      <div style={{ height: 14 }} />

      {sets.length === 0 ? (
        <Card><Empty emoji="🌱" title="Not done yet" text="Log this exercise in a workout and your best set, 1RM and history appear here." /></Card>
      ) : (
        <>
          <Rise className="stats">
            <div className="stat" style={{ background: 'var(--card)' }}><b>{best ? setText(best, s) : '—'}</b><span>🏆 Best set</span></div>
            <div className="stat" style={{ background: 'var(--card)' }}><b>{loaded ? fmtScore(epley1RM(best.kg!, best.reps!)) : '—'}</b><span>📐 Est. 1RM</span></div>
            <div className="stat" style={{ background: 'var(--card)' }}><b>{series.length}</b><span>📅 Sessions</span></div>
            <div className="stat" style={{ background: 'var(--card)' }}><b>{first && last && series.length > 1 ? `${last.value >= first.value ? '+' : '−'}${fmtScore(Math.abs(last.value - first.value))}` : '—'}</b><span>📈 Since first time</span></div>
          </Rise>

          {series.length >= 2 && (
            <Card style={{ marginTop: 14 }}>
              <div className="sub">{loaded ? 'Estimated 1RM per session' : 'Best per session'}</div>
              <LineChart points={series.map((p) => p.value)} color="var(--purple)" label="Progress per session" />
            </Card>
          )}

          <SectionTitle>History</SectionTitle>
          <List>
            {[...series].reverse().slice(0, 30).map((p) => (
              <Row
                key={p.workoutId} emoji="📅"
                title={new Date(p.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
                sub={byWorkout(p.workoutId).map((x) => setText(x, s)).join(' · ')}
                end={byWorkout(p.workoutId).some((x) => x.isPR) ? <span className="tag" style={{ ['--c' as string]: 'var(--purple)' }}>PR</span> : undefined}
                chevron onClick={() => nav.push(() => <WorkoutDetail id={p.workoutId} />)}
              />
            ))}
          </List>
        </>
      )}

      {ex.custom ? <Btn variant="danger" block style={{ marginTop: 22 }} onClick={() => setDel(true)}>Delete exercise</Btn> : null}
      <Confirm
        open={del} onClose={() => setDel(false)} title={`Delete ${ex.name}?`} text="It leaves your library. Workouts you already logged keep their sets." action="Delete exercise"
        onConfirm={() => { void db.exercises.update(id, { archived: 1, mt: Date.now() }); nav.pop(); toast('🗑️', 'Exercise deleted') }}
      />
    </Screen>
  )
}

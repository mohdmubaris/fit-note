import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AnimatePresence, motion } from 'framer-motion'
import { db } from '../db/db'
import { newId } from '../db/ids'
import { isTimed } from '../db/seed/exercises'
import type { Plan, PlanDay, PlanItem } from '../db/types'
import { estimateMinutes } from '../logic/nextDay'
import { fmtDuration } from '../logic/units'
import { nav } from '../state/nav'
import { Screen } from '../ui/Screen'
import { Btn, Chip, Label } from '../ui/basics'
import { Icon } from '../ui/Icon'
import { Confirm, Sheet } from '../ui/Sheet'
import { toast } from '../ui/feedback'
import { haptic, softSpring, spring } from '../ui/motion'
import { ExercisePicker } from './workout/ExercisePicker'
import { ExerciseIcon } from '../ui/ExerciseAnim'
import { Stepper } from './workout/Workout'

const EMOJI = ['🏋️', '💪', '🔁', '🧍', '↕️', '🌱', '🏠', '🔥', '⚡', '🦵', '🏃', '⭐']
export interface PlanDraft { name: string; emoji: string; days: PlanDay[] }

/** Why a draft can't be saved yet, or null when it is fine. */
export function planProblem(d: PlanDraft): string | null {
  if (!d.name.trim()) return 'Give your plan a name'
  if (d.days.length === 0) return 'Add at least one day'
  const empty = d.days.find((x) => x.items.length === 0)
  if (empty) return `Add an exercise to ${empty.name.trim() || 'each day'}`
  return null
}

const move = <T,>(list: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= list.length) return list
  const out = [...list]
  out.splice(to, 0, ...out.splice(from, 1))
  return out
}

export function PlanBuilder({ planId, from }: { planId?: number; from?: PlanDraft }) {
  const existing = useLiveQuery(async () => (planId ? (await db.plans.get(planId)) ?? null : null), [planId])
  const exs = useLiveQuery(async () => new Map((await db.exercises.toArray()).map((e) => [e.id, e])), [])
  const [draft, setDraft] = useState<PlanDraft | null>(planId ? null : from ?? { name: '', emoji: '🏋️', days: [{ name: 'Day 1', items: [] }] })
  const [pickDay, setPickDay] = useState<number | null>(null)
  const [edit, setEdit] = useState<{ day: number; item: number } | null>(null)
  const [del, setDel] = useState(false)

  if (planId && existing && !draft) setDraft({ name: existing.name, emoji: existing.emoji, days: existing.days })
  if (!draft || !exs) return <Screen title="Plan" pushed>{null}</Screen>

  const setDays = (fn: (days: PlanDay[]) => PlanDay[]) => setDraft({ ...draft, days: fn(draft.days) })
  const setDay = (i: number, patch: Partial<PlanDay>) => setDays((days) => days.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  const setItem = (patch: Partial<PlanItem>) => {
    if (!edit) return
    haptic()
    setDay(edit.day, { items: draft.days[edit.day].items.map((it, j) => (j === edit.item ? { ...it, ...patch } : it)) })
  }
  const problem = planProblem(draft)
  const editing = edit ? draft.days[edit.day]?.items[edit.item] : undefined
  const editingEx = editing ? exs.get(editing.exerciseId) : undefined
  const timed = editingEx ? isTimed(editingEx) || editingEx.kind === 'cardio' : false

  const save = async () => {
    if (problem) { toast('✏️', problem); return }
    const now = Date.now()
    const clean = { name: draft.name.trim(), emoji: draft.emoji, days: draft.days.map((d, i) => ({ ...d, name: d.name.trim() || `Day ${i + 1}` })) }
    if (planId) await db.plans.update(planId, { ...clean, mt: now })
    else {
      await db.transaction('rw', db.plans, async () => {
        await db.plans.where('active').equals(1).modify({ active: 0, mt: now })
        await db.plans.add({ id: newId(now), mt: now, ...clean, active: 1 } satisfies Plan)
      })
    }
    haptic('success')
    toast('🗓️', planId ? 'Plan saved' : `${clean.name} is your plan`)
    nav.pop()
  }

  return (
    <Screen title={planId ? 'Edit plan' : 'New plan'} pushed>
      <Label>Name</Label>
      <input className="field" style={{ background: 'var(--card)' }} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. My 4-day split" aria-label="Plan name" maxLength={50} />
      <div className="chips" style={{ marginTop: 10 }}>
        {EMOJI.map((x) => <Chip key={x} on={draft.emoji === x} onClick={() => setDraft({ ...draft, emoji: x })} aria-label={`Icon ${x}`}>{x}</Chip>)}
      </div>

      <AnimatePresence initial={false}>
        {draft.days.map((d, di) => (
          <motion.div key={di} layout initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} transition={softSpring}>
            <div className="row-h between" style={{ margin: '22px 4px 8px' }}>
              <span className="label" style={{ margin: 0 }}>Day {di + 1}{d.items.length ? ` · ~${estimateMinutes(d)} min` : ''}</span>
              <span className="row-h" style={{ gap: 4 }}>
                <button type="button" className="sc act" aria-label={`Move day ${di + 1} up`} disabled={di === 0} onClick={() => setDays((days) => move(days, di, di - 1))}>↑</button>
                <button type="button" className="sc act" aria-label={`Move day ${di + 1} down`} disabled={di === draft.days.length - 1} onClick={() => setDays((days) => move(days, di, di + 1))}>↓</button>
                {draft.days.length > 1 && <button type="button" className="sc act" aria-label={`Remove day ${di + 1}`} onClick={() => setDays((days) => days.filter((_, j) => j !== di))}>✕</button>}
              </span>
            </div>
            <div className="list">
              <div className="row noicon" style={{ padding: '6px 10px' }}>
                <input className="field" style={{ background: 'none', fontWeight: 600 }} value={d.name} onChange={(e) => setDay(di, { name: e.target.value })} placeholder={`Day ${di + 1} name`} aria-label={`Day ${di + 1} name`} maxLength={40} />
              </div>
              {d.items.map((it, ii) => {
                const e = exs.get(it.exerciseId)
                return (
                  <div key={`${it.exerciseId}-${ii}`} className="row" style={{ padding: 0 }}>
                    <button type="button" className="row" style={{ flex: 1, minWidth: 0 }} onClick={() => setEdit({ day: di, item: ii })}>
                      <ExerciseIcon id={it.exerciseId} emoji={e?.emoji ?? '🏋️'} size={36} />
                      <span className="grow">
                        <span className="row-title" style={{ display: 'block' }}>{e?.name ?? 'Exercise'}</span>
                        <span className="row-sub num" style={{ display: 'block' }}>{it.sets} × {it.reps > 0 ? it.reps : 'time'} · rest {fmtDuration(it.rest)}</span>
                      </span>
                    </button>
                    <button type="button" aria-label={`Move ${e?.name ?? 'exercise'} up`} style={{ width: 40, height: 56, color: 'var(--text-3)' }} disabled={ii === 0} onClick={() => setDay(di, { items: move(d.items, ii, ii - 1) })}>↑</button>
                    <button type="button" aria-label={`Remove ${e?.name ?? 'exercise'}`} style={{ width: 44, height: 56, display: 'grid', placeItems: 'center', color: 'var(--text-3)' }} onClick={() => setDay(di, { items: d.items.filter((_, j) => j !== ii) })}><Icon name="x" size={16} stroke={2.4} /></button>
                  </div>
                )
              })}
              <button type="button" className="row" onClick={() => setPickDay(di)}>
                <span className="row-emoji" aria-hidden="true">➕</span><span className="row-title" style={{ color: 'var(--accent)' }}>Add exercise</span>
              </button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      <Btn block style={{ marginTop: 16 }} onClick={() => setDays((days) => [...days, { name: `Day ${days.length + 1}`, items: [] }])}>+ Add day</Btn>
      <motion.div style={{ marginTop: 22 }} animate={{ opacity: problem ? 0.6 : 1 }} transition={spring}>
        <Btn variant="primary" block onClick={() => void save()}>{planId ? 'Save plan' : 'Save and use this plan'}</Btn>
      </motion.div>
      {problem && <p className="sub" style={{ textAlign: 'center', marginTop: 8 }}>{problem}</p>}
      {planId ? <Btn variant="danger" block style={{ marginTop: 10 }} onClick={() => setDel(true)}>Delete plan</Btn> : null}

      <ExercisePicker
        open={pickDay !== null} onClose={() => setPickDay(null)} exclude={pickDay !== null ? draft.days[pickDay]?.items.map((i) => i.exerciseId) : []}
        onPick={(e) => {
          if (pickDay === null) return
          const item: PlanItem = { exerciseId: e.id, sets: e.kind === 'cardio' ? 1 : 3, reps: isTimed(e) || e.kind === 'cardio' ? 0 : 10, rest: e.kind === 'cardio' ? 0 : 90 }
          setDay(pickDay, { items: [...draft.days[pickDay].items, item] })
        }}
      />

      <Sheet open={!!editing} onClose={() => setEdit(null)} title={editingEx?.name ?? 'Exercise'}>
        {editing && (
          <>
            <Stepper label="Sets" value={String(editing.sets)} unit="" onMinus={() => setItem({ sets: Math.max(1, editing.sets - 1) })} onPlus={() => setItem({ sets: Math.min(12, editing.sets + 1) })} onTap={() => {}} />
            {!timed && <Stepper label="Reps" value={String(editing.reps)} unit="" onMinus={() => setItem({ reps: Math.max(1, editing.reps - 1) })} onPlus={() => setItem({ reps: Math.min(100, editing.reps + 1) })} onTap={() => {}} />}
            <Stepper label="Rest" value={fmtDuration(editing.rest)} unit="" onMinus={() => setItem({ rest: Math.max(0, editing.rest - 15) })} onPlus={() => setItem({ rest: Math.min(600, editing.rest + 15) })} onTap={() => {}} />
            <Btn variant="primary" block style={{ marginTop: 14 }} onClick={() => setEdit(null)}>Done</Btn>
          </>
        )}
      </Sheet>

      <Confirm
        open={del} onClose={() => setDel(false)} title="Delete this plan?" text="Workouts you already logged stay in your history." action="Delete plan"
        onConfirm={() => { if (planId) void db.plans.update(planId, { del: 1, active: 0, mt: Date.now() }); nav.pop(); toast('🗑️', 'Plan deleted') }}
      />
    </Screen>
  )
}

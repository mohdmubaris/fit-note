import { db, type FitDB } from './db'
import { newId } from './ids'
import { isTimed } from './seed/exercises'
import type { Exercise, Plan, SetRow, Workout } from './types'
import { isPR } from '../logic/pr'
import { estimateKcal, suggestKg, volumeKg, workoutDurationMs, workoutElapsedMs } from '../logic/workoutMath'

export interface StartItem { exerciseId: number; sets: number; reps: number; rest: number }
export interface StartOptions {
  name: string
  planId?: number
  dayIndex?: number
  dayName?: string
  items: StartItem[]
  /** Weight step used for "go up next time" suggestions. */
  stepKg?: number
}

export const live = <T extends { del?: 1 }>(rows: T[]): T[] => rows.filter((r) => !r.del)

/** The workout in progress (started, not finished), if any. */
export async function activeWorkout(d: FitDB = db): Promise<Workout | undefined> {
  return d.workouts.orderBy('startedAt').reverse().filter((w) => !w.endedAt && !w.del).first()
}

/** Finished sets of an exercise from the most recent workout that had it. */
export async function lastSetsFor(exerciseId: number, d: FitDB = db, excludeWorkoutId?: number): Promise<SetRow[]> {
  const rows = live(await d.sets.where('[exerciseId+done]').equals([exerciseId, 1]).toArray())
    .filter((s) => s.workoutId !== excludeWorkoutId)
  if (rows.length === 0) return []
  const latest = rows.reduce((a, b) => (b.at > a.at ? b : a)).workoutId
  return rows.filter((s) => s.workoutId === latest).sort((a, b) => a.order - b.order)
}

function makeSets(workoutId: number, ex: Exercise, item: StartItem, prev: SetRow[], now: number, stepKg: number, startOrder = 0): SetRow[] {
  const work = prev.filter((s) => !s.warm)
  const target = suggestKg(work, item.reps, stepKg)
  return Array.from({ length: Math.max(1, item.sets) }, (_, i): SetRow => {
    const p = work[i] ?? work[work.length - 1]
    const base = { id: newId(now), workoutId, exerciseId: ex.id, order: startOrder + i, done: 0 as const, at: now, mt: now }
    if (ex.kind === 'cardio') return { ...base, seconds: p?.seconds ?? 600, meters: p?.meters ?? 0 }
    if (isTimed(ex) || item.reps === 0) return { ...base, seconds: p?.seconds ?? 30 }
    const reps = item.reps || p?.reps || 10
    if (ex.kind === 'bodyweight') return { ...base, reps, kg: p?.kg ?? 0 }
    return { ...base, reps, kg: target ?? p?.kg ?? 0 }
  })
}

export async function startWorkout(opts: StartOptions, d: FitDB = db): Promise<number> {
  const now = Date.now()
  const id = newId(now)
  const items = opts.items.filter((it, i, all) => all.findIndex((o) => o.exerciseId === it.exerciseId) === i)
  const exs = await d.exercises.bulkGet(items.map((i) => i.exerciseId))
  const sets: SetRow[] = []
  const order: number[] = []
  const rests: Record<number, number> = {}
  for (let i = 0; i < items.length; i++) {
    const ex = exs[i]
    if (!ex) continue
    order.push(ex.id)
    rests[ex.id] = items[i].rest
    sets.push(...makeSets(id, ex, items[i], await lastSetsFor(ex.id, d), now, opts.stepKg ?? 2.5))
  }
  await d.transaction('rw', d.workouts, d.sets, async () => {
    await d.workouts.add({ id, mt: now, name: opts.name, planId: opts.planId, dayIndex: opts.dayIndex, dayName: opts.dayName, startedAt: now, order, rests })
    await d.sets.bulkAdd(sets)
  })
  return id
}

export function startPlanDay(plan: Plan, dayIndex: number, stepKg?: number, d: FitDB = db): Promise<number> {
  const day = plan.days[dayIndex]
  return startWorkout({ name: day.name, planId: plan.id, dayIndex, dayName: day.name, items: day.items, stepKg }, d)
}

/** Same exercises and set counts as an earlier workout. */
export async function repeatWorkout(w: Workout, stepKg?: number, d: FitDB = db): Promise<number> {
  const sets = live(await d.sets.where('workoutId').equals(w.id).toArray()).filter((s) => s.done && !s.warm)
  const items: StartItem[] = w.order
    .map((exerciseId) => {
      const mine = sets.filter((s) => s.exerciseId === exerciseId)
      return { exerciseId, sets: mine.length, reps: mine[0]?.reps ?? 0, rest: w.rests?.[exerciseId] ?? 90 }
    })
    .filter((it) => it.sets > 0)
  return startWorkout({ name: w.name, planId: w.planId, dayIndex: w.dayIndex, dayName: w.dayName, items, stepKg }, d)
}

export async function addExercise(w: Workout, exerciseId: number, rest: number, after?: number, d: FitDB = db): Promise<void> {
  if (w.order.includes(exerciseId)) return
  const ex = await d.exercises.get(exerciseId)
  if (!ex) return
  const now = Date.now()
  const order = [...w.order]
  const at = after != null ? order.indexOf(after) + 1 : order.length
  order.splice(at, 0, exerciseId)
  const sets = makeSets(w.id, ex, { exerciseId, sets: ex.kind === 'cardio' ? 1 : 3, reps: 10, rest }, await lastSetsFor(exerciseId, d), now, 0)
  await d.transaction('rw', d.workouts, d.sets, async () => {
    await d.workouts.update(w.id, { order, rests: { ...w.rests, [exerciseId]: rest }, mt: now })
    await d.sets.bulkAdd(sets)
  })
}

export async function removeExercise(w: Workout, exerciseId: number, d: FitDB = db): Promise<void> {
  const now = Date.now()
  await d.transaction('rw', d.workouts, d.sets, async () => {
    await d.sets.where('workoutId').equals(w.id).filter((s) => s.exerciseId === exerciseId).modify({ del: 1, mt: now })
    await d.workouts.update(w.id, { order: w.order.filter((id) => id !== exerciseId), mt: now })
  })
}

/** Swap keeps the slot; sets already done stay in history under the old exercise. */
export async function swapExercise(w: Workout, oldId: number, newId_: number, d: FitDB = db): Promise<void> {
  if (oldId === newId_ || w.order.includes(newId_)) return
  const hasDone = (await d.sets.where('workoutId').equals(w.id).filter((s) => s.exerciseId === oldId && !s.del && !!s.done).count()) > 0
  await addExercise(w, newId_, w.rests?.[oldId] ?? 90, oldId, d)
  const fresh = await d.workouts.get(w.id)
  if (!fresh) return
  if (hasDone) {
    await d.sets.where('workoutId').equals(w.id).filter((s) => s.exerciseId === oldId && !s.done).modify({ del: 1, mt: Date.now() })
  } else {
    await removeExercise(fresh, oldId, d)
  }
}

export async function updateSet(id: number, patch: Partial<SetRow>, d: FitDB = db): Promise<void> {
  await d.sets.update(id, { ...patch, mt: Date.now() })
}

export async function addSet(workoutId: number, exerciseId: number, d: FitDB = db): Promise<void> {
  const mine = live(await d.sets.where('workoutId').equals(workoutId).toArray()).filter((s) => s.exerciseId === exerciseId).sort((a, b) => a.order - b.order)
  const last = mine[mine.length - 1]
  const now = Date.now()
  await d.sets.add({
    id: newId(now), workoutId, exerciseId, order: (last?.order ?? -1) + 1, done: 0, at: now, mt: now,
    kg: last?.kg, reps: last?.reps ?? (last ? undefined : 10), seconds: last?.seconds, meters: last?.meters,
  })
}

export async function removeSet(id: number, d: FitDB = db): Promise<void> {
  await d.sets.update(id, { del: 1, mt: Date.now() })
}

/** Warm-up sets go in front of the working sets. */
export async function addWarmups(workoutId: number, exerciseId: number, warmups: { kg: number; reps: number }[], d: FitDB = db): Promise<void> {
  const now = Date.now()
  await d.transaction('rw', d.sets, async () => {
    const mine = live(await d.sets.where('workoutId').equals(workoutId).toArray()).filter((s) => s.exerciseId === exerciseId)
    for (const s of mine) await d.sets.update(s.id, { order: s.order + warmups.length, mt: now })
    await d.sets.bulkAdd(warmups.map((wu, i) => ({ id: newId(now), workoutId, exerciseId, order: i - 0, kg: wu.kg, reps: wu.reps, warm: 1 as const, done: 0 as const, at: now, mt: now })))
  })
}

/** Marks a set done and works out whether it is a personal record. */
export async function completeSet(set: SetRow, d: FitDB = db): Promise<boolean> {
  const history = live(await d.sets.where('[exerciseId+done]').equals([set.exerciseId, 1]).toArray()).filter((s) => s.id !== set.id)
  const pr = isPR(set, history)
  const now = Date.now()
  await d.sets.update(set.id, { done: 1, isPR: pr ? 1 : 0, at: now, mt: now })
  return pr
}

export async function uncompleteSet(id: number, d: FitDB = db): Promise<void> {
  await d.sets.update(id, { done: 0, isPR: 0, mt: Date.now() })
}

export interface WorkoutSummary {
  workoutId: number
  name: string
  seconds: number
  volumeKg: number
  sets: number
  kcal: number
  prs: { exerciseId: number; set: SetRow }[]
}

/** Ends the workout. Unfinished sets are dropped; with nothing logged the workout is discarded (returns null). */
export async function finishWorkout(w: Workout, bodyKg?: number, d: FitDB = db): Promise<WorkoutSummary | null> {
  const now = Date.now()
  const sets = live(await d.sets.where('workoutId').equals(w.id).toArray())
  const done = sets.filter((s) => s.done)
  if (done.length === 0) {
    await discardWorkout(w, d)
    return null
  }
  const exs = await d.exercises.bulkGet([...new Set(done.map((s) => s.exerciseId))])
  const cardio = exs.length > 0 && exs.every((e) => e?.kind === 'cardio')
  // Duration comes from the workout clock (or first set → now when the clock was never used).
  const loggedMs = done.reduce((a, s) => a + (s.seconds ?? 0), 0) * 1000
  const durationMs = workoutDurationMs(w, done.length ? Math.min(...done.map((s) => s.at)) : undefined, now, loggedMs)
  const kcal = estimateKcal(durationMs / 60000, bodyKg, cardio)
  await d.transaction('rw', d.workouts, d.sets, async () => {
    for (const s of sets) if (!s.done) await d.sets.update(s.id, { del: 1, mt: now })
    await d.workouts.update(w.id, { startedAt: now - durationMs, endedAt: now, clockStart: undefined, clockMs: durationMs, kcal, order: w.order.filter((id) => done.some((s) => s.exerciseId === id)), mt: now })
  })
  return {
    workoutId: w.id,
    name: w.name,
    seconds: Math.round(durationMs / 1000),
    volumeKg: volumeKg(done),
    sets: done.filter((s) => !s.warm).length,
    kcal,
    prs: done.filter((s) => s.isPR).map((set) => ({ exerciseId: set.exerciseId, set })),
  }
}

export async function discardWorkout(w: Workout, d: FitDB = db): Promise<void> {
  const now = Date.now()
  await d.transaction('rw', d.workouts, d.sets, async () => {
    await d.sets.where('workoutId').equals(w.id).modify({ del: 1, mt: now })
    await d.workouts.update(w.id, { del: 1, mt: now })
  })
}

/** Starts or pauses the workout clock. */
export async function toggleClock(w: Workout, d: FitDB = db): Promise<void> {
  const now = Date.now()
  if (w.clockStart != null) await d.workouts.update(w.id, { clockStart: undefined, clockMs: workoutElapsedMs(w, now), mt: now })
  else await d.workouts.update(w.id, { clockStart: now, mt: now })
}

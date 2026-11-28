import { beforeEach, describe, expect, it } from 'vitest'
import { FitDB, ensureSeed } from '../src/db/db'
import { seedId } from '../src/db/seed/exercises'
import { TEMPLATES } from '../src/db/seed/templates'
import {
  activeWorkout, addExercise, addSet, addWarmups, completeSet, discardWorkout, finishWorkout, lastSetsFor, live,
  removeExercise, repeatWorkout, startWorkout, swapExercise, updateSet,
} from '../src/db/workouts'
import { PLATES, platesPerSide, warmupSets } from '../src/logic/plates'
import { bestSet, epley1RM, isPR } from '../src/logic/pr'
import { estimateKcal, suggestKg, volumeKg } from '../src/logic/workoutMath'

describe('1RM (Epley)', () => {
  it('estimates from weight and reps', () => {
    expect(epley1RM(100, 1)).toBe(100)
    expect(epley1RM(100, 10)).toBeCloseTo(133.33, 2)
    expect(epley1RM(82.5, 8)).toBeCloseTo(104.5, 1)
    expect(epley1RM(0, 8)).toBe(0)
    expect(epley1RM(80, 0)).toBe(0)
  })
})

describe('PR detection', () => {
  const hist = [{ kg: 80, reps: 8 }, { kg: 80, reps: 7 }]
  it('beats the best earlier set by estimated 1RM', () => {
    expect(isPR({ kg: 82.5, reps: 8 }, hist)).toBe(true)
    expect(isPR({ kg: 80, reps: 9 }, hist)).toBe(true)
    expect(isPR({ kg: 80, reps: 8 }, hist)).toBe(false)
    expect(isPR({ kg: 85, reps: 3 }, hist)).toBe(false)
  })
  it('does not call the first ever set a PR', () => {
    expect(isPR({ kg: 60, reps: 10 }, [])).toBe(false)
  })
  it('compares like with like: reps, time and distance', () => {
    expect(isPR({ reps: 21 }, [{ reps: 20 }])).toBe(true)
    expect(isPR({ reps: 20 }, [{ reps: 20 }])).toBe(false)
    expect(isPR({ seconds: 70 }, [{ seconds: 60 }])).toBe(true)
    expect(isPR({ seconds: 1800, meters: 5200 }, [{ seconds: 1900, meters: 5000 }])).toBe(true)
    expect(isPR({ reps: 30 }, [{ kg: 80, reps: 8 }])).toBe(false) // nothing of the same kind yet
  })
  it('ignores warm-ups and empty sets', () => {
    expect(isPR({ kg: 200, reps: 5, warm: 1 }, hist)).toBe(false)
    expect(isPR({ kg: 82.5, reps: 8 }, [{ kg: 200, reps: 5, warm: 1 }, ...hist])).toBe(true)
    expect(isPR({}, hist)).toBe(false)
  })
  it('finds the best set', () => {
    expect(bestSet([{ kg: 80, reps: 8 }, { kg: 82.5, reps: 8 }, { kg: 100, reps: 1 }])).toEqual({ kg: 82.5, reps: 8 })
    expect(bestSet([])).toBeUndefined()
  })
})

describe('volume, calories, suggestions', () => {
  it('sums finished working sets only', () => {
    expect(volumeKg([
      { kg: 80, reps: 8, done: 1 }, { kg: 80, reps: 8, done: 0 }, { kg: 40, reps: 10, done: 1, warm: 1 }, { kg: 50, reps: 10, done: 1, del: 1 }, { reps: 12, done: 1 },
    ])).toBe(640)
  })
  it('estimates calories', () => {
    expect(estimateKcal(60, 80)).toBe(420)
    expect(estimateKcal(30, 80, true)).toBe(336)
    expect(estimateKcal(0)).toBe(0)
  })
  it('goes up a step only when every set reached the target', () => {
    expect(suggestKg([{ kg: 80, reps: 8 }, { kg: 80, reps: 8 }], 8, 2.5)).toBe(82.5)
    expect(suggestKg([{ kg: 80, reps: 8 }, { kg: 80, reps: 6 }], 8, 2.5)).toBe(80)
    expect(suggestKg([], 8, 2.5)).toBeUndefined()
    expect(suggestKg([{ kg: 40, reps: 10, warm: 1 }, { kg: 80, reps: 8 }], 8, 2.5)).toBe(82.5)
  })
})

describe('plates', () => {
  it('loads each side, heaviest first', () => {
    expect(platesPerSide(82.5, 20, PLATES.kg.plates)).toEqual({ side: [25, 5, 1.25], rest: 0 })
    expect(platesPerSide(100, 20, PLATES.kg.plates)).toEqual({ side: [25, 15], rest: 0 })
    expect(platesPerSide(20, 20, PLATES.kg.plates).side).toEqual([])
    expect(platesPerSide(225, 45, PLATES.lb.plates)).toEqual({ side: [45, 45], rest: 0 })
  })
  it('reports what cannot be loaded', () => {
    expect(platesPerSide(81, 20, PLATES.kg.plates).rest).toBeCloseTo(1, 6)
  })
  it('builds warm-up sets below the working weight', () => {
    const w = warmupSets(82.5, 20, 2.5)
    expect(w.map((x) => x.weight)).toEqual([20, 42.5, 57.5, 75])
    expect(w.map((x) => x.reps)).toEqual([10, 5, 3, 1])
    expect(warmupSets(20, 20, 2.5)).toEqual([])
    expect(warmupSets(30, 20, 2.5).every((x) => x.weight < 30)).toBe(true)
  })
})

describe('workout flow', () => {
  let d: FitDB
  let n = 0
  const bench = seedId('Bench Press')
  const plank = seedId('Plank')
  const run = seedId('Running')

  beforeEach(async () => {
    d = new FitDB(`test-workout-${n++}`)
    await ensureSeed(d)
  })

  const doAll = async (workoutId: number, kg?: number) => {
    for (const s of live(await d.sets.where('workoutId').equals(workoutId).toArray())) {
      if (kg != null && s.reps != null) await updateSet(s.id, { kg }, d)
      await completeSet((await d.sets.get(s.id))!, d)
    }
  }

  it('creates the right kind of sets for each exercise', async () => {
    const id = await startWorkout({ name: 'Mix', items: [
      { exerciseId: bench, sets: 3, reps: 8, rest: 120 }, { exerciseId: plank, sets: 2, reps: 0, rest: 60 }, { exerciseId: run, sets: 1, reps: 0, rest: 0 },
    ] }, d)
    const sets = await d.sets.where('workoutId').equals(id).toArray()
    expect(sets).toHaveLength(6)
    expect(sets.filter((s) => s.exerciseId === bench).every((s) => s.reps === 8 && s.kg === 0 && s.seconds == null)).toBe(true)
    expect(sets.filter((s) => s.exerciseId === plank).every((s) => s.seconds === 30 && s.reps == null)).toBe(true)
    expect(sets.find((s) => s.exerciseId === run)).toMatchObject({ seconds: 600, meters: 0 })
    expect((await activeWorkout(d))?.id).toBe(id)
    expect((await d.workouts.get(id))?.rests).toMatchObject({ [bench]: 120 })
  })

  it('finishes, drops unfinished sets and reports a summary', async () => {
    const id = await startWorkout({ name: 'Push', items: [{ exerciseId: bench, sets: 3, reps: 8, rest: 120 }] }, d)
    const sets = await d.sets.where('workoutId').equals(id).sortBy('order')
    await updateSet(sets[0].id, { kg: 80 }, d)
    await completeSet((await d.sets.get(sets[0].id))!, d)
    const sum = await finishWorkout((await d.workouts.get(id))!, 80, d)
    expect(sum).toMatchObject({ name: 'Push', sets: 1, volumeKg: 640, prs: [] })
    expect(live(await d.sets.where('workoutId').equals(id).toArray())).toHaveLength(1)
    expect((await d.workouts.get(id))?.endedAt).toBeTypeOf('number')
    expect(await activeWorkout(d)).toBeUndefined()
  })

  it('discards a workout with nothing logged', async () => {
    const id = await startWorkout({ name: 'Empty', items: [{ exerciseId: bench, sets: 3, reps: 8, rest: 120 }] }, d)
    expect(await finishWorkout((await d.workouts.get(id))!, 80, d)).toBeNull()
    expect((await d.workouts.get(id))?.del).toBe(1)
    expect(await activeWorkout(d)).toBeUndefined()
  })

  it('pre-fills from last time, suggests a step up and detects PRs', async () => {
    const first = await startWorkout({ name: 'Push', items: [{ exerciseId: bench, sets: 2, reps: 8, rest: 120 }] }, d)
    await doAll(first, 80)
    const s1 = await finishWorkout((await d.workouts.get(first))!, 80, d)
    expect(s1?.prs).toHaveLength(0) // first time is a baseline (the 2nd identical set isn't better)

    const second = await startWorkout({ name: 'Push', items: [{ exerciseId: bench, sets: 2, reps: 8, rest: 120 }], stepKg: 2.5 }, d)
    const sets = await d.sets.where('workoutId').equals(second).sortBy('order')
    expect(sets.map((s) => s.kg)).toEqual([82.5, 82.5]) // all sets hit 8 reps last time → +2.5
    expect((await lastSetsFor(bench, d, second)).map((s) => s.kg)).toEqual([80, 80])

    expect(await completeSet(sets[0], d)).toBe(true)
    expect(await completeSet(sets[1], d)).toBe(false) // same as the set just done
    const s2 = await finishWorkout((await d.workouts.get(second))!, 80, d)
    expect(s2?.prs).toHaveLength(1)
  })

  it('adds, swaps and removes exercises', async () => {
    const id = await startWorkout({ name: 'W', items: [{ exerciseId: bench, sets: 2, reps: 8, rest: 120 }] }, d)
    const squat = seedId('Squat')
    const ohp = seedId('Overhead Press')
    await addExercise((await d.workouts.get(id))!, squat, 90, undefined, d)
    expect((await d.workouts.get(id))?.order).toEqual([bench, squat])
    await addExercise((await d.workouts.get(id))!, squat, 90, undefined, d) // no duplicates
    expect((await d.workouts.get(id))?.order).toEqual([bench, squat])

    await swapExercise((await d.workouts.get(id))!, bench, ohp, d)
    expect((await d.workouts.get(id))?.order).toEqual([ohp, squat])
    expect(live(await d.sets.where('workoutId').equals(id).toArray()).some((s) => s.exerciseId === bench)).toBe(false)

    await removeExercise((await d.workouts.get(id))!, squat, d)
    expect((await d.workouts.get(id))?.order).toEqual([ohp])
    await addSet(id, ohp, d)
    expect(live(await d.sets.where('workoutId').equals(id).toArray())).toHaveLength(4)
  })

  it('puts warm-ups first and keeps them out of the totals', async () => {
    const id = await startWorkout({ name: 'W', items: [{ exerciseId: bench, sets: 1, reps: 8, rest: 120 }] }, d)
    await addWarmups(id, bench, [{ kg: 20, reps: 10 }, { kg: 40, reps: 5 }], d)
    const sets = live(await d.sets.where('workoutId').equals(id).sortBy('order'))
    expect(sets.map((s) => [s.kg, s.warm ?? 0])).toEqual([[20, 1], [40, 1], [0, 0]])
    await doAll(id, 80)
    const sum = await finishWorkout((await d.workouts.get(id))!, 80, d)
    expect(sum).toMatchObject({ sets: 1, volumeKg: 640 })
  })

  it('repeats a finished workout and can discard', async () => {
    const first = await startWorkout({ name: TEMPLATES[0].days[0].name, items: [{ exerciseId: bench, sets: 3, reps: 8, rest: 100 }] }, d)
    await doAll(first, 60)
    await finishWorkout((await d.workouts.get(first))!, 80, d)
    const again = await repeatWorkout((await d.workouts.get(first))!, 2.5, d)
    const w = (await d.workouts.get(again))!
    expect(w.name).toBe('Push day')
    expect(w.rests?.[bench]).toBe(100)
    expect(live(await d.sets.where('workoutId').equals(again).toArray())).toHaveLength(3)
    await discardWorkout(w, d)
    expect(await activeWorkout(d)).toBeUndefined()
  })
})

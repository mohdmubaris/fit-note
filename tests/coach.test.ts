import { describe, expect, it } from 'vitest'
import { FitDB, ensureSeed } from '../src/db/db'
import { claimNewBadges } from '../src/db/queries'
import { seedId } from '../src/db/seed/exercises'
import { completeSet, finishWorkout, startWorkout, updateSet } from '../src/db/workouts'
import { computeBadges, goalProgress, goalReached, waterStreak, workoutsThisWeek } from '../src/logic/goals'
import { dayReadiness, freshestDay, hardWeeksInRow, muscleReadiness, overallReadiness, readinessAt, waitLabel } from '../src/logic/recovery'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = new Date(2026, 10, 28, 15).getTime() // Sat 28 Nov 2026
const exById = new Map([
  [1, { id: 1, muscles: ['chest', 'triceps', 'shoulders'] }],
  [2, { id: 2, muscles: ['back', 'biceps'] }],
  [3, { id: 3, muscles: ['quads', 'glutes'] }],
  [4, { id: 4, muscles: ['cardio'] }],
]) as never
const sets = (exerciseId: number, n: number, hoursAgo: number) => Array.from({ length: n }, () => ({ exerciseId, at: NOW - hoursAgo * HOUR }))

describe('recovery', () => {
  it('fades fatigue back to fresh over the recovery time', () => {
    const loads = [{ at: 0, impact: 1 }, { at: 0, impact: 1 }, { at: 0, impact: 1 }, { at: 0, impact: 1 }]
    expect(readinessAt(loads, 72, 0)).toBe(64)
    expect(readinessAt(loads, 72, 36 * HOUR)).toBe(82)
    expect(readinessAt(loads, 72, 72 * HOUR)).toBe(100)
    expect(readinessAt([], 72, 0)).toBe(100)
    expect(readinessAt(Array(40).fill({ at: 0, impact: 1 }), 72, 0)).toBe(0) // never below zero
  })
  it('loads the primary muscle fully and helpers half', () => {
    const st = muscleReadiness(sets(1, 6, 2), exById, NOW)
    const by = Object.fromEntries(st.map((m) => [m.muscle, m]))
    expect(by.chest.pct).toBeLessThan(by.triceps.pct)
    expect(by.triceps.pct).toBeLessThan(100)
    expect(by.back.pct).toBe(100)
    expect(by.chest.ready).toBe(false)
    expect(by.chest.hoursLeft).toBeGreaterThan(0)
    expect(by.back).toMatchObject({ ready: true, hoursLeft: 0 })
    expect(st.some((m) => m.muscle === 'cardio')).toBe(false)
  })
  it('ignores warm-ups, old sets and unknown exercises', () => {
    const st = muscleReadiness([{ exerciseId: 1, at: NOW - HOUR, warm: 1 as const }, ...sets(1, 9, 200), ...sets(99, 9, 1)], exById, NOW)
    expect(st.every((m) => m.pct === 100)).toBe(true)
    expect(overallReadiness(st)).toBe(100)
  })
  it('is fresh again when the wait is over', () => {
    const chest = muscleReadiness(sets(1, 6, 2), exById, NOW).find((m) => m.muscle === 'chest')!
    const later = muscleReadiness(sets(1, 6, 2), exById, NOW + chest.hoursLeft * HOUR).find((m) => m.muscle === 'chest')!
    expect(later.ready).toBe(true)
  })
  it('recommends the plan day with the freshest muscles', () => {
    const st = muscleReadiness(sets(1, 8, 3), exById, NOW) // chest day just done
    const item = (exerciseId: number) => ({ exerciseId, sets: 3, reps: 8, rest: 90 })
    const days = [{ name: 'Push', items: [item(1)] }, { name: 'Pull', items: [item(2)] }, { name: 'Legs', items: [item(3)] }]
    expect(dayReadiness(days[0], exById, st)).toBeLessThan(60)
    expect(dayReadiness(days[1], exById, st)).toBeGreaterThan(80)
    expect(freshestDay(days, 0, exById, st)?.index).toBe(1) // pull and legs are both fresh; the earlier day wins the tie
    expect(freshestDay(days, 2, exById, st)?.index).toBe(2)
    expect(freshestDay([], 0, exById, st)).toBeNull()
  })
  it('keeps the next plan day when nothing is clearly fresher', () => {
    const st = muscleReadiness([], exById, NOW)
    const days = [{ name: 'A', items: [] }, { name: 'B', items: [] }]
    expect(freshestDay(days, 1, exById, st)).toEqual({ index: 1, pct: 100 })
  })
  it('labels the wait in plain words', () => {
    expect(waitLabel({ muscle: 'chest', pct: 100, hoursLeft: 0, ready: true })).toBe('Ready')
    expect(waitLabel({ muscle: 'chest', pct: 80, hoursLeft: 6, ready: false })).toBe('~6 h')
    expect(waitLabel({ muscle: 'chest', pct: 60, hoursLeft: 20, ready: false })).toBe('1 day')
    expect(waitLabel({ muscle: 'chest', pct: 30, hoursLeft: 40, ready: false })).toBe('2 days')
  })
  it('counts solid weeks in a row for the deload tip', () => {
    const week = (w: number) => [0, 2, 4].map((d) => NOW - w * 7 * DAY - d * DAY)
    expect(hardWeeksInRow([...week(0), ...week(1), ...week(2)], NOW)).toBe(3)
    expect(hardWeeksInRow([...week(1), ...week(2)], NOW)).toBe(2) // this week still in progress
    expect(hardWeeksInRow([...week(0), ...week(2)], NOW)).toBe(1)
    expect(hardWeeksInRow([], NOW)).toBe(0)
  })
})

describe('goals', () => {
  it('measures progress up or down', () => {
    expect(goalProgress({ start: 80, target: 100 }, 90)).toBe(0.5)
    expect(goalProgress({ start: 80, target: 76 }, 78)).toBe(0.5)
    expect(goalProgress({ start: 80, target: 100 }, 70)).toBe(0)
    expect(goalProgress({ start: 80, target: 100 }, 120)).toBe(1)
    expect(goalProgress({ start: 80, target: 100 }, undefined)).toBe(0)
    expect(goalReached({ start: 80, target: 100 }, 100)).toBe(true)
    expect(goalReached({ start: 80, target: 76 }, 75.5)).toBe(true)
    expect(goalReached({ start: 80, target: 76 }, 77)).toBe(false)
  })
  it('counts workouts since Monday', () => {
    expect(workoutsThisWeek([NOW, NOW - 2 * DAY, NOW - 5 * DAY, NOW - 6 * DAY], NOW)).toBe(3) // Mon 23 counts, Sun 22 doesn't
  })
})

describe('badges', () => {
  const none = { workouts: [], sets: [], waterByDay: new Map<string, number>(), waterGoalMl: 2000 }
  it('starts with nothing earned', () => {
    const b = computeBadges(none)
    expect(b.length).toBeGreaterThanOrEqual(14)
    expect(b.every((x) => !x.earned && x.value === 0)).toBe(true)
    expect(new Set(b.map((x) => x.id)).size).toBe(b.length)
  })
  it('earns workout, streak, PR and volume badges', () => {
    const workouts = Array.from({ length: 10 }, (_, i) => ({ startedAt: new Date(2026, 10, 10 + i, 6).getTime() }))
    const s = Array.from({ length: 12 }, (_, i) => ({ kg: 100, reps: 10, at: NOW, exerciseId: i, isPR: 1 as const }))
    const got = new Set(computeBadges({ ...none, workouts, sets: s }).filter((x) => x.earned).map((x) => x.id))
    for (const id of ['first', 'w10', 's3', 's7', 'pr1', 'pr10', 'ton10', 'early']) expect(got.has(id)).toBe(true)
    for (const id of ['w50', 's30', 'pr50', 'ton100', 'late', 'variety', 'water7']) expect(got.has(id)).toBe(false)
  })
  it('keeps warm-ups out of volume and caps progress at the target', () => {
    const b = computeBadges({ ...none, sets: [{ kg: 100, reps: 200, at: NOW, exerciseId: 1, warm: 1 }, { kg: 100, reps: 500, at: NOW, exerciseId: 1 }] })
    const ton = b.find((x) => x.id === 'ton10')!
    expect(ton).toMatchObject({ value: 10_000, target: 10_000, earned: true })
    expect(b.find((x) => x.id === 'ton100')!.value).toBe(50_000)
  })
  it('needs seven water days in a row', () => {
    const days = (n: number, ml: number) => new Map(Array.from({ length: n }, (_, i) => [`2026-11-${String(10 + i).padStart(2, '0')}`, ml]))
    expect(waterStreak(days(7, 2000), 2000)).toBe(7)
    expect(waterStreak(days(7, 1900), 2000)).toBe(0)
    const broken = days(8, 2000)
    broken.set('2026-11-13', 500)
    expect(waterStreak(broken, 2000)).toBe(4)
  })
  it('celebrates each badge once and leaves a notice', async () => {
    const d = new FitDB('badges-a')
    await ensureSeed(d)
    expect(await claimNewBadges(2000, d)).toEqual([])
    const id = await startWorkout({ name: 'W', items: [{ exerciseId: seedId('Bench Press'), sets: 1, reps: 8, rest: 90 }] }, d)
    const set = (await d.sets.where('workoutId').equals(id).toArray())[0]
    await updateSet(set.id, { kg: 60 }, d)
    await completeSet((await d.sets.get(set.id))!, d)
    await finishWorkout((await d.workouts.get(id))!, 80, d)

    const fresh = await claimNewBadges(2000, d)
    expect(fresh.map((b) => b.id)).toEqual(['first'])
    expect((await d.notices.toArray()).map((n) => n.text)).toEqual(['New badge: First workout'])
    expect(await claimNewBadges(2000, d)).toEqual([]) // not again
  })
})

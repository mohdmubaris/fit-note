import { describe, expect, it } from 'vitest'
import { INTERVAL_PRESETS, intervalState, percentTable, totalSeconds } from '../src/logic/interval'
import { buildSummary, parseAction, stepsDistance, type SummaryInput } from '../src/logic/summary'
import { cleanGroups, groupOf, supersetNext, toggleLink } from '../src/logic/superset'
import { clockUsed, workoutDurationMs, workoutElapsedMs } from '../src/logic/workoutMath'

describe('supersets', () => {
  const order = [1, 2, 3, 4]
  it('links an exercise with the next one and unlinks again', () => {
    const g = toggleLink(order, undefined, 1)
    expect(g).toEqual({ 1: 1, 2: 1 })
    expect(groupOf(order, g, 2)).toEqual([1, 2])
    expect(groupOf(order, g, 3)).toEqual([3])
    expect(toggleLink(order, g, 1)).toEqual({}) // a group of one is no group
    expect(toggleLink(order, undefined, 4)).toEqual({}) // nothing after the last exercise
  })
  it('grows a group and keeps separate groups apart', () => {
    let g = toggleLink(order, undefined, 2) // 2+3
    g = toggleLink(order, g, 1) // 1 joins 2's group
    expect(groupOf(order, g, 1)).toEqual([1, 2, 3])
    const two = toggleLink(order, toggleLink(order, undefined, 1), 3) // 1+2 and 3+4
    expect(groupOf(order, two, 1)).toEqual([1, 2])
    expect(groupOf(order, two, 4)).toEqual([3, 4])
  })
  it('goes A → B without rest, then rests and returns to A', () => {
    const g = { 1: 1, 2: 1 }
    const all = () => true
    expect(supersetNext(order, g, 1, all)).toEqual({ next: 2, rest: false })
    expect(supersetNext(order, g, 2, all)).toEqual({ next: 1, rest: true })
    expect(supersetNext(order, g, 3, all)).toEqual({ next: null, rest: true }) // not linked
  })
  it('skips finished members and ends normally when the others are done', () => {
    const g = { 1: 1, 2: 1, 3: 1 }
    expect(supersetNext(order, g, 1, (id) => id === 3)).toEqual({ next: 3, rest: false })
    expect(supersetNext(order, g, 3, (id) => id === 1)).toEqual({ next: 1, rest: true })
    expect(supersetNext(order, g, 2, () => false)).toEqual({ next: null, rest: true })
  })
  it('drops links to removed exercises', () => {
    expect(cleanGroups([1, 3], { 1: 1, 2: 1 })).toEqual({})
    expect(cleanGroups([1, 2, 3], { 1: 1, 2: 1, 9: 2 })).toEqual({ 1: 1, 2: 1 })
  })
})

describe('interval timer', () => {
  const tabata = INTERVAL_PRESETS[0].config // 20 work / 10 rest × 8, 5 s prepare
  it('adds up without a rest after the last round', () => {
    expect(totalSeconds(tabata)).toBe(5 + 8 * 20 + 7 * 10)
    expect(totalSeconds({ work: 60, rest: 0, rounds: 10, prepare: 0 })).toBe(600)
  })
  it('walks through prepare, work, rest and done', () => {
    expect(intervalState(tabata, 0)).toMatchObject({ phase: 'prepare', round: 0, left: 5 })
    expect(intervalState(tabata, 5)).toMatchObject({ phase: 'work', round: 1, left: 20 })
    expect(intervalState(tabata, 24.5)).toMatchObject({ phase: 'work', round: 1, left: 1 })
    expect(intervalState(tabata, 25)).toMatchObject({ phase: 'rest', round: 1, left: 10 })
    expect(intervalState(tabata, 35)).toMatchObject({ phase: 'work', round: 2, left: 20 })
    expect(intervalState(tabata, totalSeconds(tabata) - 1)).toMatchObject({ phase: 'work', round: 8, left: 1 })
    expect(intervalState(tabata, totalSeconds(tabata))).toMatchObject({ phase: 'done', left: 0 })
    expect(intervalState(tabata, -3).phase).toBe('prepare')
  })
  it('handles no rest between rounds', () => {
    const emom = { work: 60, rest: 0, rounds: 3, prepare: 0 }
    expect(intervalState(emom, 60)).toMatchObject({ phase: 'work', round: 2, left: 60 })
    expect(intervalState(emom, 180).phase).toBe('done')
  })
  it('builds a percent table', () => {
    const t = percentTable(100)
    expect(t[0]).toEqual({ pct: 100, weight: 100, reps: 1 })
    expect(t.find((r) => r.pct === 80)).toMatchObject({ weight: 80, reps: 8 })
    expect(t.every((r, i) => i === 0 || r.reps >= t[i - 1].reps)).toBe(true)
  })
})

describe('widget summary', () => {
  const base: SummaryInput = {
    now: 1000, date: '2026-11-28', kcal: 220.4, minutes: 18.2, steps: 6240, waterMl: 1250,
    goals: { move: 400, workout: 45, steps: 8000, water: 2000 }, streak: 3,
    weekDays: [true, false, true, false, false, true, false], weeklyTarget: 4,
    next: { name: 'Push day', exercises: 6, minutes: 40 }, weightsKg: [80.1, 79.6, 78.4], weightUnit: 'kg',
    rest: { endsAt: 5000, total: 90 }, glassMl: 250, hideNumbers: false,
  }
  it('matches the native contract shape', () => {
    const s = buildSummary(base)
    expect(s).toMatchObject({
      v: 1, updatedAt: 1000, date: '2026-11-28', streak: 3, glassMl: 250, hideNumbers: false,
      rings: { move: { value: 220, goal: 400, unit: 'kcal' }, workout: { value: 18, goal: 45, unit: 'min' }, steps: { value: 6240, goal: 8000, unit: 'steps' }, water: { value: 1250, goal: 2000, unit: 'ml' } },
      week: { done: 3, target: 4 }, next: { name: 'Push day' }, weight: { value: 78.4, unit: 'kg', trend: [80.1, 79.6, 78.4] }, rest: { endsAt: 5000, total: 90 },
    })
    expect(JSON.parse(JSON.stringify(s))).toEqual(s)
  })
  it('converts weight, drops a finished rest and copes with no data', () => {
    expect(buildSummary({ ...base, weightUnit: 'lb' }).weight).toMatchObject({ value: 172.8, unit: 'lb' })
    expect(buildSummary({ ...base, now: 6000 }).rest).toBeNull()
    const empty = buildSummary({ ...base, weightsKg: [], next: null, rest: null })
    expect(empty.weight).toBeNull()
    expect(empty.next).toBeNull()
  })
})

describe('widget summary v2', () => {
  it('passes the extra fields through and stays valid JSON', () => {
    const base: SummaryInput = {
      now: 1000, date: '2026-11-28', kcal: 0, minutes: 0, steps: 0, waterMl: 0, goals: { move: 400, workout: 45, steps: 8000, water: 2000 }, streak: 0,
      weekDays: [], weeklyTarget: 4, next: null, weightsKg: [], weightUnit: 'kg', rest: null, glassMl: 250, hideNumbers: false,
      extra: { food: { kcal: 1450, goal: 2200, protein: 96, proteinGoal: 140 }, meal: null, active: { name: 'Push day', exercise: 'Bench Press', setsDone: 5, setsTotal: 18, startedAt: null, paused: false }, last: null, prsWeek: 2, bmi: 24.1, distance: { value: 4.2, unit: 'km' } },
    }
    const s = buildSummary(base)
    expect(s.food).toEqual({ kcal: 1450, goal: 2200, protein: 96, proteinGoal: 140 })
    expect(s.active?.exercise).toBe('Bench Press')
    expect(s.v).toBe(1)
    expect(JSON.parse(JSON.stringify(s))).toEqual(s)
    expect(buildSummary({ ...base, extra: undefined }).food).toBeUndefined()
  })
  it('estimates distance from steps', () => {
    expect(stepsDistance(10000, 175, 'km')).toEqual({ value: 7.3, unit: 'km' })
    expect(stepsDistance(10000, null, 'km')).toEqual({ value: 7.5, unit: 'km' })
    expect(stepsDistance(10000, 175, 'mi')).toEqual({ value: 4.5, unit: 'mi' })
    expect(stepsDistance(-5, 175, 'km').value).toBe(0)
  })
  it('opens the new screens and nothing unknown', () => {
    for (const x of ['diet', 'body', 'today', 'steps']) expect(parseAction('open:' + x)).toEqual({ type: 'open', screen: x })
    expect(parseAction('open:admin')).toBeNull()
  })
})

describe('actions from widgets, tiles and links', () => {
  it('understands the contract', () => {
    expect(parseAction('start')).toEqual({ type: 'start' })
    expect(parseAction('water:250')).toEqual({ type: 'water', ml: 250 })
    expect(parseAction('weight:80.5')).toEqual({ type: 'weight', kg: 80.5 })
    expect(parseAction('rest:+15')).toEqual({ type: 'rest', delta: 15 })
    expect(parseAction('rest:-15')).toEqual({ type: 'rest', delta: -15 })
    expect(parseAction('rest:skip')).toEqual({ type: 'restSkip' })
    expect(parseAction('set:done')).toEqual({ type: 'setDone' })
    expect(parseAction('clock:toggle')).toEqual({ type: 'clockToggle' })
    expect(parseAction('open:water')).toEqual({ type: 'open', screen: 'water' })
    expect(parseAction('fitnote://action/water:500')).toEqual({ type: 'water', ml: 500 })
  })
  it('ignores anything unknown or out of range', () => {
    for (const bad of ['', 'delete', 'water:', 'water:abc', 'water:999999', 'water:-5', 'weight:5', 'weight:1e9', 'rest:9999', 'open:settings', 'open:../etc', 'water:250;drop', '<script>']) {
      expect(parseAction(bad)).toBeNull()
    }
  })
})

describe('workout clock', () => {
  it('does not run until it is started', () => {
    expect(workoutElapsedMs({}, 5000)).toBe(0)
    expect(clockUsed({})).toBe(false)
  })
  it('counts only between start and pause', () => {
    expect(workoutElapsedMs({ clockStart: 1000 }, 4000)).toBe(3000)
    expect(workoutElapsedMs({ clockMs: 3000 }, 99999)).toBe(3000) // paused
    expect(workoutElapsedMs({ clockMs: 3000, clockStart: 10000 }, 12000)).toBe(5000) // resumed
    expect(clockUsed({ clockMs: 3000 })).toBe(true)
  })
  it('falls back to logged time when the clock was never used', () => {
    expect(workoutDurationMs({ clockStart: 0 }, 500, 60000, 999999)).toBe(60000) // clock wins
    expect(workoutDurationMs({}, 10000, 70000)).toBe(60000) // first set → finish
    expect(workoutDurationMs({}, 69000, 70000, 1800000)).toBe(1800000) // a 30-minute walk logged at the end
    expect(workoutDurationMs({}, undefined, 70000)).toBe(0)
  })
})

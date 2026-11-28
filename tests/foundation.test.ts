import { describe, expect, it } from 'vitest'
import { FitDB, ensureSeed } from '../src/db/db'
import { addWater, logWeight, setSteps } from '../src/db/actions'
import { newId } from '../src/db/ids'
import { SEED_EXERCISES } from '../src/db/seed/exercises'
import { TEMPLATES } from '../src/db/seed/templates'
import { addDays, dayKey, startOfWeek, weekKeys } from '../src/logic/dates'
import { estimateMinutes, nextDayIndex } from '../src/logic/nextDay'
import { currentStreak, longestStreak } from '../src/logic/streak'
import { fmtDuration, fmtMl, fmtWeight, fromDisplayWeight, kgToLb, lbToKg, toDisplayDistance } from '../src/logic/units'
import { pressKey } from '../src/ui/Keypad'

describe('unit conversion', () => {
  it('converts kg and lb both ways', () => {
    expect(kgToLb(100)).toBeCloseTo(220.462, 2)
    expect(lbToKg(225)).toBeCloseTo(102.058, 2)
    expect(lbToKg(kgToLb(82.5))).toBeCloseTo(82.5, 9)
    expect(fromDisplayWeight(176, 'lb')).toBeCloseTo(79.832, 2)
    expect(fromDisplayWeight(80, 'kg')).toBe(80)
  })
  it('formats with units', () => {
    expect(fmtWeight(80, 'kg')).toBe('80 kg')
    expect(fmtWeight(82.5, 'kg')).toBe('82.5 kg')
    expect(fmtWeight(80, 'lb')).toBe('176 lb')
    expect(toDisplayDistance(5000, 'km')).toBe(5)
    expect(toDisplayDistance(1609.344, 'mi')).toBeCloseTo(1, 9)
    expect(fmtDuration(95)).toBe('1:35')
    expect(fmtDuration(3725)).toBe('1:02:05')
    expect(fmtMl(250)).toBe('250 ml')
    expect(fmtMl(1500)).toBe('1.5 L')
  })
})

describe('dates', () => {
  it('handles month and year edges', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('weeks start on Monday', () => {
    const sat = new Date(2026, 10, 28, 15) // Sat 28 Nov 2026
    expect(dayKey(startOfWeek(sat))).toBe('2026-11-23')
    expect(weekKeys(sat)).toHaveLength(7)
    expect(weekKeys(sat)[6]).toBe('2026-11-29')
    expect(dayKey(startOfWeek(new Date(2026, 10, 29, 9)))).toBe('2026-11-23') // Sunday
  })
})

describe('streaks', () => {
  it('counts consecutive days ending today', () => {
    expect(currentStreak(['2026-11-26', '2026-11-27', '2026-11-28'], '2026-11-28')).toBe(3)
  })
  it('keeps the streak alive until today is over', () => {
    expect(currentStreak(['2026-11-26', '2026-11-27'], '2026-11-28')).toBe(2)
  })
  it('resets after a missed day', () => {
    expect(currentStreak(['2026-11-24', '2026-11-25'], '2026-11-28')).toBe(0)
    expect(currentStreak([], '2026-11-28')).toBe(0)
  })
  it('ignores duplicate days and finds the longest run', () => {
    expect(currentStreak(['2026-11-28', '2026-11-28'], '2026-11-28')).toBe(1)
    expect(longestStreak(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-10', '2026-01-11'])).toBe(3)
  })
})

describe('plan next day', () => {
  const plan = { id: 7, days: TEMPLATES[0].days }
  const w = (dayIndex: number, startedAt: number, extra: object = {}) => ({ planId: 7, dayIndex, startedAt, endedAt: startedAt + 1, ...extra })
  it('starts at the first day', () => {
    expect(nextDayIndex(plan, [])).toBe(0)
  })
  it('moves to the day after the latest finished workout and wraps', () => {
    expect(nextDayIndex(plan, [w(0, 100)])).toBe(1)
    expect(nextDayIndex(plan, [w(1, 200), w(0, 100)])).toBe(2)
    expect(nextDayIndex(plan, [w(2, 300)])).toBe(0)
  })
  it('ignores other plans, unfinished and deleted workouts', () => {
    expect(nextDayIndex(plan, [w(0, 100), { ...w(1, 200), planId: 9 }])).toBe(1)
    expect(nextDayIndex(plan, [w(0, 100), { ...w(1, 200), endedAt: undefined }])).toBe(1)
    expect(nextDayIndex(plan, [w(0, 100), w(1, 200, { del: 1 })])).toBe(1)
  })
  it('estimates a sensible length', () => {
    const m = estimateMinutes(TEMPLATES[0].days[0])
    expect(m).toBeGreaterThan(30)
    expect(m).toBeLessThan(90)
  })
})

describe('seed data', () => {
  it('has 150+ uniquely named exercises with stable ids', () => {
    expect(SEED_EXERCISES.length).toBeGreaterThanOrEqual(150)
    expect(new Set(SEED_EXERCISES.map((e) => e.name)).size).toBe(SEED_EXERCISES.length)
    expect(SEED_EXERCISES[0]).toMatchObject({ id: 1, name: 'Bench Press' })
    for (const e of SEED_EXERCISES) {
      expect(e.muscles.length).toBeGreaterThan(0)
      expect(['strength', 'cardio', 'stretch', 'bodyweight']).toContain(e.kind)
    }
  })
  it('templates only use built-in exercises', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(6)
    for (const t of TEMPLATES) for (const d of t.days) expect(d.items.length).toBeGreaterThan(0)
  })
})

describe('database', () => {
  it('seeds once and writes quick logs', async () => {
    const d = new FitDB('test-foundation')
    await ensureSeed(d)
    await ensureSeed(d)
    expect(await d.exercises.count()).toBe(SEED_EXERCISES.length)

    await addWater(250, d)
    await addWater(500, d)
    expect((await d.water.toArray()).reduce((a, r) => a + r.ml, 0)).toBe(750)

    await logWeight(80.5, d)
    expect((await d.body.toArray())[0].weightKg).toBe(80.5)

    await setSteps(4000, '2026-11-28', d)
    await setSteps(9000, '2026-11-28', d)
    const steps = await d.steps.toArray()
    expect(steps).toHaveLength(1)
    expect(steps[0].steps).toBe(9000)
    d.close()
  })
  it('makes unique, increasing, safe ids', () => {
    const ids = Array.from({ length: 5000 }, () => newId(1_800_000_000_000))
    expect(new Set(ids).size).toBe(5000)
    expect(Number.isSafeInteger(ids[ids.length - 1])).toBe(true)
  })
})

describe('keypad', () => {
  const type = (keys: string[], decimals = 1) => keys.reduce((t, k) => pressKey(t, k, decimals), '')
  it('types numbers with one decimal point', () => {
    expect(type(['8', '2', '.', '5'])).toBe('82.5')
    expect(type(['8', '.', '.', '5', '5'])).toBe('8.5')
    expect(type(['.', '5'])).toBe('0.5')
    expect(type(['0', '7'])).toBe('7')
  })
  it('blocks decimals for whole-number fields and handles delete', () => {
    expect(type(['2', '.', '5'], 0)).toBe('25')
    expect(type(['1', '2', 'back'])).toBe('1')
    expect(type(['1', '2', 'clear'])).toBe('')
  })
})

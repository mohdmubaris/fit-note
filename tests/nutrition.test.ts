import { describe, expect, it } from 'vitest'
import { DIET_TEMPLATES } from '../src/db/seed/diets'
import {
  ACTIVITY, ageFrom, bmi, bmiBand, bmr, bodyFatNavy, calorieTarget, ffmi, healthyWeightRange, leanMassKg, macroTargets, mealsTotal,
  niceQty, prefAllows, scaleMeals, sumMacros, tdee, waterTargetMl, weeksToGoal,
} from '../src/logic/nutrition'

describe('BMI', () => {
  it('is weight over height squared', () => {
    expect(bmi(70, 175)).toBeCloseTo(22.86, 2)
    expect(bmi(0, 175)).toBe(0)
    expect(bmi(70, 0)).toBe(0)
  })
  it('falls in the right band at the edges', () => {
    expect(bmiBand(18.4).id).toBe('under')
    expect(bmiBand(18.5).id).toBe('healthy')
    expect(bmiBand(24.9).id).toBe('healthy')
    expect(bmiBand(25).id).toBe('over')
    expect(bmiBand(30).id).toBe('obese')
  })
  it('gives the healthy weight range for a height', () => {
    const [lo, hi] = healthyWeightRange(175)
    expect(lo).toBeCloseTo(56.7, 1)
    expect(hi).toBeCloseTo(76.3, 1)
    expect(bmi(lo, 175)).toBeCloseTo(18.5, 5)
  })
})

describe('energy', () => {
  it('uses Mifflin–St Jeor for BMR', () => {
    expect(bmr(80, 180, 30, 'male')).toBe(1780)
    expect(bmr(60, 165, 30, 'female')).toBe(1320)
    expect(bmr(80, 180, 30, null)).toBe(1697) // midpoint when sex is not given
  })
  it('scales by activity', () => {
    expect(tdee(1780, 'low')).toBe(2136)
    expect(tdee(1780, 'moderate')).toBe(2759)
    expect(ACTIVITY.map((a) => a.factor)).toEqual([1.2, 1.375, 1.55, 1.725, 1.9])
  })
  it('sets a calorie target per goal with a safe floor', () => {
    expect(calorieTarget(2500, 'lose', 'male')).toBe(2000)
    expect(calorieTarget(2500, 'muscle', 'male')).toBe(2800)
    expect(calorieTarget(2500, 'strength', 'male')).toBe(2650)
    expect(calorieTarget(2500, 'fit', 'male')).toBe(2500)
    expect(calorieTarget(1500, 'lose', 'female')).toBe(1200) // never below the floor
    expect(calorieTarget(1700, 'lose', 'male')).toBe(1500)
    expect(calorieTarget(1500, 'lose', null)).toBe(1200)
  })
  it('splits calories into macros that add back up', () => {
    const m = macroTargets(2500, 80, 'muscle')
    expect(m.protein).toBe(144)
    expect(m.fat).toBe(69)
    expect(m.protein * 4 + m.carbs * 4 + m.fat * 9).toBeGreaterThan(2440)
    expect(m.protein * 4 + m.carbs * 4 + m.fat * 9).toBeLessThan(2560)
    expect(macroTargets(2000, 80, 'lose').protein).toBe(160)
    expect(macroTargets(1200, 150, 'lose').protein).toBe(120) // capped at 40 % of calories
    expect(macroTargets(1200, 150, 'lose').carbs).toBeGreaterThanOrEqual(0)
  })
  it('sets water by body weight within limits', () => {
    expect(waterTargetMl(70)).toBe(2450)
    expect(waterTargetMl(30)).toBe(1500)
    expect(waterTargetMl(200)).toBe(4500)
  })
})

describe('body composition', () => {
  it('estimates body fat with the Navy method', () => {
    expect(bodyFatNavy('male', 180, 85, 38)).toBeCloseTo(16.1, 1)
    expect(bodyFatNavy('female', 165, 70, 32, 95)).toBeCloseTo(24.9, 1)
  })
  it('returns null when it cannot be worked out', () => {
    expect(bodyFatNavy(null, 180, 85, 38)).toBeNull()
    expect(bodyFatNavy('male', 180, undefined, 38)).toBeNull()
    expect(bodyFatNavy('male', 180, 38, 38)).toBeNull()
    expect(bodyFatNavy('female', 165, 70, 32)).toBeNull() // hips needed
  })
  it('derives lean mass and FFMI', () => {
    expect(leanMassKg(80, 15)).toBe(68)
    expect(ffmi(68, 180)).toBeCloseTo(20.99, 2)
    expect(ffmi(68, 0)).toBe(0)
  })
  it('works out age and a steady pace', () => {
    expect(ageFrom(1996, new Date(2026, 5, 1))).toBe(30)
    expect(ageFrom(null)).toBeNull()
    expect(ageFrom(2025, new Date(2026, 5, 1))).toBeNull()
    expect(weeksToGoal(80, 76)).toBe(8)
    expect(weeksToGoal(70, 72)).toBe(8)
    expect(weeksToGoal(70, 70)).toBe(0)
  })
})

describe('diets', () => {
  it('adds up meals', () => {
    expect(sumMacros([{ kcal: 100, protein: 5, carbs: 10, fat: 2 }, { kcal: 50, protein: 1, carbs: 2, fat: 3 }])).toEqual({ kcal: 150, protein: 6, carbs: 12, fat: 5 })
    expect(sumMacros([])).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0 })
  })
  it('rounds portions to something you can measure', () => {
    expect(niceQty(63, 'g')).toBe(65)
    expect(niceQty(237, 'ml')).toBe(240)
    expect(niceQty(1.3, 'piece')).toBe(1.5)
    expect(niceQty(0.1, 'piece')).toBe(0.5)
  })
  it('scales a plan to the calorie target', () => {
    for (const target of [1500, 2000, 2800]) {
      for (const d of DIET_TEMPLATES) {
        const total = mealsTotal(scaleMeals(d.meals, target)).kcal
        expect(Math.abs(total - target) / target).toBeLessThan(0.12)
      }
    }
  })
  it('never scales beyond sensible limits and leaves the original untouched', () => {
    const d = DIET_TEMPLATES[0]
    const before = JSON.stringify(d.meals)
    const base = mealsTotal(d.meals).kcal
    expect(mealsTotal(scaleMeals(d.meals, 9000)).kcal).toBeLessThan(base * 1.85)
    expect(mealsTotal(scaleMeals(d.meals, 300)).kcal).toBeGreaterThan(base * 0.5)
    expect(scaleMeals(d.meals, 0)).toBe(d.meals)
    expect(JSON.stringify(d.meals)).toBe(before)
  })
  it('has sensible built-in plans', () => {
    expect(DIET_TEMPLATES.length).toBeGreaterThanOrEqual(8)
    expect(new Set(DIET_TEMPLATES.map((d) => d.key)).size).toBe(DIET_TEMPLATES.length)
    for (const d of DIET_TEMPLATES) {
      const t = mealsTotal(d.meals)
      expect(t.kcal).toBeGreaterThan(1500)
      expect(t.kcal).toBeLessThan(2600)
      expect(t.protein).toBeGreaterThan(60)
      expect(d.meals.length).toBeGreaterThanOrEqual(4)
      for (const m of d.meals) for (const i of m.items) {
        // stated calories should roughly match the macros (4/4/9 rule)
        const fromMacros = i.protein * 4 + i.carbs * 4 + i.fat * 9
        expect(Math.abs(fromMacros - i.kcal)).toBeLessThan(Math.max(45, i.kcal * 0.3))
      }
    }
  })
  it('respects food preferences', () => {
    expect(prefAllows('any', 'meat')).toBe(true)
    expect(prefAllows('egg', 'meat')).toBe(false)
    expect(prefAllows('egg', 'egg')).toBe(true)
    expect(prefAllows('veg', 'egg')).toBe(false)
    expect(prefAllows('veg', 'vegan')).toBe(true)
    expect(prefAllows('vegan', 'veg')).toBe(false)
    for (const pref of ['any', 'egg', 'veg', 'vegan'] as const) expect(DIET_TEMPLATES.some((d) => prefAllows(pref, d.style))).toBe(true)
  })
})

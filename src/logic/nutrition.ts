// Body and nutrition maths. General fitness guidance, not medical advice.

export type Sex = 'male' | 'female'
export type Activity = 'low' | 'light' | 'moderate' | 'high' | 'athlete'
export type FitGoal = 'muscle' | 'lose' | 'fit' | 'strength'

export const ACTIVITY: { id: Activity; label: string; sub: string; factor: number }[] = [
  { id: 'low', label: 'Mostly sitting', sub: 'Desk job, little exercise', factor: 1.2 },
  { id: 'light', label: 'Lightly active', sub: '1–3 workouts a week', factor: 1.375 },
  { id: 'moderate', label: 'Active', sub: '3–5 workouts a week', factor: 1.55 },
  { id: 'high', label: 'Very active', sub: '6–7 workouts a week', factor: 1.725 },
  { id: 'athlete', label: 'Athlete', sub: 'Hard training or physical job', factor: 1.9 },
]

const round = (v: number, step: number) => Math.round(v / step) * step

export function ageFrom(birthYear: number | null | undefined, now: Date = new Date()): number | null {
  if (!birthYear) return null
  const age = now.getFullYear() - birthYear
  return age >= 10 && age <= 100 ? age : null
}

/** Body mass index: kg / m². */
export function bmi(weightKg: number, heightCm: number): number {
  if (weightKg <= 0 || heightCm <= 0) return 0
  const m = heightCm / 100
  return weightKg / (m * m)
}

export interface BmiBand { id: 'under' | 'healthy' | 'over' | 'obese'; label: string; color: string; note: string }
export function bmiBand(value: number): BmiBand {
  if (value < 18.5) return { id: 'under', label: 'Below the healthy range', color: 'var(--blue)', note: 'Eating a little more and lifting helps you build up.' }
  if (value < 25) return { id: 'healthy', label: 'Healthy range', color: 'var(--green)', note: 'Right where most people feel their best.' }
  if (value < 30) return { id: 'over', label: 'Above the healthy range', color: 'var(--orange)', note: 'Muscle weighs a lot too — check body fat below for the full picture.' }
  return { id: 'obese', label: 'Well above the healthy range', color: 'var(--red)', note: 'Small steady changes add up. A doctor can help you plan safely.' }
}

/** Weight range (kg) for a BMI of 18.5–24.9 at this height. */
export function healthyWeightRange(heightCm: number): [number, number] {
  const m2 = (heightCm / 100) ** 2
  return [18.5 * m2, 24.9 * m2]
}

/** Calories burned at rest per day (Mifflin–St Jeor). Without sex, the average of both formulas. */
export function bmr(weightKg: number, heightCm: number, age: number, sex: Sex | null): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age
  return Math.round(base + (sex === 'male' ? 5 : sex === 'female' ? -161 : -78))
}

/** Calories burned in a normal day including activity. */
export function tdee(bmrKcal: number, activity: Activity): number {
  return Math.round(bmrKcal * (ACTIVITY.find((a) => a.id === activity)?.factor ?? 1.375))
}

/** Daily calories to aim for. Fat loss never goes below a safe floor. */
export function calorieTarget(tdeeKcal: number, goal: FitGoal, sex: Sex | null): number {
  const floor = sex === 'male' ? 1500 : 1200
  const raw = goal === 'lose' ? tdeeKcal - 500 : goal === 'muscle' ? tdeeKcal + 300 : goal === 'strength' ? tdeeKcal + 150 : tdeeKcal
  return Math.max(floor, round(raw, 50))
}

export interface Macros { kcal: number; protein: number; carbs: number; fat: number }

/** Protein by body weight, a quarter of calories from fat, the rest from carbs (grams). */
export function macroTargets(kcal: number, weightKg: number, goal: FitGoal): Macros {
  const perKg = goal === 'lose' ? 2 : goal === 'fit' ? 1.4 : 1.8
  const protein = Math.round(Math.min(weightKg * perKg, (kcal * 0.4) / 4))
  const fat = Math.round((kcal * 0.25) / 9)
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4))
  return { kcal, protein, carbs, fat }
}

/** About 35 ml per kg, between 1.5 and 4.5 litres. */
export function waterTargetMl(weightKg: number): number {
  return Math.min(4500, Math.max(1500, round(weightKg * 35, 50)))
}

/**
 * Body fat % from tape measurements (US Navy method), all in cm.
 * Returns null when a measurement is missing or impossible.
 */
export function bodyFatNavy(sex: Sex | null, heightCm: number, waistCm?: number, neckCm?: number, hipCm?: number): number | null {
  if (!sex || !heightCm || !waistCm || !neckCm) return null
  let pct: number
  if (sex === 'male') {
    if (waistCm - neckCm <= 0) return null
    pct = 495 / (1.0324 - 0.19077 * Math.log10(waistCm - neckCm) + 0.15456 * Math.log10(heightCm)) - 450
  } else {
    if (!hipCm || waistCm + hipCm - neckCm <= 0) return null
    pct = 495 / (1.29579 - 0.35004 * Math.log10(waistCm + hipCm - neckCm) + 0.221 * Math.log10(heightCm)) - 450
  }
  return Number.isFinite(pct) && pct > 2 && pct < 70 ? Math.round(pct * 10) / 10 : null
}

export const leanMassKg = (weightKg: number, bodyFatPct: number): number => weightKg * (1 - bodyFatPct / 100)

/** Fat-free mass index: lean kg / m². Around 18–20 is average, 22+ is very muscular. */
export function ffmi(leanKg: number, heightCm: number): number {
  const m = heightCm / 100
  return m > 0 ? leanKg / (m * m) : 0
}

/** Weeks to reach a goal weight at a steady, safe pace (0.5 kg/week down, 0.25 kg/week up). */
export function weeksToGoal(currentKg: number, goalKg: number): number {
  const diff = goalKg - currentKg
  return Math.ceil(Math.abs(diff) / (diff < 0 ? 0.5 : 0.25))
}

// ---------------------------------------------------------------- diets

export type DietPref = 'any' | 'veg' | 'egg' | 'vegan'
export interface FoodItem { name: string; qty: number; unit: string; kcal: number; protein: number; carbs: number; fat: number }
export interface Meal { name: string; items: FoodItem[] }

export function sumMacros(items: Pick<FoodItem, 'kcal' | 'protein' | 'carbs' | 'fat'>[]): Macros {
  return items.reduce((a, i) => ({ kcal: a.kcal + i.kcal, protein: a.protein + i.protein, carbs: a.carbs + i.carbs, fat: a.fat + i.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 })
}

export const mealsTotal = (meals: Meal[]): Macros => sumMacros(meals.flatMap((m) => m.items))

/** Rounds a scaled amount to something you can actually measure. */
export function niceQty(qty: number, unit: string): number {
  if (unit === 'g' || unit === 'ml') return Math.max(5, round(qty, qty >= 100 ? 10 : 5))
  return Math.max(0.5, round(qty, 0.5))
}

/** Scales every portion so the day adds up to about `targetKcal` (within 60–170 % of the original). */
export function scaleMeals(meals: Meal[], targetKcal: number): Meal[] {
  const total = mealsTotal(meals).kcal
  if (total <= 0 || targetKcal <= 0) return meals
  const k = Math.min(1.7, Math.max(0.6, targetKcal / total))
  return meals.map((m) => ({
    name: m.name,
    items: m.items.map((i) => {
      const qty = niceQty(i.qty * k, i.unit)
      const f = qty / i.qty
      return { ...i, qty, kcal: Math.round(i.kcal * f), protein: Math.round(i.protein * f), carbs: Math.round(i.carbs * f), fat: Math.round(i.fat * f) }
    }),
  }))
}

/** Which food styles a preference allows. */
export function prefAllows(pref: DietPref, style: 'vegan' | 'veg' | 'egg' | 'meat'): boolean {
  if (pref === 'any') return true
  if (pref === 'egg') return style !== 'meat'
  if (pref === 'veg') return style === 'veg' || style === 'vegan'
  return style === 'vegan'
}

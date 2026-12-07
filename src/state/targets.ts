import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import {
  ageFrom, bmi, bmr, bodyFatNavy, calorieTarget, ffmi, healthyWeightRange, leanMassKg, macroTargets, tdee, waterTargetMl,
  type Macros,
} from '../logic/nutrition'
import { loadSettings, type Settings } from './settings'

export interface BodyTargets {
  settings: Settings
  weightKg: number | null
  age: number | null
  /** True when height, weight and age are all known. */
  complete: boolean
  bmi: number | null
  healthyKg: [number, number] | null
  bmr: number | null
  tdee: number | null
  /** Daily calories to aim for: the user's own number if set, else calculated, else 2000. */
  kcal: number
  kcalIsPersonal: boolean
  macros: Macros
  waterMl: number | null
  bodyFat: number | null
  leanKg: number | null
  ffmi: number | null
  measures: Record<string, number>
}

export async function loadTargets(): Promise<BodyTargets> {
  const s = await loadSettings()
  const entries = (await db.body.orderBy('at').toArray()).filter((b) => !b.del)
  const weightKg = [...entries].reverse().find((b) => b.weightKg != null)?.weightKg ?? null
  const measures: Record<string, number> = {}
  for (const e of entries) Object.assign(measures, e.measurements ?? {})
  const age = ageFrom(s.birthYear)
  const h = s.heightCm
  const complete = !!(h && weightKg && age)
  const b = complete ? bmr(weightKg!, h!, age!, s.sex) : null
  const t = b != null ? tdee(b, s.activity) : null
  const calc = t != null ? calorieTarget(t, s.goal, s.sex) : null
  const kcal = s.kcalTarget ?? calc ?? 2000
  const fat = h ? bodyFatNavy(s.sex, h, measures.waist, measures.neck, measures.hips) : null
  const lean = fat != null && weightKg ? leanMassKg(weightKg, fat) : null
  return {
    settings: s, weightKg, age, complete,
    bmi: h && weightKg ? bmi(weightKg, h) : null,
    healthyKg: h ? healthyWeightRange(h) : null,
    bmr: b, tdee: t, kcal, kcalIsPersonal: s.kcalTarget != null || calc != null,
    macros: macroTargets(kcal, weightKg ?? 70, s.goal),
    waterMl: weightKg ? waterTargetMl(weightKg) : null,
    bodyFat: fat, leanKg: lean, ffmi: lean != null && h ? ffmi(lean, h) : null, measures,
  }
}

export function useTargets(): BodyTargets | undefined {
  return useLiveQuery(loadTargets, [])
}

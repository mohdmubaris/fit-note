import { db, type FitDB } from './db'
import { newId } from './ids'
import { dayKey } from '../logic/dates'

// Every write goes to Dexie first (offline-first) and stamps `mt` for sync.

export async function addWater(ml: number, d: FitDB = db): Promise<number> {
  const now = Date.now()
  return d.water.add({ id: newId(now), at: now, ml, mt: now })
}

export async function logWeight(weightKg: number, d: FitDB = db): Promise<number> {
  const now = Date.now()
  return d.body.add({ id: newId(now), at: now, weightKg, mt: now })
}

/** One steps row per day; logging again replaces the day's total. */
export async function setSteps(steps: number, day: string = dayKey(), d: FitDB = db): Promise<void> {
  const now = Date.now()
  const existing = await d.steps.where('day').equals(day).first()
  if (existing) await d.steps.update(existing.id, { steps, mt: now, del: undefined })
  else await d.steps.add({ id: newId(now), day, steps, mt: now })
}

import { db, type FitDB } from './db'
import { newId } from './ids'
import { live } from './workouts'
import { DAY, dayKey } from '../logic/dates'
import { computeBadges, type Badge } from '../logic/goals'

/** Finished workouts (newest first), their finished sets, and all exercises. */
export async function loadTraining(d: FitDB = db) {
  const workouts = live(await d.workouts.toArray()).filter((w) => w.endedAt).sort((a, b) => b.startedAt - a.startedAt)
  const ids = new Set(workouts.map((w) => w.id))
  const sets = live(await d.sets.toArray()).filter((s) => s.done && ids.has(s.workoutId))
  const exercises = await d.exercises.toArray()
  return { workouts, sets, exercises, exById: new Map(exercises.map((e) => [e.id, e])) }
}

export async function loadBadges(waterGoalMl: number, d: FitDB = db): Promise<Badge[]> {
  const { workouts, sets } = await loadTraining(d)
  const waterByDay = new Map<string, number>()
  for (const w of live(await d.water.where('at').aboveOrEqual(Date.now() - 400 * DAY).toArray())) {
    const k = dayKey(w.at)
    waterByDay.set(k, (waterByDay.get(k) ?? 0) + w.ml)
  }
  return computeBadges({ workouts, sets, waterByDay, waterGoalMl })
}

/**
 * Finds badges earned since the last check, records a notice for each and remembers them.
 * Returns the new ones so the UI can celebrate.
 */
export async function claimNewBadges(waterGoalMl: number, d: FitDB = db): Promise<Badge[]> {
  const earned = (await loadBadges(waterGoalMl, d)).filter((b) => b.earned)
  const seen = new Set(((await d.settings.get('badgesSeen'))?.value as string[] | undefined) ?? [])
  const fresh = earned.filter((b) => !seen.has(b.id))
  if (fresh.length === 0) return []
  const now = Date.now()
  await d.transaction('rw', d.settings, d.notices, async () => {
    await d.notices.bulkAdd(fresh.map((b, i) => ({ id: newId(now) + i, at: now, emoji: b.emoji, text: `New badge: ${b.title}`, read: 0 as const })))
    await d.settings.put({ key: 'badgesSeen', value: [...seen, ...fresh.map((b) => b.id)] })
  })
  return fresh
}

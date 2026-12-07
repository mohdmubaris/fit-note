/**
 * DEV ONLY: fills this browser's Fit Note database with six weeks of realistic training so the App Store
 * screenshots (dev/screenshots.cjs) show a lived-in app. Never imported by the app itself.
 */
import { db } from '../src/db/db'
import { newId } from '../src/db/ids'
import { TEMPLATES } from '../src/db/seed/templates'
import { applyPlanDays } from '../src/screens/Plans'
import { dayKey } from '../src/logic/dates'
import { setSetting } from '../src/state/settings'
import type { SetRow, Workout } from '../src/db/types'
import { createElement } from 'react'
import { nav } from '../src/state/nav'
import { ExerciseDetail } from '../src/screens/Exercises'

/** Opens an exercise's page (for the screenshot of the exercise animation). */
export function openExercise(id: number): void {
  nav.push(() => createElement(ExerciseDetail, { id }))
}

const DAY = 86_400_000

export async function seedDemo(): Promise<void> {
  await Promise.all([db.workouts.clear(), db.sets.clear(), db.body.clear(), db.water.clear(), db.steps.clear(), db.plans.clear(), db.food.clear()])
  const ppl = TEMPLATES.find((t) => t.key === 'ppl')!
  await applyPlanDays(ppl.name, ppl.emoji, ppl.days)
  const byId = new Map((await db.exercises.toArray()).map((e) => [e.id, e]))

  const today = new Date(); today.setHours(0, 0, 0, 0)
  const start = today.getTime() - 41 * DAY
  // starting working weights; each finished session nudges them up
  const kg: Record<string, number> = {
    'Bench Press': 70, 'Overhead Press': 40, 'Incline Dumbbell Press': 24, 'Lateral Raise': 8, 'Triceps Pushdown': 25, 'Overhead Triceps Extension': 20,
    Deadlift: 110, 'Barbell Row': 60, 'Face Pull': 20, 'Barbell Curl': 30, 'Hammer Curl': 14,
    Squat: 90, 'Romanian Deadlift': 80, 'Leg Press': 140, 'Lying Leg Curl': 35, 'Standing Calf Raise': 60,
  }
  let n = 0
  for (let t = start; t <= today.getTime(); t += DAY) {
    const dow = new Date(t).getDay()
    if (dow === 0 || dow === 3) continue // rest days
    const dayPlan = ppl.days[n % 3]
    n++
    // today's session was this morning
    const at = t === today.getTime() ? t + 7 * 3_600_000 : t + 18 * 3_600_000 + (n % 4) * 600_000
    const id = newId(at)
    const sets: SetRow[] = []
    const order: number[] = []
    let clock = at
    for (const item of dayPlan.items) {
      const ex = byId.get(item.exerciseId)
      if (!ex) continue
      order.push(ex.id)
      for (let s = 0; s < item.sets; s++) {
        clock += 150_000
        const w = kg[ex.name]
        sets.push({
          id: newId(clock), mt: clock, workoutId: id, exerciseId: ex.id, order: sets.length, done: 1, at: clock,
          ...(ex.kind === 'bodyweight' ? { kg: 0, reps: Math.max(5, item.reps - (s > 1 ? 1 : 0)) } : { kg: w, reps: Math.max(4, item.reps - (s > 1 ? 1 : 0)) }),
        })
      }
      if (kg[ex.name] != null) kg[ex.name] = Math.round((kg[ex.name] + (ex.name === 'Deadlift' || ex.name === 'Squat' || ex.name === 'Leg Press' ? 2.5 : 1.25)) * 4) / 4
    }
    const w: Workout = { id, mt: clock, name: dayPlan.name, startedAt: at, endedAt: clock + 120_000, order, kcal: 320 + (n % 5) * 25 }
    await db.workouts.add(w)
    await db.sets.bulkAdd(sets)
  }

  // body weight trending down slowly, water and steps every day
  for (let i = 41; i >= 0; i--) {
    const t = today.getTime() - i * DAY
    if (i % 3 === 0) await db.body.add({ id: newId(t + 7 * 3_600_000), mt: t, at: t + 7 * 3_600_000, weightKg: Math.round((82.4 - (41 - i) * 0.06 + Math.sin(i) * 0.25) * 10) / 10 })
    await db.steps.add({ id: newId(t + 1), mt: t, day: dayKey(t), steps: i === 0 ? 7480 : 6500 + Math.round(Math.abs(Math.sin(i * 1.7)) * 6000) })
    for (let g = 0; g < (i === 0 ? 5 : 8); g++) await db.water.add({ id: newId(t + (9 + g) * 3_600_000), mt: t, at: t + (9 + g) * 3_600_000, ml: 250 })
  }
  const now = Date.now()
  for (const [name, kcal, p, c, f, meal] of [
    ['Oats with berries', 420, 18, 64, 9, 'Breakfast'], ['Chicken rice bowl', 640, 48, 70, 14, 'Lunch'], ['Greek yogurt', 160, 17, 9, 4, 'Snack'],
  ] as const) await db.food.add({ id: newId(now), mt: now, at: today.getTime() + 9 * 3_600_000, name, kcal, protein: p, carbs: c, fat: f, meal })

  await setSetting('onboarded', true)
}

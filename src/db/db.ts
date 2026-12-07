import Dexie, { type Table } from 'dexie'
import type {
  BodyEntry, Diet, Exercise, FoodEntry, Notice, Photo, Plan, SetRow, Setting, StepsEntry, WaterEntry, Widget, Workout,
} from './types'
import { SEED_EXERCISES } from './seed/exercises'

export class FitDB extends Dexie {
  exercises!: Table<Exercise, number>
  plans!: Table<Plan, number>
  workouts!: Table<Workout, number>
  sets!: Table<SetRow, number>
  body!: Table<BodyEntry, number>
  water!: Table<WaterEntry, number>
  steps!: Table<StepsEntry, number>
  settings!: Table<Setting, string>
  notices!: Table<Notice, number>
  widgets!: Table<Widget, number>
  photos!: Table<Photo, number>
  diets!: Table<Diet, number>
  food!: Table<FoodEntry, number>

  constructor(name = 'fitnote') {
    super(name)
    this.version(1).stores({
      exercises: 'id, name, kind, custom, archived, mt',
      plans: 'id, active, mt',
      workouts: 'id, startedAt, endedAt, planId, mt',
      sets: 'id, workoutId, exerciseId, [exerciseId+done], at, mt',
      body: 'id, at, mt',
      water: 'id, at, mt',
      steps: 'id, &day, mt',
      settings: 'key',
      notices: 'id, at',
      widgets: 'id, order',
    })
    // v2: progress photos — kept on this device only, never synced or backed up.
    this.version(2).stores({ photos: 'id, at' })
    // v3: diets and the food log.
    this.version(3).stores({ diets: 'id, active, mt', food: 'id, at, mt' })
  }
}

export const db = new FitDB()

/** Tables that sync between devices (Phase 2). */
export const SYNCED_TABLES = ['exercises', 'plans', 'workouts', 'sets', 'body', 'water', 'steps', 'diets', 'food'] as const

/** Adds any built-in exercises that are missing (first run, or after an app update). */
export async function ensureSeed(d: FitDB = db): Promise<void> {
  const have = new Set(await d.exercises.where('id').belowOrEqual(SEED_EXERCISES.length).primaryKeys())
  const missing = SEED_EXERCISES.filter((e) => !have.has(e.id))
  if (missing.length) await d.exercises.bulkAdd(missing)
}

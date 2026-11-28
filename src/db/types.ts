export type Muscle =
  | 'chest' | 'back' | 'shoulders' | 'biceps' | 'triceps' | 'forearms' | 'core'
  | 'quads' | 'hamstrings' | 'glutes' | 'calves' | 'full' | 'cardio'

export type Equipment =
  | 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'kettlebell' | 'band' | 'other'

export type ExerciseKind = 'strength' | 'cardio' | 'stretch' | 'bodyweight'

/** Every synced row carries `mt` (modified time) and an optional tombstone `del`. */
export interface Synced {
  id: number
  mt: number
  del?: 1
}

export interface Exercise extends Synced {
  name: string
  emoji: string
  /** First entry is the primary muscle. */
  muscles: Muscle[]
  equipment: Equipment
  kind: ExerciseKind
  custom: 0 | 1
  archived: 0 | 1
  fav?: 0 | 1
}

export interface PlanItem { exerciseId: number; sets: number; reps: number; rest: number }
export interface PlanDay { name: string; items: PlanItem[] }
export interface Plan extends Synced {
  name: string
  emoji: string
  days: PlanDay[]
  active: 0 | 1
  /** A saved template: listed under "My templates", never the plan of the day. */
  isTemplate?: 1
}

export interface Workout extends Synced {
  name: string
  planId?: number
  dayName?: string
  dayIndex?: number
  startedAt: number
  endedAt?: number
  notes?: string
  kcal?: number
  /** Exercise ids in display order; equal `superset` group numbers are linked. */
  order: number[]
  supersets?: Record<number, number>
  /** Workout clock: when it was last started (undefined = not running). It never starts by itself. */
  clockStart?: number
  /** Workout clock: time already counted before the last start, in ms. */
  clockMs?: number
  /** Rest seconds per exercise id. */
  rests?: Record<number, number>
  /** Notes per exercise id. */
  exNotes?: Record<number, string>
}

export interface SetRow extends Synced {
  workoutId: number
  exerciseId: number
  order: number
  kg?: number
  reps?: number
  seconds?: number
  meters?: number
  rpe?: number
  done: 0 | 1
  isPR?: 0 | 1
  /** Warm-up set: never counts for volume or PRs. */
  warm?: 1
  at: number
}

export interface BodyEntry extends Synced {
  at: number
  weightKg?: number
  measurements?: Record<string, number>
}

export interface WaterEntry extends Synced { at: number; ml: number }
export interface StepsEntry extends Synced { day: string; steps: number }

export interface Setting { key: string; value: unknown }
export interface Notice { id: number; at: number; emoji: string; text: string; read: 0 | 1 }
export interface Widget { id: number; order: number; kind: string; size: 's' | 'm' | 'l'; color?: string }
export interface Photo { id: number; at: number; blob: Blob }

import type { Meal } from '../logic/nutrition'

/** A day of eating: the user's own or one made from a suggested plan. */
export interface Diet extends Synced { name: string; emoji: string; meals: Meal[]; active: 0 | 1 }

/** Something eaten. `meal` links it to a meal of a diet ("dietId:index") so it can be un-ticked. */
export interface FoodEntry extends Synced { at: number; name: string; kcal: number; protein: number; carbs: number; fat: number; meal?: string }

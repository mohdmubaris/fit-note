import type { PlanDay } from '../types'
import { seedId } from './exercises'

export interface PlanTemplate {
  key: string
  name: string
  emoji: string
  desc: string
  level: 'Beginner' | 'Intermediate' | 'Any'
  days: PlanDay[]
}

type Item = [name: string, sets: number, reps: number, rest: number]

const day = (name: string, items: Item[]): PlanDay => ({
  name,
  items: items.map(([n, sets, reps, rest]) => ({ exerciseId: seedId(n), sets, reps, rest })),
})

export const TEMPLATES: PlanTemplate[] = [
  {
    key: 'ppl', name: 'Push / Pull / Legs', emoji: '🔁', level: 'Intermediate',
    desc: '3 days, repeat twice a week',
    days: [
      day('Push day', [['Bench Press', 4, 8, 120], ['Overhead Press', 3, 8, 120], ['Incline Dumbbell Press', 3, 10, 90], ['Lateral Raise', 3, 15, 60], ['Triceps Pushdown', 3, 12, 60], ['Overhead Triceps Extension', 3, 12, 60]]),
      day('Pull day', [['Deadlift', 3, 5, 180], ['Pull-Up', 3, 8, 120], ['Barbell Row', 3, 8, 120], ['Face Pull', 3, 15, 60], ['Barbell Curl', 3, 10, 60], ['Hammer Curl', 3, 12, 60]]),
      day('Leg day', [['Squat', 4, 6, 180], ['Romanian Deadlift', 3, 8, 120], ['Leg Press', 3, 10, 120], ['Lying Leg Curl', 3, 12, 60], ['Standing Calf Raise', 4, 12, 60], ['Hanging Leg Raise', 3, 12, 60]]),
    ],
  },
  {
    key: 'full', name: 'Full body', emoji: '🧍', level: 'Any',
    desc: '3 days a week, everything each time',
    days: [
      day('Full body A', [['Squat', 3, 8, 150], ['Bench Press', 3, 8, 120], ['Barbell Row', 3, 8, 120], ['Dumbbell Shoulder Press', 3, 10, 90], ['Plank', 3, 0, 60]]),
      day('Full body B', [['Deadlift', 3, 5, 180], ['Incline Dumbbell Press', 3, 10, 90], ['Lat Pulldown', 3, 10, 90], ['Lunge', 3, 10, 90], ['Dumbbell Curl', 3, 12, 60]]),
      day('Full body C', [['Leg Press', 3, 10, 120], ['Overhead Press', 3, 8, 120], ['Seated Cable Row', 3, 10, 90], ['Hip Thrust', 3, 10, 90], ['Triceps Pushdown', 3, 12, 60]]),
    ],
  },
  {
    key: 'ul', name: 'Upper / Lower', emoji: '↕️', level: 'Intermediate',
    desc: '4 days a week',
    days: [
      day('Upper A', [['Bench Press', 4, 6, 150], ['Barbell Row', 4, 6, 150], ['Overhead Press', 3, 8, 120], ['Lat Pulldown', 3, 10, 90], ['Barbell Curl', 3, 10, 60], ['Skull Crusher', 3, 10, 60]]),
      day('Lower A', [['Squat', 4, 6, 180], ['Romanian Deadlift', 3, 8, 120], ['Leg Extension', 3, 12, 60], ['Lying Leg Curl', 3, 12, 60], ['Standing Calf Raise', 4, 12, 60]]),
      day('Upper B', [['Incline Dumbbell Press', 4, 10, 90], ['Pull-Up', 4, 8, 120], ['Lateral Raise', 3, 15, 60], ['Seated Cable Row', 3, 10, 90], ['Hammer Curl', 3, 12, 60], ['Rope Pushdown', 3, 12, 60]]),
      day('Lower B', [['Deadlift', 3, 5, 180], ['Leg Press', 3, 10, 120], ['Bulgarian Split Squat', 3, 10, 90], ['Hip Thrust', 3, 10, 90], ['Seated Calf Raise', 4, 15, 60]]),
    ],
  },
  {
    key: '5x5', name: '5×5 Strength', emoji: '🏋️', level: 'Beginner',
    desc: '3 days a week, heavy basics',
    days: [
      day('Workout A', [['Squat', 5, 5, 180], ['Bench Press', 5, 5, 180], ['Barbell Row', 5, 5, 180]]),
      day('Workout B', [['Squat', 5, 5, 180], ['Overhead Press', 5, 5, 180], ['Deadlift', 1, 5, 180]]),
    ],
  },
  {
    key: 'beginner', name: 'Beginner machines', emoji: '🌱', level: 'Beginner',
    desc: '3 easy days to learn the gym',
    days: [
      day('Day 1', [['Chest Press Machine', 3, 12, 90], ['Lat Pulldown', 3, 12, 90], ['Leg Press', 3, 12, 90], ['Machine Shoulder Press', 2, 12, 90], ['Plank', 3, 0, 60]]),
      day('Day 2', [['Machine Row', 3, 12, 90], ['Pec Deck', 3, 12, 60], ['Leg Extension', 3, 12, 60], ['Seated Leg Curl', 3, 12, 60], ['Crunch', 3, 15, 45]]),
      day('Day 3', [['Goblet Squat', 3, 10, 90], ['Dumbbell Bench Press', 3, 10, 90], ['Dumbbell Row', 3, 10, 90], ['Dumbbell Curl', 2, 12, 60], ['Triceps Pushdown', 2, 12, 60]]),
    ],
  },
  {
    key: 'home', name: 'Home · no equipment', emoji: '🏠', level: 'Any',
    desc: '3 days, just your body',
    days: [
      day('Home upper', [['Push-Up', 4, 12, 60], ['Pike Push-Up', 3, 8, 60], ['Inverted Row', 3, 10, 60], ['Bench Dip', 3, 12, 60], ['Plank', 3, 0, 45]]),
      day('Home lower', [['Bodyweight Squat', 4, 20, 60], ['Reverse Lunge', 3, 12, 60], ['Glute Bridge', 3, 15, 45], ['Bodyweight Calf Raise', 3, 20, 45], ['Wall Sit', 3, 0, 60]]),
      day('Home full', [['Burpee', 3, 10, 60], ['Mountain Climber', 3, 20, 45], ['Jump Squat', 3, 12, 60], ['Diamond Push-Up', 3, 8, 60], ['Bicycle Crunch', 3, 20, 45]]),
    ],
  },
]

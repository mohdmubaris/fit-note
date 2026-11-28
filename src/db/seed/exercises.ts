import type { Equipment, Exercise, ExerciseKind, Muscle } from '../types'

// name | emoji | muscles (primary first) | equipment | kind
// APPEND ONLY: an exercise's id is its position in this list (1-based), and
// ids must stay the same on every device and in every version.
const RAW = `
Bench Press|🏋️|chest,triceps,shoulders|barbell|strength
Incline Bench Press|🏋️|chest,shoulders,triceps|barbell|strength
Decline Bench Press|🏋️|chest,triceps|barbell|strength
Dumbbell Bench Press|💪|chest,triceps,shoulders|dumbbell|strength
Incline Dumbbell Press|💪|chest,shoulders,triceps|dumbbell|strength
Dumbbell Fly|💪|chest|dumbbell|strength
Incline Dumbbell Fly|💪|chest,shoulders|dumbbell|strength
Cable Crossover|🔗|chest|cable|strength
Chest Press Machine|⚙️|chest,triceps|machine|strength
Pec Deck|⚙️|chest|machine|strength
Push-Up|🤸|chest,triceps,shoulders|bodyweight|bodyweight
Incline Push-Up|🤸|chest,triceps|bodyweight|bodyweight
Decline Push-Up|🤸|chest,shoulders,triceps|bodyweight|bodyweight
Chest Dip|🤸|chest,triceps|bodyweight|bodyweight
Deadlift|🏋️|back,hamstrings,glutes|barbell|strength
Pull-Up|🤸|back,biceps|bodyweight|bodyweight
Chin-Up|🤸|back,biceps|bodyweight|bodyweight
Assisted Pull-Up|⚙️|back,biceps|machine|strength
Lat Pulldown|🔗|back,biceps|cable|strength
Close-Grip Pulldown|🔗|back,biceps|cable|strength
Barbell Row|🏋️|back,biceps|barbell|strength
Dumbbell Row|💪|back,biceps|dumbbell|strength
T-Bar Row|🏋️|back,biceps|barbell|strength
Seated Cable Row|🔗|back,biceps|cable|strength
Machine Row|⚙️|back,biceps|machine|strength
Inverted Row|🤸|back,biceps|bodyweight|bodyweight
Face Pull|🔗|shoulders,back|cable|strength
Straight-Arm Pulldown|🔗|back|cable|strength
Rack Pull|🏋️|back,glutes|barbell|strength
Back Extension|🤸|back,glutes,hamstrings|bodyweight|bodyweight
Good Morning|🏋️|hamstrings,back,glutes|barbell|strength
Barbell Shrug|🏋️|back,forearms|barbell|strength
Dumbbell Shrug|💪|back,forearms|dumbbell|strength
Overhead Press|🏋️|shoulders,triceps|barbell|strength
Dumbbell Shoulder Press|💪|shoulders,triceps|dumbbell|strength
Arnold Press|💪|shoulders,triceps|dumbbell|strength
Machine Shoulder Press|⚙️|shoulders,triceps|machine|strength
Lateral Raise|💪|shoulders|dumbbell|strength
Cable Lateral Raise|🔗|shoulders|cable|strength
Front Raise|💪|shoulders|dumbbell|strength
Rear Delt Fly|💪|shoulders,back|dumbbell|strength
Reverse Pec Deck|⚙️|shoulders,back|machine|strength
Upright Row|🏋️|shoulders,back|barbell|strength
Push Press|🏋️|shoulders,triceps,quads|barbell|strength
Pike Push-Up|🤸|shoulders,triceps|bodyweight|bodyweight
Handstand Push-Up|🤸|shoulders,triceps|bodyweight|bodyweight
Barbell Curl|🏋️|biceps,forearms|barbell|strength
EZ-Bar Curl|🏋️|biceps,forearms|barbell|strength
Dumbbell Curl|💪|biceps|dumbbell|strength
Hammer Curl|💪|biceps,forearms|dumbbell|strength
Incline Dumbbell Curl|💪|biceps|dumbbell|strength
Preacher Curl|🏋️|biceps|barbell|strength
Concentration Curl|💪|biceps|dumbbell|strength
Cable Curl|🔗|biceps|cable|strength
Machine Curl|⚙️|biceps|machine|strength
Spider Curl|💪|biceps|dumbbell|strength
Triceps Pushdown|🔗|triceps|cable|strength
Rope Pushdown|🔗|triceps|cable|strength
Skull Crusher|🏋️|triceps|barbell|strength
Overhead Triceps Extension|💪|triceps|dumbbell|strength
Cable Overhead Extension|🔗|triceps|cable|strength
Triceps Dip|🤸|triceps,chest|bodyweight|bodyweight
Bench Dip|🤸|triceps|bodyweight|bodyweight
Diamond Push-Up|🤸|triceps,chest|bodyweight|bodyweight
Triceps Kickback|💪|triceps|dumbbell|strength
Close-Grip Bench Press|🏋️|triceps,chest|barbell|strength
Wrist Curl|💪|forearms|dumbbell|strength
Reverse Wrist Curl|💪|forearms|dumbbell|strength
Reverse Curl|🏋️|forearms,biceps|barbell|strength
Farmer's Carry|💪|forearms,core,full|dumbbell|strength
Dead Hang|🤸|forearms,back|bodyweight|bodyweight
Squat|🏋️|quads,glutes,hamstrings|barbell|strength
Front Squat|🏋️|quads,glutes,core|barbell|strength
Goblet Squat|💪|quads,glutes|dumbbell|strength
Leg Press|⚙️|quads,glutes|machine|strength
Hack Squat|⚙️|quads,glutes|machine|strength
Leg Extension|⚙️|quads|machine|strength
Bulgarian Split Squat|🦵|quads,glutes|dumbbell|strength
Lunge|🦵|quads,glutes|dumbbell|strength
Walking Lunge|🦵|quads,glutes|dumbbell|strength
Reverse Lunge|🦵|quads,glutes|dumbbell|strength
Step-Up|🦵|quads,glutes|dumbbell|strength
Bodyweight Squat|🦵|quads,glutes|bodyweight|bodyweight
Jump Squat|🦵|quads,glutes,calves|bodyweight|bodyweight
Pistol Squat|🦵|quads,glutes|bodyweight|bodyweight
Wall Sit|🦵|quads|bodyweight|bodyweight
Sissy Squat|🦵|quads|bodyweight|bodyweight
Romanian Deadlift|🏋️|hamstrings,glutes,back|barbell|strength
Stiff-Leg Deadlift|🏋️|hamstrings,glutes,back|barbell|strength
Dumbbell Romanian Deadlift|💪|hamstrings,glutes|dumbbell|strength
Sumo Deadlift|🏋️|glutes,hamstrings,back|barbell|strength
Lying Leg Curl|⚙️|hamstrings|machine|strength
Seated Leg Curl|⚙️|hamstrings|machine|strength
Nordic Curl|🦵|hamstrings|bodyweight|bodyweight
Hip Thrust|🏋️|glutes,hamstrings|barbell|strength
Glute Bridge|🍑|glutes,hamstrings|bodyweight|bodyweight
Cable Kickback|🔗|glutes|cable|strength
Hip Abduction|⚙️|glutes|machine|strength
Hip Adduction|⚙️|quads|machine|strength
Kettlebell Swing|🔔|glutes,hamstrings,core|kettlebell|strength
Standing Calf Raise|🦵|calves|machine|strength
Seated Calf Raise|🦵|calves|machine|strength
Leg Press Calf Raise|⚙️|calves|machine|strength
Bodyweight Calf Raise|🦵|calves|bodyweight|bodyweight
Plank|🧱|core|bodyweight|bodyweight
Side Plank|🧱|core|bodyweight|bodyweight
Crunch|🔥|core|bodyweight|bodyweight
Sit-Up|🔥|core|bodyweight|bodyweight
Hanging Leg Raise|🤸|core|bodyweight|bodyweight
Lying Leg Raise|🔥|core|bodyweight|bodyweight
Russian Twist|🔥|core|bodyweight|bodyweight
Bicycle Crunch|🔥|core|bodyweight|bodyweight
Cable Crunch|🔗|core|cable|strength
Ab Wheel Rollout|🛞|core|other|bodyweight
Mountain Climber|⛰️|core,cardio|bodyweight|bodyweight
Dead Bug|🪲|core|bodyweight|bodyweight
Bird Dog|🐦|core,back|bodyweight|bodyweight
V-Up|🔥|core|bodyweight|bodyweight
Hollow Hold|🔥|core|bodyweight|bodyweight
Pallof Press|🔗|core|cable|strength
Woodchopper|🪓|core|cable|strength
Power Clean|🏋️|full,back,quads|barbell|strength
Clean and Jerk|🏋️|full,shoulders,quads|barbell|strength
Snatch|🏋️|full,shoulders,back|barbell|strength
Thruster|🏋️|full,quads,shoulders|barbell|strength
Burpee|🤸|full,cardio|bodyweight|bodyweight
Turkish Get-Up|🔔|full,core,shoulders|kettlebell|strength
Kettlebell Snatch|🔔|full,shoulders|kettlebell|strength
Kettlebell Goblet Squat|🔔|quads,glutes|kettlebell|strength
Battle Ropes|🪢|full,cardio,shoulders|other|bodyweight
Sled Push|🛷|full,quads,glutes|other|strength
Box Jump|📦|quads,glutes,calves|bodyweight|bodyweight
Muscle-Up|🤸|back,chest,triceps|bodyweight|bodyweight
Band Pull-Apart|🎗️|shoulders,back|band|strength
Band Row|🎗️|back,biceps|band|strength
Band Curl|🎗️|biceps|band|strength
Band Squat|🎗️|quads,glutes|band|strength
Running|🏃|cardio,quads,calves|other|cardio
Treadmill Run|🏃|cardio,quads,calves|machine|cardio
Walking|🚶|cardio|other|cardio
Incline Walk|🚶|cardio,glutes,calves|machine|cardio
Cycling|🚴|cardio,quads|other|cardio
Stationary Bike|🚴|cardio,quads|machine|cardio
Rowing Machine|🚣|cardio,back|machine|cardio
Elliptical|🏃|cardio|machine|cardio
Stair Climber|🪜|cardio,glutes,quads|machine|cardio
Jump Rope|🪢|cardio,calves|other|cardio
Swimming|🏊|cardio,full|other|cardio
Hiking|🥾|cardio,quads,glutes|other|cardio
HIIT|⚡|cardio,full|bodyweight|cardio
Sprints|💨|cardio,hamstrings,quads|other|cardio
Jumping Jacks|⭐|cardio,full|bodyweight|cardio
High Knees|🏃|cardio,quads|bodyweight|cardio
Boxing|🥊|cardio,shoulders,core|other|cardio
Dancing|💃|cardio|other|cardio
Football|⚽|cardio|other|cardio
Basketball|🏀|cardio|other|cardio
Hamstring Stretch|🧘|hamstrings|bodyweight|stretch
Quad Stretch|🧘|quads|bodyweight|stretch
Hip Flexor Stretch|🧘|quads,glutes|bodyweight|stretch
Pigeon Pose|🧘|glutes|bodyweight|stretch
Child's Pose|🧘|back|bodyweight|stretch
Downward Dog|🧘|hamstrings,shoulders,calves|bodyweight|stretch
Cobra Stretch|🧘|core,back|bodyweight|stretch
Cat-Cow|🧘|back,core|bodyweight|stretch
Shoulder Stretch|🧘|shoulders|bodyweight|stretch
Chest Stretch|🧘|chest|bodyweight|stretch
Triceps Stretch|🧘|triceps|bodyweight|stretch
Calf Stretch|🧘|calves|bodyweight|stretch
Neck Stretch|🧘|back|bodyweight|stretch
World's Greatest Stretch|🧘|full|bodyweight|stretch
Yoga Flow|🧘|full|bodyweight|stretch
Foam Rolling|🧻|full|other|stretch
`

export const SEED_EXERCISES: Exercise[] = RAW.trim().split('\n').map((line, i) => {
  const [name, emoji, muscles, equipment, kind] = line.split('|')
  return {
    id: i + 1,
    mt: 0,
    name,
    emoji,
    muscles: muscles.split(',') as Muscle[],
    equipment: equipment as Equipment,
    kind: kind as ExerciseKind,
    custom: 0,
    archived: 0,
  }
})

const byName = new Map(SEED_EXERCISES.map((e) => [e.name, e.id]))

export function seedId(name: string): number {
  const id = byName.get(name)
  if (!id) throw new Error(`Unknown built-in exercise: ${name}`)
  return id
}

export const MUSCLES: { id: Muscle; label: string; emoji: string }[] = [
  { id: 'chest', label: 'Chest', emoji: '🫁' },
  { id: 'back', label: 'Back', emoji: '🔙' },
  { id: 'shoulders', label: 'Shoulders', emoji: '🤷' },
  { id: 'biceps', label: 'Biceps', emoji: '💪' },
  { id: 'triceps', label: 'Triceps', emoji: '🦾' },
  { id: 'forearms', label: 'Forearms', emoji: '✊' },
  { id: 'core', label: 'Core', emoji: '🔥' },
  { id: 'quads', label: 'Quads', emoji: '🦵' },
  { id: 'hamstrings', label: 'Hamstrings', emoji: '🦿' },
  { id: 'glutes', label: 'Glutes', emoji: '🍑' },
  { id: 'calves', label: 'Calves', emoji: '🦶' },
  { id: 'full', label: 'Full body', emoji: '🧍' },
  { id: 'cardio', label: 'Cardio', emoji: '🫀' },
]

/** Held for time instead of counted in reps. */
const TIMED = new Set(['Plank', 'Side Plank', 'Wall Sit', 'Hollow Hold', 'Dead Hang', "Farmer's Carry", 'Battle Ropes'])
export const isTimed = (ex: Pick<Exercise, 'name' | 'kind'>): boolean => ex.kind === 'stretch' || TIMED.has(ex.name)

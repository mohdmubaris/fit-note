// Builds the exercise demo media: two photos (start / end position) per exercise plus short
// how-to steps, from the public-domain "Free Exercise DB" (https://github.com/yuhonas/free-exercise-db, Unlicense).
//
//   node scripts/make-exercise-media.mjs --report     only show which exercises match
//   node scripts/make-exercise-media.mjs              download, resize to WebP and write the index
//
// Output: public/exercises/<id>-0.webp, <id>-1.webp and src/db/seed/exerciseMedia.ts
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main'
const reportOnly = process.argv.includes('--report')

// Our name → dataset name, where the wording differs.
const ALIAS = {
  'Bench Press': 'Barbell Bench Press - Medium Grip',
  'Incline Bench Press': 'Barbell Incline Bench Press - Medium Grip',
  'Decline Bench Press': 'Decline Barbell Bench Press',
  'Dumbbell Bench Press': 'Dumbbell Bench Press',
  'Incline Dumbbell Press': 'Incline Dumbbell Press',
  'Dumbbell Fly': 'Dumbbell Flyes',
  'Incline Dumbbell Fly': 'Incline Dumbbell Flyes',
  'Cable Crossover': 'Cable Crossover',
  'Chest Press Machine': 'Machine Bench Press',
  'Pec Deck': 'Butterfly',
  'Push-Up': 'Pushups',
  'Incline Push-Up': 'Incline Push-Up',
  'Decline Push-Up': 'Decline Push-Up',
  'Chest Dip': 'Dips - Chest Version',
  'Deadlift': 'Barbell Deadlift',
  'Pull-Up': 'Pullups',
  'Chin-Up': 'Chin-Up',
  'Assisted Pull-Up': 'Band Assisted Pull-Up',
  'Lat Pulldown': 'Wide-Grip Lat Pulldown',
  'Close-Grip Pulldown': 'Close-Grip Front Lat Pulldown',
  'Barbell Row': 'Bent Over Barbell Row',
  'Dumbbell Row': 'One-Arm Dumbbell Row',
  'T-Bar Row': 'T-Bar Row with Handle',
  'Seated Cable Row': 'Seated Cable Rows',
  'Machine Row': 'Leverage Iso Row',
  'Inverted Row': 'Inverted Row',
  'Face Pull': 'Face Pull',
  'Straight-Arm Pulldown': 'Straight-Arm Pulldown',
  'Rack Pull': 'Rack Pulls',
  'Back Extension': 'Hyperextensions (Back Extensions)',
  'Good Morning': 'Good Morning',
  'Barbell Shrug': 'Barbell Shrug',
  'Dumbbell Shrug': 'Dumbbell Shrug',
  'Overhead Press': 'Standing Military Press',
  'Dumbbell Shoulder Press': 'Dumbbell Shoulder Press',
  'Arnold Press': 'Arnold Dumbbell Press',
  'Machine Shoulder Press': 'Machine Shoulder (Military) Press',
  'Lateral Raise': 'Side Lateral Raise',
  'Cable Lateral Raise': 'Cable Seated Lateral Raise',
  'Front Raise': 'Front Dumbbell Raise',
  'Rear Delt Fly': 'Seated Bent-Over Rear Delt Raise',
  'Reverse Pec Deck': 'Reverse Machine Flyes',
  'Upright Row': 'Upright Barbell Row',
  'Push Press': 'Push Press',
  'Handstand Push-Up': 'Handstand Push-Ups',
  'Barbell Curl': 'Barbell Curl',
  'EZ-Bar Curl': 'EZ-Bar Curl',
  'Dumbbell Curl': 'Dumbbell Bicep Curl',
  'Hammer Curl': 'Hammer Curls',
  'Incline Dumbbell Curl': 'Incline Dumbbell Curl',
  'Preacher Curl': 'Preacher Curl',
  'Concentration Curl': 'Concentration Curls',
  'Cable Curl': 'Standing Biceps Cable Curl',
  'Machine Curl': 'Machine Bicep Curl',
  'Spider Curl': 'Spider Curl',
  'Triceps Pushdown': 'Triceps Pushdown',
  'Rope Pushdown': 'Triceps Pushdown - Rope Attachment',
  'Skull Crusher': 'EZ-Bar Skullcrusher',
  'Overhead Triceps Extension': 'Standing Dumbbell Triceps Extension',
  'Cable Overhead Extension': 'Cable Rope Overhead Triceps Extension',
  'Triceps Dip': 'Dips - Triceps Version',
  'Bench Dip': 'Bench Dips',
  'Diamond Push-Up': 'Push-Ups - Close Triceps Position',
  'Triceps Kickback': 'Tricep Dumbbell Kickback',
  'Close-Grip Bench Press': 'Close-Grip Barbell Bench Press',
  'Wrist Curl': 'Palms-Up Dumbbell Wrist Curl Over A Bench',
  'Reverse Wrist Curl': 'Palms-Down Dumbbell Wrist Curl Over A Bench',
  'Reverse Curl': 'Reverse Barbell Curl',
  "Farmer's Carry": "Farmer's Walk",
  'Squat': 'Barbell Squat',
  'Front Squat': 'Front Barbell Squat',
  'Goblet Squat': 'Goblet Squat',
  'Leg Press': 'Leg Press',
  'Hack Squat': 'Hack Squat',
  'Leg Extension': 'Leg Extensions',
  'Bulgarian Split Squat': 'Split Squat with Dumbbells',
  'Lunge': 'Dumbbell Lunges',
  'Walking Lunge': 'Bodyweight Walking Lunge',
  'Reverse Lunge': 'Dumbbell Rear Lunge',
  'Step-Up': 'Dumbbell Step Ups',
  'Bodyweight Squat': 'Bodyweight Squat',
  'Jump Squat': 'Freehand Jump Squat',
  'Pistol Squat': 'Kettlebell Pistol Squat',
  'Sissy Squat': 'Weighted Sissy Squat',
  'Romanian Deadlift': 'Romanian Deadlift',
  'Stiff-Leg Deadlift': 'Stiff-Legged Barbell Deadlift',
  'Dumbbell Romanian Deadlift': 'Stiff-Legged Dumbbell Deadlift',
  'Sumo Deadlift': 'Sumo Deadlift',
  'Lying Leg Curl': 'Lying Leg Curls',
  'Seated Leg Curl': 'Seated Leg Curl',
  'Nordic Curl': 'Natural Glute Ham Raise',
  'Hip Thrust': 'Barbell Hip Thrust',
  'Glute Bridge': 'Butt Lift (Bridge)',
  'Cable Kickback': 'Glute Kickback',
  'Hip Abduction': 'Thigh Abductor',
  'Hip Adduction': 'Thigh Adductor',
  'Kettlebell Swing': 'One-Arm Kettlebell Swings',
  'Standing Calf Raise': 'Standing Calf Raises',
  'Seated Calf Raise': 'Seated Calf Raise',
  'Leg Press Calf Raise': 'Calf Press On The Leg Press Machine',
  'Bodyweight Calf Raise': 'Standing Dumbbell Calf Raise',
  'Plank': 'Plank',
  'Side Plank': 'Side Bridge',
  'Crunch': 'Crunches',
  'Sit-Up': 'Sit-Up',
  'Hanging Leg Raise': 'Hanging Leg Raise',
  'Lying Leg Raise': 'Flat Bench Lying Leg Raise',
  'Russian Twist': 'Russian Twist',
  'Bicycle Crunch': 'Air Bike',
  'Cable Crunch': 'Cable Crunch',
  'Ab Wheel Rollout': 'Ab Roller',
  'Mountain Climber': 'Mountain Climbers',
  'Dead Bug': 'Dead Bug',
  'V-Up': 'Jackknife Sit-Up',
  'Pallof Press': 'Pallof Press',
  'Woodchopper': 'Standing Cable Wood Chop',
  'Power Clean': 'Power Clean',
  'Clean and Jerk': 'Clean and Jerk',
  'Snatch': 'Snatch',
  'Thruster': 'Kettlebell Thruster',
  'Turkish Get-Up': 'Kettlebell Turkish Get-Up (Squat style)',
  'Kettlebell Snatch': 'One-Arm Kettlebell Snatch',
  'Kettlebell Goblet Squat': 'Goblet Squat',
  'Battle Ropes': 'Battling Ropes',
  'Sled Push': 'Sled Push',
  'Box Jump': 'Box Jump (Multiple Response)',
  'Muscle-Up': 'Muscle Up',
  'Band Pull-Apart': 'Band Pull Apart',
  'Band Squat': 'Squat with Bands',
  'Running': 'Running, Treadmill',
  'Treadmill Run': 'Jogging, Treadmill',
  'Walking': 'Walking, Treadmill',
  'Incline Walk': 'Walking, Treadmill',
  'Cycling': 'Bicycling',
  'Stationary Bike': 'Bicycling, Stationary',
  'Rowing Machine': 'Rowing, Stationary',
  'Elliptical': 'Elliptical Trainer',
  'Stair Climber': 'Stairmaster',
  'Jump Rope': 'Rope Jumping',
  'Hiking': 'Trail Running/Walking',
  'Sprints': 'Running, Treadmill',
  'High Knees': 'Fast Skipping',
  'Hamstring Stretch': 'Hamstring Stretch',
  'Quad Stretch': 'Quad Stretch',
  'Hip Flexor Stretch': 'Kneeling Hip Flexor',
  "Child's Pose": "Child's Pose",
  'Cat-Cow': 'Cat Stretch',
  'Shoulder Stretch': 'Shoulder Stretch',
  'Chest Stretch': 'Chest Stretch on Stability Ball',
  'Triceps Stretch': 'Triceps Stretch',
  'Calf Stretch': 'Calf Stretch Hands Against Wall',
  'Neck Stretch': 'Side Neck Stretch',
  "World's Greatest Stretch": "World's Greatest Stretch",
  'Foam Rolling': 'Quadriceps-SMR',
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|with|on)\b/g, ' ').replace(/s\b/g, '').replace(/\s+/g, ' ').trim()

function ourExercises() {
  const src = fs.readFileSync(path.join(root, 'src/db/seed/exercises.ts'), 'utf8')
  const raw = src.slice(src.indexOf('const RAW = `') + 13, src.indexOf('`\n\nexport const SEED_EXERCISES'))
  return raw.trim().split('\n').map((line, i) => ({ id: i + 1, name: line.split('|')[0] }))
}

async function getJson(url) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  return r.json()
}

const db = await getJson(`${BASE}/dist/exercises.json`)
const byName = new Map(db.map((e) => [e.name, e]))
const byNorm = new Map(db.map((e) => [norm(e.name), e]))

const matched = []
const missing = []
for (const ex of ourExercises()) {
  const hit = byName.get(ALIAS[ex.name] ?? '') ?? byName.get(ex.name) ?? byNorm.get(norm(ALIAS[ex.name] ?? ex.name)) ?? byNorm.get(norm(ex.name))
  if (hit && hit.images?.length >= 2) matched.push({ ...ex, hit })
  else missing.push(ex.name + (ALIAS[ex.name] ? `  (alias "${ALIAS[ex.name]}" not found)` : ''))
}
console.log(`matched ${matched.length} of ${matched.length + missing.length}`)
if (missing.length) console.log('no media for:\n  ' + missing.join('\n  '))
if (reportOnly) { await new Promise((r) => setTimeout(r, 200)); process.exit(0) }

const sharp = (await import('sharp')).default
const outDir = path.join(root, 'public/exercises')
fs.mkdirSync(outDir, { recursive: true })
const index = {}
let bytes = 0
for (const m of matched) {
  try {
    for (let f = 0; f < 2; f++) {
      const out = path.join(outDir, `${m.id}-${f}.webp`)
      if (!fs.existsSync(out)) {
        const r = await fetch(`${BASE}/exercises/${m.hit.images[f]}`)
        if (!r.ok) throw new Error(`${r.status} ${m.hit.images[f]}`)
        await sharp(Buffer.from(await r.arrayBuffer())).resize({ width: 480, height: 360, fit: 'cover' }).webp({ quality: 62 }).toFile(out)
      }
      bytes += fs.statSync(out).size
    }
    // Keep the how-to short: at most 4 steps, each trimmed to one or two sentences.
    const steps = (m.hit.instructions ?? []).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 4)
      .map((s) => { if (s.length <= 190) return s; const cut = s.slice(0, 190); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! ')); return end > 60 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…' })
    index[m.id] = steps
  } catch (e) {
    console.log(`skipped ${m.name}: ${e.message}`)
  }
}

const body = Object.entries(index).map(([id, steps]) => `  ${id}: ${JSON.stringify(steps)},`).join('\n')
fs.writeFileSync(path.join(root, 'src/db/seed/exerciseMedia.ts'), `// GENERATED by scripts/make-exercise-media.mjs — do not edit by hand.
// Photos and how-to text come from the public-domain Free Exercise DB (Unlicense).
// Each exercise listed here has two photos: public/exercises/<id>-0.webp (start) and <id>-1.webp (end).

/** Built-in exercise id → short how-to steps. */
export const EXERCISE_HOWTO: Record<number, string[]> = {
${body}
}

export const hasMedia = (id: number): boolean => id in EXERCISE_HOWTO
export const mediaFrame = (id: number, frame: 0 | 1): string => \`./exercises/\${id}-\${frame}.webp\`
`)
console.log(`wrote ${Object.keys(index).length} exercises, ${(bytes / 1024 / 1024).toFixed(1)} MB of images`)

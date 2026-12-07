// The drawn animation for every built-in exercise: key poses for the jointed figure in
// src/logic/figure.ts, the equipment to draw, and a short cue for each position.
// Looked up by exercise NAME (ids follow from the seed list).
import { GA, leanTo, meet, type Limb, type Pose, type Pt, type View } from '../../logic/figure'
import { SEED_EXERCISES } from './exercises'

export type Prop =
  | { k: 'barbell'; r?: number; at?: 'hand' | 'hip' }
  | { k: 'db' }
  | { k: 'kb' }
  | { k: 'wheel' }
  | { k: 'ball'; r?: number; at?: Pt }
  | { k: 'cable'; from: Pt; to?: 'hand' | 'an2'; tower?: boolean }
  | { k: 'band'; from: Pt | 'foot' }
  | { k: 'band2' }
  | { k: 'bar'; at: Pt }
  | { k: 'pad'; p: [number, number, number, number]; legs?: boolean }
  | { k: 'line'; p: [number, number, number, number] }
  | { k: 'box'; x: number; w: number; h: number }
  | { k: 'wall'; x: number }
  | { k: 'circle'; c: Pt; r: number }
  | { k: 'footpad' }
  | { k: 'rope' }
  | { k: 'ropes' }
  | { k: 'water'; y: number }

export interface AnimSpec {
  view: View
  frames: Pose[]
  /** One short cue per frame, shown while moving into it. */
  cues: string[]
  props: Prop[]
  mode: 'pp' | 'cycle'
  /** Milliseconds per move, and how long to pause at each end (0–1). */
  dur: number
  hold: number
  /** Zoom (figures that need more room) and tilt (slopes). */
  z: number
  rot: number
}

type Opt = Partial<Pick<AnimSpec, 'view' | 'mode' | 'dur' | 'hold' | 'z' | 'rot'>>
const S = (frames: Pose[], cues: string[], props: Prop[] = [], o: Opt = {}): AnimSpec => ({
  view: 'side', mode: 'pp', dur: 1000, hold: 0.2, z: 1, rot: 0, ...o, frames, cues, props,
})
const to = (x: number, y: number, b: 1 | -1 = 1): Limb => ({ to: [x, y], b })
/** Standing, feet planted. */
const st = (o: Partial<Pose> = {}): Pose => ({ t: 2, a: [3, 8], l: [3, -3], ...o })
/** Front / top view standing. */
const fr = (o: Partial<Pose> = {}): Pose => ({ t: 0, a: [6, 6], l: [3, 3], hip: [100, 71], ...o })

const BB: Prop = { k: 'barbell' }
const BBF: Prop = { k: 'barbell', r: 15 }
const DB: Prop = { k: 'db' }
const KB: Prop = { k: 'kb' }
const BENCH: Prop = { k: 'pad', p: [48, 101, 112, 101], legs: true }
const SEAT = (x1: number, x2: number, y: number): Prop => ({ k: 'pad', p: [x1, y, x2, y], legs: true })

// ---------------------------------------------------------------- bodies resting on hands and feet

/** Face-down body from feet `f` to hands `h`, shoulders `r` above the hands (push-ups, planks). */
function prone(f: Pt, h: Pt, r: number, o: Partial<Pose> = {}): Pose {
  const s = meet(f, 92, h, r, true)
  const d = Math.hypot(s[0] - f[0], s[1] - f[1])
  const hip: Pt = [s[0] - ((s[0] - f[0]) / d) * 38, s[1] - ((s[1] - f[1]) / d) * 38]
  return { hip, t: leanTo(hip, s), a: { to: h }, l: { to: f }, ...o }
}
/** Hips-high body (pike, downward dog): hip given, shoulders `r` from the hands. */
function pike(hip: Pt, f: Pt, h: Pt, r: number, o: Partial<Pose> = {}): Pose {
  const s = meet(hip, 38, h, r, true)
  return { hip, t: leanTo(hip, s), a: { to: h }, l: { to: f }, ...o }
}
const PF: Pt = [44, 123], PH: Pt = [134, 126]
const pushUp = (f: Pt = PF, h: Pt = PH, props: Prop[] = []) =>
  S([prone(f, h, 37.5), prone(f, h, 14)], ['Push the floor away', 'Lower your chest, body straight'], props)

// ---------------------------------------------------------------- lying on a bench

const lie = (hand: Limb, o: Partial<Pose> = {}): Pose => ({ hip: [104, 93], t: -90, a: hand, l: to(128, 125), ...o })
const benchPress = (prop: Prop) => S([lie(to(70, 54.5)), lie(to(78, 80))], ['Press straight up', 'Lower to your chest'], [BENCH, prop])
const inclinePress = (prop: Prop) => S(
  [{ hip: [100, 100], t: -50, a: to(75, 37.5), l: to(124, 125) }, { hip: [100, 100], t: -50, a: to(84, 64), l: to(124, 125) }],
  ['Press up over your chest', 'Lower to your upper chest'],
  [{ k: 'pad', p: [60, 71, 103, 108] }, SEAT(98, 118, 108), prop],
)
const declinePress = (prop: Prop) => S(
  [{ hip: [100, 84], t: -108, a: to(67, 57.5), l: to(126, 100) }, { hip: [100, 84], t: -108, a: to(76, 84), l: to(126, 100) }],
  ['Press up', 'Lower to your lower chest'],
  [{ k: 'pad', p: [56, 108, 108, 92], legs: true }, prop],
)

// ---------------------------------------------------------------- squats, lunges

const squat = (arms: Limb, props: Prop[], top: Partial<Pose> = {}) =>
  S([st({ t: 4, a: arms, ...top }), st({ t: 38, a: arms, l: [78, -27] })], ['Stand up tall', 'Sit back and down'], props)
const RACK_BACK: Limb = [-30, 150], RACK_FRONT: Limb = [60, 220], GOBLET: Limb = [20, 150], OVER: Limb = [178, 180]
const lunge = (props: Prop[]) => S(
  [st({ foot: [78, GA] }), { t: 4, a: [3, 8], l: [-25, -95], l2: [90, 0], foot: [78, 119], ft: 20 }],
  ['Push back up', 'Step forward, drop the back knee'], props,
)
const reverseLunge = (props: Prop[]) => S(
  [st({ foot: [120, GA] }), { t: 4, a: [3, 8], l: [88, 2], l2: [-25, -95], foot: [120, GA] }],
  ['Drive up through the front foot', 'Step back, lower the knee'], props,
)

// ---------------------------------------------------------------- hinges and pulls

const hinge = (top: Partial<Pose>, bottom: Partial<Pose>, cues: string[], props: Prop[]) => S([st({ a: [0, 0], ...top }), st({ a: [0, 0], ...bottom })], cues, props)
const bentOver = (a: Limb, o: Partial<Pose> = {}): Pose => ({ t: 65, a, l: [30, -12], ...o })
const BAR_AT: Pt = [100, 8]
const hang = (o: Partial<Pose> = {}): Pose => ({ hip: [100, 85], t: 0, a: to(100, 8), l: [15, -70], ...o })
const pullUp = (props: Prop[] = []) => S([hang(), hang({ hip: [97, 62], t: 5 })], ['Lower all the way', 'Pull your chin over the bar'], [{ k: 'bar', at: BAR_AT }, ...props])
const pulldown = () => S(
  [{ hip: [92, 96], t: -4, a: to(90, 20), l: to(116, 125) }, { hip: [92, 96], t: -14, a: to(94, 52), l: to(116, 125) }],
  ['Let the bar rise slowly', 'Pull to your upper chest'],
  [SEAT(80, 104, 104), { k: 'cable', from: [89, 3] }, { k: 'barbell', r: 2.5 }],
)
const seatedRow = (props: Prop[]) => S(
  [{ hip: [70, 105], t: 15, a: to(112, 84), l: to(118, 112) }, { hip: [70, 105], t: -8, a: to(86, 88), l: to(118, 112) }],
  ['Reach forward', 'Pull to your belly, squeeze'],
  [SEAT(56, 84, 113), { k: 'line', p: [123, 100, 123, 122] }, ...props],
)

// ---------------------------------------------------------------- arms

const curl = (props: Prop[], o: Partial<Pose> = {}) => S([st({ a: [0, 6], ...o }), st({ a: [6, 150], ...o })], ['Lower slowly', 'Curl up, elbows still'], props)
const sit = (o: Partial<Pose>): Pose => ({ hip: [84, 98], t: 0, a: [10, 20], l: to(110, 125), ...o })

// ---------------------------------------------------------------- floor work

const supine = (o: Partial<Pose>): Pose => ({ hip: [92, 119], t: -90, a: to(44, 114, -1), l: to(128, 125), ...o })

// ---------------------------------------------------------------- moving on the spot

function stride(a: Pose, props: Prop[], cues: string[], o: Opt = {}): AnimSpec {
  const b: Pose = { ...a, a: a.a2 ?? a.a, a2: a.a, l: a.l2 ?? a.l, l2: a.l }
  return S([a, b], cues, props, { dur: 380, hold: 0, ...o })
}
const RUN: Pose = { hip: [100, 82], t: 10, a: [-40, 40], a2: [45, 125], l: [50, -35], l2: [-20, -75] }
const WALK: Pose = { hip: [100, 72.5], t: 3, a: [-18, -5], a2: [20, 35], l: [22, 8], l2: [-20, -28] }
const TREAD: Prop[] = [{ k: 'pad', p: [52, 131, 150, 131] }, { k: 'line', p: [150, 131, 158, 70] }]

const crank = (i: number): Pt => [98 + 9 * Math.cos((i * Math.PI) / 2), 108 + 9 * Math.sin((i * Math.PI) / 2)]
const ride = (t: number, hand: Pt, props: Prop[]) => S(
  [0, 1, 2, 3].map((i) => ({ hip: [86, 64] as Pt, t, a: { to: hand }, l: { to: crank(i) }, l2: { to: crank(i + 2) } })),
  ['Smooth circles', 'Smooth circles', 'Keep a steady pace', 'Keep a steady pace'], props, { mode: 'cycle', dur: 230 },
)

// ---------------------------------------------------------------- the list

const P_UP = pushUp()
const DOG = pike([100, 77], [72, 123], [140, 126], 37.5)
const COBRA: Pose = { hip: [90, 119], t: 38, a: to(116, 126), l: [-90, -90] }
const DL_BOTTOM: Partial<Pose> = { t: 70, l: [60, -20] }

const BY_NAME: Record<string, AnimSpec> = {
  // ---- chest
  'Bench Press': benchPress({ k: 'barbell', r: 9 }),
  'Incline Bench Press': inclinePress({ k: 'barbell', r: 9 }),
  'Decline Bench Press': declinePress({ k: 'barbell', r: 9 }),
  'Dumbbell Bench Press': benchPress(DB),
  'Incline Dumbbell Press': inclinePress(DB),
  'Dumbbell Fly': S([fr({ a: [8, 4] }), fr({ a: [88, 80] })], ['Squeeze together over your chest', 'Open wide, slight bend in the elbows'], [DB], { view: 'top' }),
  'Incline Dumbbell Fly': S([fr({ a: [8, 4] }), fr({ a: [84, 76] })], ['Bring them together', 'Open wide and feel the stretch'], [DB], { view: 'top' }),
  'Cable Crossover': S([fr({ a: [125, 115] }), fr({ a: to(104, 70) })], ['Open back up slowly', 'Sweep down and together'], [{ k: 'cable', from: [176, 8], tower: true }], { view: 'front' }),
  'Chest Press Machine': S(
    [{ hip: [80, 95], t: -8, a: to(112, 60), l: to(108, 125) }, { hip: [80, 95], t: -8, a: to(92, 62), l: to(108, 125) }],
    ['Press forward', 'Bring the handles back slowly'], [SEAT(68, 94, 103), { k: 'pad', p: [68, 56, 73, 98] }],
  ),
  'Pec Deck': S([fr({ a: [12, 0] }), fr({ a: [88, 20] })], ['Squeeze the pads together', 'Open slowly'], [], { view: 'top' }),
  'Push-Up': P_UP,
  'Incline Push-Up': pushUp(PF, [134, 102], [{ k: 'box', x: 122, w: 30, h: 24 }]),
  'Decline Push-Up': pushUp([44, 99], PH, [{ k: 'box', x: 26, w: 30, h: 24 }]),
  'Chest Dip': S(
    [{ hip: [92.5, 78], t: 10, a: to(100, 78), l: [5, -70] }, { hip: [88, 96.4], t: 25, a: to(100, 78), l: [10, -85] }],
    ['Press up to straight arms', 'Lean forward and lower'], [{ k: 'bar', at: [100, 80] }],
  ),
  // ---- back
  Deadlift: hinge({ l: [2, -2], t: 0 }, DL_BOTTOM, ['Stand tall, hips through', 'Hips back, bar close to your legs'], [BBF]),
  'Pull-Up': pullUp(),
  'Chin-Up': pullUp(),
  'Assisted Pull-Up': pullUp([{ k: 'pad', p: [70, 124, 96, 124] }]),
  'Lat Pulldown': pulldown(),
  'Close-Grip Pulldown': pulldown(),
  'Barbell Row': S([bentOver([0, 0]), bentOver([-70, 20])], ['Lower with control', 'Pull to your belly, back flat'], [{ k: 'barbell', r: 11 }]),
  'Dumbbell Row': S([bentOver([0, 0], { t: 75, a2: to(134, 100) }), bentOver([-70, 20], { t: 75, a2: to(134, 100) })], ['Lower with control', 'Pull your elbow to your hip'], [SEAT(114, 160, 104), DB]),
  'T-Bar Row': S([bentOver([0, 0], { t: 52 }), bentOver([-70, 20], { t: 52 })], ['Lower with control', 'Pull to your chest'], [{ k: 'barbell', r: 11 }]),
  'Seated Cable Row': seatedRow([{ k: 'cable', from: [156, 86] }]),
  'Machine Row': seatedRow([{ k: 'pad', p: [92, 70, 92, 98] }, { k: 'cable', from: [156, 86] }]),
  'Inverted Row': S(
    [{ hip: [70.7, 115.4], t: 78.7, a: to(110, 70, -1), l: to(15, 125) }, { hip: [73.6, 100.4], t: 64.5, a: to(110, 70, -1), l: to(15, 125) }],
    ['Lower, body straight', 'Pull your chest to the bar'], [{ k: 'bar', at: [110, 70] }],
  ),
  'Face Pull': S([st({ t: 0, a: to(149, 36, -1) }), st({ t: -4, a: to(115, 28, -1) })], ['Reach forward', 'Pull to your face, elbows high'], [{ k: 'cable', from: [166, 36], tower: true }]),
  'Straight-Arm Pulldown': S([st({ t: 18, a: [125, 125] }), st({ t: 18, a: [12, 12] })], ['Let the bar rise', 'Sweep down to your thighs, arms straight'], [{ k: 'cable', from: [152, 6], tower: true }]),
  'Rack Pull': hinge({ l: [2, -2], t: 0 }, { t: 35, l: [25, -10] }, ['Stand tall', 'Lower to the pins'], [{ k: 'barbell', r: 11 }, { k: 'line', p: [118, 128, 118, 96] }]),
  'Back Extension': S(
    [{ hip: [95, 80], t: 45, a: [-25, 150], l: [-45, -45] }, { hip: [95, 80], t: 112, a: [-92, 80], l: [-45, -45] }],
    ['Rise until your body is straight', 'Fold forward at the hips'], [{ k: 'pad', p: [84, 92, 100, 76] }, { k: 'line', p: [92, 86, 110, 128] }],
  ),
  'Good Morning': S([st({ a: RACK_BACK }), st({ a: RACK_BACK, t: 65, l: [18, -8] })], ['Stand tall', 'Hips back, back flat'], [{ k: 'barbell', r: 9 }]),
  'Barbell Shrug': S([fr({ a: [5, 5] }), fr({ a: [5, 5], sy: -6 })], ['Lower your shoulders', 'Shrug straight up'], [BB], { view: 'front' }),
  'Dumbbell Shrug': S([fr({ a: [5, 5] }), fr({ a: [5, 5], sy: -6 })], ['Lower your shoulders', 'Shrug straight up'], [DB], { view: 'front' }),
  // ---- shoulders
  'Overhead Press': S([st({ a: RACK_FRONT }), st({ a: OVER })], ['Lower to your shoulders', 'Press overhead, lock out'], [{ k: 'barbell', r: 9 }]),
  'Dumbbell Shoulder Press': S([fr({ a: [100, 180] }), fr({ a: [168, 182] })], ['Lower to ear height', 'Press overhead'], [DB], { view: 'front' }),
  'Arnold Press': S([fr({ a: [40, 170] }), fr({ a: [168, 182] })], ['Lower and turn palms in', 'Press and turn palms out'], [DB], { view: 'front' }),
  'Machine Shoulder Press': S([fr({ a: [100, 180] }), fr({ a: [165, 180] })], ['Lower slowly', 'Press overhead'], [], { view: 'front' }),
  'Lateral Raise': S([fr({ a: [8, 10] }), fr({ a: [86, 88] })], ['Lower slowly', 'Raise out to shoulder height'], [DB], { view: 'front' }),
  'Cable Lateral Raise': S([fr({ a: [8, 10], a2: [6, 6] }), fr({ a: [86, 88], a2: [6, 6] })], ['Lower slowly', 'Raise out to shoulder height'], [{ k: 'cable', from: [40, 124] }], { view: 'front' }),
  'Front Raise': S([st({ a: [5, 5] }), st({ a: [92, 92] })], ['Lower slowly', 'Raise to shoulder height'], [DB]),
  'Rear Delt Fly': S([fr({ a: [8, 4] }), fr({ a: [88, 80] })], ['Bring them together below your chest', 'Open out wide, squeeze your shoulder blades'], [DB], { view: 'top' }),
  'Reverse Pec Deck': S([fr({ a: [8, 4] }), fr({ a: [92, 88] })], ['Return slowly', 'Open your arms back'], [], { view: 'top' }),
  'Upright Row': S([fr({ a: [-3, -8] }), fr({ a: [105, -80] })], ['Lower slowly', 'Pull up, elbows high'], [BB], { view: 'front' }),
  'Push Press': S([st({ a: RACK_FRONT, l: [28, -12], t: 4 }), st({ a: OVER })], ['Dip your knees', 'Drive up and press'], [{ k: 'barbell', r: 9 }]),
  'Pike Push-Up': S([DOG, pike([106, 80], [72, 123], [140, 126], 20)], ['Push back up', 'Lower your head between your hands']),
  'Handstand Push-Up': S(
    [{ hip: [100, 49.5], t: 180, a: to(100, 126), l: [180, 180] }, { hip: [100, 72], t: 180, a: to(100, 126), l: [180, 180] }],
    ['Press up to straight arms', 'Lower your head to the floor'], [{ k: 'wall', x: 113 }], { z: 0.72 },
  ),
  // ---- biceps
  'Barbell Curl': curl([{ k: 'barbell', r: 8 }]),
  'EZ-Bar Curl': curl([{ k: 'barbell', r: 7 }]),
  'Dumbbell Curl': curl([DB]),
  'Hammer Curl': curl([DB]),
  'Incline Dumbbell Curl': S(
    [{ hip: [88, 98], t: -30, a: [0, 2], l: to(116, 125) }, { hip: [88, 98], t: -30, a: [0, 150], l: to(116, 125) }],
    ['Lower all the way', 'Curl up'], [{ k: 'pad', p: [60, 64, 84, 104] }, SEAT(84, 108, 106), DB],
  ),
  'Preacher Curl': S([sit({ hip: [78, 96], t: 20, a: [50, 55], l: to(104, 125) }), sit({ hip: [78, 96], t: 20, a: [50, 200], l: to(104, 125) })], ['Lower slowly', 'Curl up, arm on the pad'], [SEAT(66, 90, 104), { k: 'pad', p: [98, 68, 114, 86] }, { k: 'barbell', r: 7 }]),
  'Concentration Curl': S([sit({ hip: [84, 100], t: 42, a: [8, 40], a2: [40, 60], l: to(112, 125) }), sit({ hip: [84, 100], t: 42, a: [8, 165], a2: [40, 60], l: to(112, 125) })], ['Lower slowly', 'Curl to your shoulder'], [SEAT(72, 96, 108), DB]),
  'Cable Curl': curl([{ k: 'cable', from: [142, 124] }]),
  'Machine Curl': S([sit({ hip: [78, 96], t: 20, a: [50, 55], l: to(104, 125) }), sit({ hip: [78, 96], t: 20, a: [50, 200], l: to(104, 125) })], ['Lower slowly', 'Curl up'], [SEAT(66, 90, 104), { k: 'pad', p: [98, 68, 114, 86] }]),
  'Spider Curl': S([{ hip: [78, 92], t: 52, a: [0, 0], l: to(54, 125) }, { hip: [78, 92], t: 52, a: [0, 150], l: to(54, 125) }], ['Lower all the way', 'Curl up, chest on the pad'], [{ k: 'pad', p: [84, 99, 112, 76], legs: true }, DB]),
  // ---- triceps
  'Triceps Pushdown': S([st({ t: 10, a: [-5, 150] }), st({ t: 10, a: [-5, 8] })], ['Let it rise to chest height', 'Push down, elbows at your sides'], [{ k: 'cable', from: [126, 4], tower: true }]),
  'Rope Pushdown': S([st({ t: 10, a: [-5, 150] }), st({ t: 10, a: [-5, 4] })], ['Let it rise to chest height', 'Push down and spread the rope'], [{ k: 'cable', from: [126, 4], tower: true }]),
  'Skull Crusher': S([lie(to(68, 54.5)), lie(to(52, 78))], ['Straighten your arms', 'Bend the elbows, bar to your forehead'], [BENCH, { k: 'barbell', r: 7 }]),
  'Overhead Triceps Extension': S([st({ a: [172, -178] }), st({ a: [172, -25] })], ['Straighten overhead', 'Lower behind your head'], [DB]),
  'Cable Overhead Extension': S([st({ t: 22, a: [172, -178] }), st({ t: 22, a: [172, -25] })], ['Straighten your arms', 'Lower behind your head'], [{ k: 'cable', from: [56, 96], tower: true }]),
  'Triceps Dip': S(
    [{ hip: [92.5, 78], t: 10, a: to(100, 78), l: [5, -70] }, { hip: [94.1, 99.2], t: 12, a: to(100, 78), l: [20, -88] }],
    ['Press up to straight arms', 'Lower, body upright'], [{ k: 'bar', at: [100, 80] }],
  ),
  'Bench Dip': S(
    [{ hip: [92, 95], t: -12, a: to(84, 96), l: to(140, 125) }, { hip: [96, 112.6], t: -15, a: to(84, 96), l: to(140, 125) }],
    ['Press up', 'Lower your hips, elbows back'], [SEAT(58, 88, 101)],
  ),
  'Diamond Push-Up': S(P_UP.frames, ['Push up', 'Lower, hands together under your chest']),
  'Triceps Kickback': S([bentOver([-85, 0], { t: 70, a2: [20, 30] }), bentOver([-85, -85], { t: 70, a2: [20, 30] })], ['Bend the elbow', 'Straighten your arm back'], [DB]),
  'Close-Grip Bench Press': benchPress({ k: 'barbell', r: 9 }),
  // ---- forearms
  'Wrist Curl': S([sit({ t: 35, a: to(118, 97) }), sit({ t: 35, a: to(118, 90) })], ['Let the weight roll down', 'Curl your wrists up'], [SEAT(72, 96, 106), DB]),
  'Reverse Wrist Curl': S([sit({ t: 35, a: to(118, 97) }), sit({ t: 35, a: to(118, 90) })], ['Lower slowly', 'Lift the back of your hands'], [SEAT(72, 96, 106), DB]),
  'Reverse Curl': curl([{ k: 'barbell', r: 8 }]),
  "Farmer's Carry": stride({ ...WALK, a: [2, 4], a2: [-2, 0] }, [DB], ['Walk tall, shoulders back', 'Grip hard, small steps'], { dur: 520 }),
  'Dead Hang': S([hang({ l: [12, -68] }), hang({ l: [20, -60] })], ['Hang with straight arms', 'Shoulders down, hold on'], [{ k: 'bar', at: BAR_AT }], { dur: 1400 }),
  // ---- quads
  Squat: squat(RACK_BACK, [{ k: 'barbell', r: 10 }]),
  'Front Squat': squat(RACK_FRONT, [{ k: 'barbell', r: 10 }]),
  'Goblet Squat': squat(GOBLET, [DB]),
  'Leg Press': S(
    [{ hip: [70, 108], t: -50, a: [30, 40], l: to(115, 79) }, { hip: [70, 108], t: -50, a: [30, 40], l: to(97, 90.6) }],
    ['Press until your legs are nearly straight', 'Lower until your knees are at 90°'], [{ k: 'pad', p: [38, 90, 68, 114] }, SEAT(62, 82, 116), { k: 'footpad' }],
  ),
  'Hack Squat': squat([-20, 150], [{ k: 'line', p: [78, 128, 112, 20] }]),
  'Leg Extension': S([sit({ hip: [84, 92], t: -6, a: [-10, 20], l: [90, 0] }), sit({ hip: [84, 92], t: -6, a: [-10, 20], l: [90, 80] })], ['Lower slowly', 'Straighten your legs, squeeze'], [SEAT(70, 112, 100), { k: 'pad', p: [76, 58, 78, 96] }]),
  'Bulgarian Split Squat': S(
    [{ t: 6, a: [3, 8], l: [35, -12], l2: to(60, 98), foot: [118, GA] }, { t: 10, a: [3, 8], l: [85, 0], l2: to(60, 98), foot: [118, GA] }],
    ['Drive up through the front heel', 'Lower straight down'], [SEAT(44, 76, 104), DB],
  ),
  Lunge: lunge([DB]),
  'Walking Lunge': lunge([DB]),
  'Reverse Lunge': reverseLunge([DB]),
  'Step-Up': S(
    [{ t: 8, a: [3, 8], l: [80, -8], l2: [0, 0], foot: [118, 101] }, { t: 2, a: [3, 8], l: [3, -3], l2: [15, -40], foot: [118, 101] }],
    ['Lower back down slowly', 'Step up and stand tall'], [{ k: 'box', x: 104, w: 38, h: 24 }, DB],
  ),
  'Bodyweight Squat': S([st({ t: 4, a: [10, 20] }), st({ t: 38, a: [80, 85], l: [78, -27] })], ['Stand up tall', 'Sit back and down, arms forward']),
  'Jump Squat': S([st({ t: 38, a: [-30, -10], l: [78, -27] }), st({ t: 0, a: [-20, -10], l: [5, -5], foot: [100, 106], ft: 40 })], ['Land softly and sink', 'Explode up'], [], { dur: 520, hold: 0.05 }),
  'Pistol Squat': S([st({ t: 4, a: [80, 85], l2: [40, 30] }), st({ t: 40, a: [85, 88], l: [82, -30], l2: [88, 86] })], ['Stand up on one leg', 'Lower slowly, other leg out front']),
  'Wall Sit': S([{ hip: [84, 98], t: 0, a: [20, 60], l: [90, 0] }, { hip: [84, 99], t: 0, a: [20, 60], l: [90, 0] }], ['Thighs level, back on the wall', 'Hold and breathe'], [{ k: 'wall', x: 77 }], { dur: 1500 }),
  'Sissy Squat': S([st({ a: [10, 10] }), st({ t: -35, a: [10, 10], l: [45, -80], foot: [100, 120], ft: 30 })], ['Rise back up', 'Knees forward, lean back']),
  // ---- hamstrings, glutes
  'Romanian Deadlift': hinge({ l: [2, -2], t: 0 }, { t: 65, l: [18, -8] }, ['Stand tall, squeeze', 'Hips back, soft knees'], [{ k: 'barbell', r: 11 }]),
  'Stiff-Leg Deadlift': hinge({ l: [2, -2], t: 0 }, { t: 76, l: [10, -5] }, ['Stand tall', 'Fold forward, legs nearly straight'], [{ k: 'barbell', r: 11 }]),
  'Dumbbell Romanian Deadlift': hinge({ l: [2, -2], t: 0 }, { t: 65, l: [18, -8] }, ['Stand tall, squeeze', 'Hips back, soft knees'], [DB]),
  'Sumo Deadlift': hinge({ l: [2, -2], t: 0 }, { t: 50, l: [70, -25] }, ['Stand tall', 'Wide stance, chest up, lower the bar'], [BBF]),
  'Lying Leg Curl': S(
    [{ hip: [98, 95], t: 88, a: [20, 60], l: [-90, -90] }, { hip: [98, 95], t: 88, a: [20, 60], l: [-90, -215] }],
    ['Lower slowly', 'Curl your heels to your hips'], [{ k: 'pad', p: [60, 102, 150, 102], legs: true }],
  ),
  'Seated Leg Curl': S([sit({ hip: [84, 92], t: -6, a: [-10, 20], l: [90, 80] }), sit({ hip: [84, 92], t: -6, a: [-10, 20], l: [90, -25] })], ['Let your legs rise slowly', 'Curl your heels under'], [SEAT(70, 112, 100), { k: 'pad', p: [76, 58, 78, 96] }]),
  'Nordic Curl': S(
    [{ hip: [90, 96], t: 0, a: [20, 150], l: to(63, 123) }, { hip: [112, 107.5], t: 55, a: [60, 120], l: to(63, 123) }],
    ['Pull yourself back up', 'Lower forward slowly, body straight'], [{ k: 'pad', p: [54, 116, 70, 116] }],
  ),
  'Hip Thrust': S(
    [{ foot: [122, GA], l: [120, 10], t: -65, a: [65, 65] }, { foot: [122, GA], l: [90, 0], t: -90, a: [90, 90] }],
    ['Lower your hips', 'Drive your hips up, squeeze'], [SEAT(36, 66, 105), { k: 'barbell', r: 10, at: 'hip' }],
  ),
  'Glute Bridge': S(
    [{ foot: [125, GA], l: [135, 10], t: -93, a: [90, 90] }, { foot: [125, GA], l: [110, 0], t: -111, a: [90, 90] }],
    ['Lower your hips', 'Lift your hips, squeeze'],
  ),
  'Cable Kickback': S([st({ t: 30, a: [70, 80], l2: [0, -5] }), st({ t: 30, a: [70, 80], l2: [-50, -55] })], ['Bring the leg back under', 'Kick straight back, squeeze'], [{ k: 'cable', from: [150, 124], to: 'an2' }, { k: 'line', p: [150, 128, 150, 40] }]),
  'Hip Abduction': S([fr({ hip: [100, 84], a: [20, -10], l: [12, 0] }), fr({ hip: [100, 84], a: [20, -10], l: [50, 0] })], ['Bring your knees back slowly', 'Push your knees apart'], [SEAT(86, 114, 92)], { view: 'front' }),
  'Hip Adduction': S([fr({ hip: [100, 84], a: [20, -10], l: [50, 0] }), fr({ hip: [100, 84], a: [20, -10], l: [12, 0] })], ['Open slowly', 'Squeeze your knees together'], [SEAT(86, 114, 92)], { view: 'front' }),
  'Kettlebell Swing': S([st({ t: 55, l: [35, -12], a: [-25, -25] }), st({ t: -3, a: [95, 95] })], ['Hinge, swing it back between your legs', 'Snap your hips, swing to chest height'], [KB], { dur: 700, hold: 0.05 }),
  // ---- calves
  'Standing Calf Raise': S([st(), st({ foot: [100, 118], ft: 38 })], ['Lower your heels', 'Rise onto your toes']),
  'Seated Calf Raise': S([sit({ a: [40, 80], l: to(107, 125), ft: 90 }), sit({ a: [40, 80], l: to(107, 118), ft: 38 })], ['Lower your heels', 'Push up onto your toes'], [SEAT(72, 96, 106)]),
  'Leg Press Calf Raise': S(
    [{ hip: [70, 108], t: -50, a: [30, 40], l: to(115, 79) }, { hip: [70, 108], t: -50, a: [30, 40], l: to(119, 76.5) }],
    ['Let your toes come back', 'Push with your toes'], [{ k: 'pad', p: [38, 90, 68, 114] }, SEAT(62, 82, 116), { k: 'footpad' }],
  ),
  'Bodyweight Calf Raise': S([st(), st({ foot: [100, 118], ft: 38 })], ['Lower your heels', 'Rise onto your toes']),
  // ---- core
  Plank: S([{ hip: [83.8, 112.9], t: 78, a: [0, 90], l: to(30, 123) }, { hip: [83.8, 111.4], t: 78, a: [0, 90], l: to(30, 123) }], ['Straight line, head to heels', 'Brace and breathe'], [], { dur: 1500 }),
  'Side Plank': S([{ hip: [83.8, 112.9], t: 78, a: [0, 90], a2: [180, 180], l: to(30, 123) }, { hip: [83.8, 110.4], t: 78, a: [0, 90], a2: [180, 180], l: to(30, 123) }], ['Hips high, body in one line', 'Hold and breathe'], [], { dur: 1500 }),
  Crunch: S([supine({}), supine({ t: -65, a: to(48, 93, -1), c: 4 })], ['Lower slowly', 'Curl your shoulders off the floor']),
  'Sit-Up': S([supine({}), supine({ t: -15, a: to(82, 68, -1) })], ['Lower slowly', 'Sit all the way up']),
  'Hanging Leg Raise': S([hang({ l: [14, -55] }), hang({ l: [92, 92] })], ['Lower with control', 'Raise your legs to hip height'], [{ k: 'bar', at: BAR_AT }]),
  'Lying Leg Raise': S([{ hip: [92, 119], t: -90, a: [90, 90], l: [95, 95] }, { hip: [92, 119], t: -90, a: [90, 90], l: [178, 178] }], ['Lower slowly, back flat', 'Raise your legs straight up']),
  'Russian Twist': S([{ hip: [95, 118], t: -35, a: to(112, 100), l: [120, 70] }, { hip: [95, 118], t: -35, a: to(98, 104), l: [120, 70] }], ['Turn to one side', 'Turn to the other side'], [{ k: 'ball', r: 4 }], { dur: 600, hold: 0.1 }),
  'Bicycle Crunch': S(
    [{ hip: [95, 118], t: -62, a: to(53, 90, -1), l: [140, 50], l2: [100, 100] }, { hip: [95, 118], t: -62, a: to(53, 90, -1), l: [100, 100], l2: [140, 50] }],
    ['Elbow to the opposite knee', 'Switch sides'], [], { dur: 600, hold: 0.1 },
  ),
  'Cable Crunch': S(
    [{ hip: [92, 97], t: 25, a: to(116, 58), l: to(68, 123) }, { hip: [88, 99], t: 95, a: to(133, 108), l: to(68, 123), c: -5 }],
    ['Rise back up slowly', 'Curl your elbows to your knees'], [{ k: 'cable', from: [128, 4], tower: true }],
  ),
  'Ab Wheel Rollout': S(
    [{ hip: [74, 97], t: 60, a: to(108, 119), l: to(44, 121) }, { hip: [90, 105], t: 85, a: to(160, 120), l: to(44, 121) }],
    ['Pull back in with your abs', 'Roll out, hips low, back flat'], [{ k: 'wheel' }],
  ),
  'Mountain Climber': S(
    [prone(PF, PH, 37.5, { l: to(104, 120), l2: to(44, 123) }), prone(PF, PH, 37.5, { l: to(44, 123), l2: to(104, 120) })],
    ['Drive a knee to your chest', 'Switch legs fast'], [], { dur: 300, hold: 0 },
  ),
  'Dead Bug': S(
    [{ hip: [100, 118], t: -90, a: [180, 180], a2: [270, 270], l: [100, 100], l2: [170, 90] }, { hip: [100, 118], t: -90, a: [270, 270], a2: [180, 180], l: [170, 90], l2: [100, 100] }],
    ['Lower one arm and the opposite leg', 'Switch sides, back flat'], [], { dur: 1100 },
  ),
  'Bird Dog': S(
    [{ hip: [82, 96], t: 78, a: [0, 0], a2: [0, 0], l: [0, -90], l2: [0, -90] }, { hip: [82, 96], t: 78, a: [0, 0], a2: [95, 95], l: [-88, -88], l2: [0, -90] }],
    ['Come back to all fours', 'Reach one arm and the opposite leg'], [], { dur: 1200 },
  ),
  'V-Up': S([{ hip: [100, 118], t: -90, a: [270, 270], l: [90, 90] }, { hip: [100, 118], t: -40, a: [120, 120], l: [140, 140] }], ['Lower flat', 'Fold up, reach for your toes']),
  'Hollow Hold': S([{ hip: [100, 118], t: -75, a: [255, 255], l: [105, 105] }, { hip: [100, 118], t: -72, a: [252, 252], l: [108, 108] }], ['Lower back pressed to the floor', 'Hold the banana shape'], [], { dur: 1500 }),
  'Pallof Press': S([fr({ a: to(103, 72) }), fr({ a: to(102, 100) })], ['Bring your hands back to your chest', 'Press straight out, do not twist'], [{ k: 'cable', from: [18, 86] }], { view: 'top' }),
  Woodchopper: S([st({ t: -5, a: [230, 225] }), st({ t: 25, a: [45, 45], l: [25, -10] })], ['Return high', 'Chop down across your body'], [{ k: 'cable', from: [52, 2], tower: true }]),
  // ---- full body
  'Power Clean': S([st({ a: [0, 0], ...DL_BOTTOM }), st({ a: RACK_FRONT })], ['Lower the bar', 'Pull fast and catch on your shoulders'], [BBF], { dur: 700 }),
  'Clean and Jerk': S([st({ a: [0, 0], ...DL_BOTTOM }), st({ a: RACK_FRONT }), st({ a: OVER, l: [25, -8], l2: [-22, -30] })], ['Start from the floor', 'Clean to your shoulders', 'Drive it overhead'], [BBF], { dur: 800 }),
  Snatch: S([st({ a: [0, 0], ...DL_BOTTOM }), st({ a: OVER, t: 20, l: [78, -27] }), st({ a: OVER })], ['Start from the floor', 'Pull and drop under the bar', 'Stand up, arms locked'], [BBF], { dur: 800 }),
  Thruster: S([st({ a: RACK_FRONT, t: 30, l: [78, -27] }), st({ a: OVER })], ['Squat with the bar on your shoulders', 'Stand and press overhead'], [{ k: 'barbell', r: 10 }]),
  Burpee: S(
    [st(), { t: 70, a: to(130, 126), l: [95, -35] }, prone(PF, PH, 37.5), { t: 70, a: to(130, 126), l: [95, -35] }, st({ a: [175, 178], foot: [100, 110], ft: 45 })],
    ['Stand', 'Drop your hands to the floor', 'Jump back to a plank', 'Jump your feet in', 'Jump up'], [], { mode: 'cycle', dur: 430 },
  ),
  'Turkish Get-Up': S(
    [{ hip: [100, 118], t: -90, a: [180, 180], a2: [90, 90], l: to(128, 125), l2: [92, 92] }, { hip: [100, 118], t: -25, a: [180, 180], a2: to(70, 123), l: to(128, 125), l2: [92, 92] }, st({ a: [180, 180], a2: [3, 8] })],
    ['Lie down, arm straight up', 'Sit up onto your hand', 'Stand, weight overhead'], [KB], { dur: 1200 },
  ),
  'Kettlebell Snatch': S([st({ t: 55, l: [35, -12], a: [-25, -25], a2: [10, 20] }), st({ a: [178, 180], a2: [3, 8] })], ['Swing it back between your legs', 'Punch it overhead'], [KB], { dur: 750 }),
  'Kettlebell Goblet Squat': squat(GOBLET, [KB]),
  'Battle Ropes': S([{ t: 20, l: [35, -14], a: [70, 95], a2: [40, 60] }, { t: 20, l: [35, -14], a: [40, 60], a2: [70, 95] }], ['Whip one arm down', 'Then the other, fast'], [{ k: 'ropes' }], { dur: 260, hold: 0 }),
  'Sled Push': S(
    [{ hip: [84, 86], t: 58, a: to(150, 74), l: to(96, 125), l2: to(52, 123) }, { hip: [84, 86], t: 58, a: to(150, 74), l: to(52, 123), l2: to(96, 125) }],
    ['Lean in and drive', 'Short, strong steps'], [{ k: 'box', x: 150, w: 30, h: 14 }, { k: 'line', p: [152, 114, 152, 70] }], { dur: 420, hold: 0 },
  ),
  'Box Jump': S(
    [{ t: 40, a: [-40, -20], l: [75, -27], foot: [62, GA] }, { hip: [100, 62], t: 15, a: [120, 130], l: [70, -60] }, { t: 35, a: [60, 70], l: [75, -27], foot: [136, 99] }, st({ foot: [136, 99] })],
    ['Load up', 'Jump', 'Land softly on the box', 'Stand tall'], [{ k: 'box', x: 118, w: 46, h: 26 }], { dur: 520, hold: 0.05 },
  ),
  'Muscle-Up': S(
    [{ hip: [100, 72], t: 0, a: to(100, -5), l: [5, -15] }, { hip: [96, 40], t: 8, a: to(100, -5), l: [15, -10] }, { hip: [100, -4], t: 5, a: [0, 0], l: [8, -5] }],
    ['Hang', 'Pull high, chest to the bar', 'Press up over the bar'], [{ k: 'bar', at: [100, -3] }], { z: 0.62, dur: 800 },
  ),
  // ---- bands
  'Band Pull-Apart': S([fr({ a: [10, 6] }), fr({ a: [88, 84] })], ['Bring your hands together', 'Pull the band apart to your chest'], [{ k: 'band2' }], { view: 'top' }),
  'Band Row': seatedRow([{ k: 'band', from: [122, 110] }]),
  'Band Curl': curl([{ k: 'band', from: 'foot' }]),
  'Band Squat': squat([40, 190], [{ k: 'band', from: 'foot' }]),
  // ---- cardio
  Running: stride(RUN, [], ['Light steps, land under your hips', 'Relax your shoulders']),
  'Treadmill Run': stride(RUN, TREAD, ['Light steps', 'Stay near the front of the belt']),
  Walking: stride(WALK, [], ['Walk tall', 'Swing your arms'], { dur: 560 }),
  'Incline Walk': stride({ ...WALK, t: 9 }, TREAD, ['Lean in slightly', 'Push through your heels'], { dur: 560, rot: -7 }),
  Cycling: ride(48, [130, 66], [
    { k: 'circle', c: [58, 106], r: 21 }, { k: 'circle', c: [142, 106], r: 21 },
    { k: 'line', p: [84, 70, 98, 108] }, { k: 'line', p: [98, 108, 58, 106] }, { k: 'line', p: [98, 108, 130, 72] }, { k: 'line', p: [84, 76, 130, 72] }, { k: 'line', p: [130, 66, 142, 106] },
  ]),
  'Stationary Bike': ride(25, [124, 54], [
    { k: 'circle', c: [122, 104], r: 16 }, { k: 'line', p: [84, 70, 98, 108] }, { k: 'line', p: [98, 108, 122, 104] }, { k: 'line', p: [122, 104, 124, 56] }, { k: 'pad', p: [70, 127, 140, 127] },
  ]),
  'Rowing Machine': S(
    [{ hip: [90, 105], t: 20, a: to(134, 84), l: to(118, 110) }, { hip: [66, 105], t: -15, a: to(74, 88), l: to(118, 110) }],
    ['Slide forward, arms long', 'Legs, then lean, then pull'], [{ k: 'pad', p: [40, 114, 150, 114] }, { k: 'circle', c: [152, 96], r: 12 }, { k: 'cable', from: [152, 86] }], { dur: 900 },
  ),
  Elliptical: S(
    [{ hip: [98, 66], t: 6, a: to(126, 48), a2: to(112, 54), l: to(112, 118), l2: to(86, 122) }, { hip: [98, 66], t: 6, a: to(112, 54), a2: to(126, 48), l: to(86, 122), l2: to(112, 118) }],
    ['Glide, push and pull the handles', 'Stand tall'], [{ k: 'circle', c: [66, 112], r: 12 }, { k: 'pad', p: [60, 127, 140, 127] }], { dur: 520, hold: 0 },
  ),
  'Stair Climber': S(
    [{ hip: [96, 62], t: 8, a: to(124, 48), l: to(110, 104), l2: to(92, 122) }, { hip: [96, 62], t: 8, a: to(124, 48), l: to(92, 122), l2: to(110, 104) }],
    ['Step up, whole foot down', 'Stand tall, light hands'], [{ k: 'box', x: 100, w: 28, h: 20 }, { k: 'line', p: [128, 128, 126, 46] }], { dur: 560, hold: 0 },
  ),
  'Jump Rope': S([st({ a: [25, 60] }), st({ a: [25, 60], foot: [100, 115], ft: 55 })], ['Land softly', 'Small jumps, turn with your wrists'], [{ k: 'rope' }], { dur: 240, hold: 0 }),
  Swimming: S(
    [90, 0, -90, -180].map((th, i) => ({ hip: [86, 84] as Pt, t: 88, a: [th, th] as Limb, a2: [th - 180, th - 180] as Limb, l: (i % 2 ? [-96, -92] : [-80, -84]) as Limb, l2: (i % 2 ? [-80, -84] : [-96, -92]) as Limb })),
    ['Reach long', 'Pull under your body', 'Push back past your hip', 'Recover over the water'], [{ k: 'water', y: 79 }], { mode: 'cycle', dur: 420 },
  ),
  Hiking: stride({ ...WALK, t: 10 }, [], ['Short steps uphill', 'Lean in slightly'], { dur: 600, rot: -9 }),
  HIIT: S([st({ t: 38, a: [-30, -10], l: [78, -27] }), st({ t: 0, a: [170, 175], l: [5, -5], foot: [100, 108], ft: 40 })], ['Land and sink', 'Go all out, then rest'], [], { dur: 420, hold: 0.05 }),
  Sprints: stride({ hip: [100, 84], t: 22, a: [-55, 30], a2: [60, 140], l: [65, -30], l2: [-30, -85] }, [], ['Drive your knees', 'Pump your arms'], { dur: 250 }),
  'Jumping Jacks': S([fr({ a: [8, 8] }), fr({ a: [155, 160], l: [24, 24], hip: [100, 75.7] })], ['Jump feet together, arms down', 'Jump feet apart, arms up'], [], { view: 'front', dur: 380, hold: 0 }),
  'High Knees': stride({ hip: [100, 71], t: 0, a: [-30, 40], a2: [40, 120], l: [88, 5], l2: [2, -2] }, [], ['Knee to hip height', 'Stay on your toes'], { dur: 280 }),
  Boxing: S(
    [{ foot: [108, GA], t: 8, l: [18, -10], l2: [-18, -28], a: to(120, 30), a2: to(124, 36) }, { foot: [108, GA], t: 14, l: [18, -10], l2: [-18, -28], a: [95, 93], a2: to(124, 36) }],
    ['Hands up, guard your chin', 'Jab straight out and snap it back'], [], { dur: 380, hold: 0.1 },
  ),
  Dancing: S(
    [fr({ hip: [95, 72], t: -6, a: [140, 170], a2: [40, 100], l: [10, 2], l2: [2, 0] }), fr({ hip: [105, 72], t: 6, a: [40, 100], a2: [140, 170], l: [2, 0], l2: [10, 2] })],
    ['Move to the beat', 'Keep it loose'], [], { view: 'front', dur: 460, hold: 0 },
  ),
  Football: S([st({ foot: [96, GA], t: -5, a: [-30, -10], a2: [50, 60], l2: [-40, -80] }), st({ foot: [96, GA], t: -12, a: [40, 50], a2: [-40, -20], l2: [55, 40] })], ['Swing your leg back', 'Kick through the ball'], [{ k: 'ball', r: 5, at: [136, 122] }], { dur: 520 }),
  Basketball: S([st({ t: 25, l: [45, -18], a: [40, 120] }), st({ a: [165, 178], foot: [100, 112], ft: 50 })], ['Bend your knees, ball at your chest', 'Jump and shoot'], [{ k: 'ball', r: 6 }], { dur: 620 }),
  // ---- stretches
  'Hamstring Stretch': S([st({ t: 70, a: [5, 5], l: [-4, -4] }), st({ t: 118, a: [0, 0], l: [-4, -4] })], ['Ease off a little', 'Fold forward, legs straight'], [], { dur: 1700 }),
  'Quad Stretch': S([st({ a: [60, 80], a2: [-20, -40], l2: [-5, -150] }), st({ a: [60, 80], a2: [-25, -45], l2: [-18, -166] })], ['Hold your ankle', 'Pull your heel to your hip'], [{ k: 'wall', x: 132 }], { dur: 1700 }),
  'Hip Flexor Stretch': S(
    [{ hip: [90, 97], t: 0, a: to(92, 90), l: to(120, 125), l2: [-32, -92] }, { hip: [97, 100], t: -6, a: to(98, 93), l: to(120, 125), l2: [-42, -90] }],
    ['Half kneel, chest tall', 'Push your hips forward'], [], { dur: 1700 },
  ),
  'Pigeon Pose': S([{ hip: [100, 116], t: 15, a: to(128, 116), l: [86, -86], l2: [-88, -88] }, { hip: [100, 116], t: 72, a: [80, 88], l: [86, -86], l2: [-88, -88] }], ['Front shin across, back leg long', 'Fold forward over your leg'], [], { dur: 1800 }),
  "Child's Pose": S([{ hip: [84, 108], t: 55, a: [100, 95], l: [75, -88] }, { hip: [84, 108], t: 96, a: [92, 90], l: [75, -88], h: 20 }], ['Sit back on your heels', 'Reach forward, forehead down'], [], { dur: 1800 }),
  'Downward Dog': S([DOG, pike([99, 74], [72, 123], [140, 126], 37.5)], ['Hands and feet down, hips high', 'Press your heels down, long back'], [], { dur: 1700 }),
  'Cobra Stretch': S([{ ...COBRA, t: 78 }, COBRA], ['Lie face down, hands under shoulders', 'Press your chest up, hips down'], [], { dur: 1700 }),
  'Cat-Cow': S([{ hip: [82, 96], t: 80, a: [0, 0], l: [0, -90], c: -8, h: 30 }, { hip: [82, 96], t: 80, a: [0, 0], l: [0, -90], c: 8, h: -25 }], ['Round your back up, chin down', 'Drop your belly, look up'], [], { dur: 1500 }),
  'Shoulder Stretch': S([fr({ a: to(82, 38, -1), a2: to(100, 46) }), fr({ a: to(76, 38, -1), a2: to(100, 44) })], ['Arm straight across your chest', 'Pull it in gently with the other arm'], [], { view: 'front', dur: 1700 }),
  'Chest Stretch': S([fr({ a: [95, 95] }), fr({ a: [120, 114] })], ['Arms out wide', 'Open your chest, pull your arms back'], [], { view: 'top', dur: 1700 }),
  'Triceps Stretch': S([fr({ a: [172, -20], a2: to(84, 14) }), fr({ a: [176, -30], a2: to(86, 12), t: -4 })], ['Elbow up, hand behind your head', 'Press the elbow back gently'], [], { view: 'front', dur: 1700 }),
  'Calf Stretch': S(
    [{ foot: [92, GA], t: 22, a: to(163, 46), l: [-28, -28], l2: [35, -5] }, { foot: [92, GA], t: 22, a: to(163, 50), l: [-33, -33], l2: [40, -12] }],
    ['Hands on the wall, back heel down', 'Lean in until you feel the calf'], [{ k: 'wall', x: 166 }], { dur: 1700 },
  ),
  'Neck Stretch': S([fr({ h: -38, t: -3 }), fr({ h: 38, t: 3 })], ['Ear towards one shoulder', 'Then slowly to the other'], [], { view: 'front', dur: 1900 }),
  "World's Greatest Stretch": S(
    [{ hip: [92, 97], t: 60, a: to(128, 126), a2: to(118, 126), l: to(120, 125), l2: [-32, -92] }, { hip: [92, 97], t: 50, a: [175, 178], a2: to(118, 126), l: to(120, 125), l2: [-32, -92] }],
    ['Deep lunge, both hands down', 'Turn and reach one arm to the sky'], [], { dur: 1700 },
  ),
  'Yoga Flow': S([DOG, prone([72, 123], [140, 126], 37.5), { ...COBRA, hip: [98, 119], a: to(140, 126), l: to(44, 123) }], ['Downward dog', 'Forward to a plank', 'Lower into cobra'], [], { dur: 1500 }),
  'Foam Rolling': S([{ hip: [88, 112], t: -45, a: to(52, 124), l: [85, 88] }, { hip: [100, 112], t: -45, a: to(64, 124), l: [85, 88] }], ['Roll slowly along the muscle', 'Pause on tight spots'], [{ k: 'circle', c: [116, 121], r: 7 }], { dur: 1300 }),
}

const BY_ID = new Map<number, AnimSpec>()
for (const e of SEED_EXERCISES) { const s = BY_NAME[e.name]; if (s) BY_ID.set(e.id, s) }

export const animFor = (id: number): AnimSpec | undefined => BY_ID.get(id)
export const hasAnim = (id: number): boolean => BY_ID.has(id)

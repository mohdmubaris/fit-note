// A small jointed figure for exercise animations. Pure maths: poses in, joint positions out.
// Drawing lives in src/ui/ExerciseAnim.tsx; the poses per exercise in src/db/seed/exerciseAnim.ts.
//
// Canvas: 200 x 150, ground at y = 128. Side view faces right.
// Angles are degrees measured from "straight down", turning towards the front:
//   0 = down, 90 = forward, 180 = up, -90 = backward.
// Torso lean `t`: 0 = upright, 90 = flat with the head forward, -90 = lying on the back (head behind).

export type Pt = [number, number]
/** A limb as two absolute angles [upper, lower], or "reach this point" (solved for you). */
export type Limb = [number, number] | { to: Pt; b?: 1 | -1 }
export type View = 'side' | 'front' | 'top'

export interface Pose {
  /** Torso lean. */
  t: number
  /** Near arm, far arm (defaults to the near one / its mirror). */
  a: Limb
  a2?: Limb
  /** Near leg, far leg. */
  l: Limb
  l2?: Limb
  /** Hip position. When missing, the near ankle is planted at `foot` and the hip follows from the leg angles. */
  hip?: Pt
  foot?: Pt
  /** Near foot direction (default: flat when planted, else square to the shin). */
  ft?: number
  /** Arm / leg length factor for limbs pointing at the viewer. */
  as?: number
  ls?: number
  /** Shoulder lift (shrug), spine curve, head tilt. */
  sy?: number
  c?: number
  h?: number
}

export interface Joints {
  hip: Pt; sh: Pt; head: Pt; spine: Pt
  /** shoulder / hip sockets for the near and far side */
  s1: Pt; s2: Pt; h1: Pt; h2: Pt
  el: Pt; wr: Pt; el2: Pt; wr2: Pt
  kn: Pt; an: Pt; kn2: Pt; an2: Pt
  toe: Pt; toe2: Pt
}

export const G = 128
export const GA = 125
export const LEN = { torso: 38, neck: 4, head: 8, ua: 20, fa: 19, th: 27, sh: 27, foot: 9, sw: 13, hw: 7 }

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
const vec = (a: number): Pt => [Math.sin(rad(a)), Math.cos(rad(a))]
const add = (p: Pt, v: Pt, k = 1): Pt => [p[0] + v[0] * k, p[1] + v[1] * k]
const angOf = (from: Pt, to: Pt) => deg(Math.atan2(to[0] - from[0], to[1] - from[1]))
const lerp = (a: number, b: number, u: number) => a + (b - a) * u
const lerpPt = (a: Pt, b: Pt, u: number): Pt => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)]
const isIK = (l: Limb): l is { to: Pt; b?: 1 | -1 } => !Array.isArray(l)

/** Two-bone reach: where the middle joint sits. `sign` picks which way it bends. */
function bend(root: Pt, target: Pt, l1: number, l2: number, sign: number): [Pt, Pt] {
  const dx = target[0] - root[0], dy = target[1] - root[1]
  const raw = Math.hypot(dx, dy) || 0.001
  const d = Math.min(Math.max(raw, Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.01)
  const base = Math.atan2(dy, dx)
  const cos = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))
  const al = Math.acos(cos) * sign
  const mid: Pt = [root[0] + l1 * Math.cos(base + al), root[1] + l1 * Math.sin(base + al)]
  const end: Pt = [root[0] + (dx / raw) * d, root[1] + (dy / raw) * d]
  return [mid, end]
}

function limb(root: Pt, l: Limb, l1: number, l2: number, leg: boolean, mirror: number, cx: number): [Pt, Pt] {
  if (isIK(l)) {
    const target: Pt = mirror < 0 ? [2 * cx - l.to[0], l.to[1]] : l.to
    // arms bend "elbow back/down", legs "knee forward/up" for b = 1; mirrored sides flip
    const sign = (l.b ?? 1) * (leg ? -1 : 1) * mirror
    return bend(root, target, l1, l2, sign)
  }
  const v1 = vec(l[0]), v2 = vec(l[1])
  const mid = add(root, [v1[0] * mirror, v1[1]], l1)
  return [mid, add(mid, [v2[0] * mirror, v2[1]], l2)]
}

/** Joint positions for one pose. */
export function resolve(p: Pose, view: View = 'side'): Joints {
  const as = p.as ?? 1, ls = p.ls ?? 1
  const ua = LEN.ua * as, fa = LEN.fa * as, th = LEN.th * ls, shin = LEN.sh * ls
  const side = view === 'side'
  let hip: Pt
  if (view === 'top') hip = [100, 62]
  else if (p.hip) hip = p.hip
  else if (!isIK(p.l)) {
    const an = p.foot ?? [100, GA]
    hip = add(add(an, vec(p.l[1]), -shin), vec(p.l[0]), -th)
    if (!side) hip = [100, an[1] - Math.cos(rad(p.l[1])) * shin - Math.cos(rad(p.l[0])) * th]
  } else hip = [100, GA - th - shin]

  const tv: Pt = [Math.sin(rad(p.t)), -Math.cos(rad(p.t))]
  const sh = view === 'top' ? hip : add(hip, tv, LEN.torso)
  const hv: Pt = [Math.sin(rad(p.t + (p.h ?? 0))), -Math.cos(rad(p.t + (p.h ?? 0)))]
  const head = view === 'top' ? add(sh, [0, -1], 3) : add(sh, hv, LEN.neck + LEN.head)
  // spine control point: pushed sideways from the middle of the torso by the curve amount
  const mid = lerpPt(hip, sh, 0.5)
  const spine: Pt = [mid[0] - tv[1] * (p.c ?? 0), mid[1] + tv[0] * (p.c ?? 0)]

  const lift: Pt = [0, p.sy ?? 0]
  const sw = side ? 0 : view === 'top' ? LEN.sw + 3 : LEN.sw
  const hw = side ? 0 : LEN.hw
  const s1 = add(add(sh, [sw, 0]), lift), s2 = add(add(sh, [-sw, 0]), lift)
  const h1 = add(hip, [hw, 0]), h2 = add(hip, [-hw, 0])
  const m2 = side ? 1 : -1
  const cx = hip[0]

  const [el, wr] = limb(s1, p.a, ua, fa, false, 1, cx)
  const [el2, wr2] = limb(s2, p.a2 ?? p.a, ua, fa, false, m2, cx)
  const [kn, an] = limb(h1, p.l, th, shin, true, 1, cx)
  const [kn2, an2] = limb(h2, p.l2 ?? p.l, th, shin, true, m2, cx)

  const footAng = (k: Pt, a: Pt, planted: boolean, given?: number) => given ?? (planted ? 90 : angOf(k, a) + 90)
  const planted1 = !p.hip && !isIK(p.l)
  const planted2 = planted1 && !p.l2
  const toe: Pt = side ? add(an, vec(footAng(kn, an, planted1 || an[1] > GA - 4, p.ft)), LEN.foot) : add(an, [3, 3])
  const toe2: Pt = side ? add(an2, vec(footAng(kn2, an2, planted2 || an2[1] > GA - 4, p.l2 ? undefined : p.ft)), LEN.foot) : add(an2, [-3, 3])
  return { hip, sh, head, spine, s1, s2, h1, h2, el, wr, el2, wr2, kn, an, kn2, an2, toe, toe2 }
}

// ---------------------------------------------------------------- blending two poses

const norm = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180
const lerpShort = (a: number, b: number, u: number) => a + norm(b - a) * u

function limbAngles(root: Pt, mid: Pt, end: Pt): [number, number] {
  return [angOf(root, mid), angOf(mid, end)]
}

function mixLimb(a: Limb, b: Limb, ja: [Pt, Pt, Pt], jb: [Pt, Pt, Pt], u: number, short: boolean, mirror: number): Limb {
  if (isIK(a) && isIK(b)) return { to: lerpPt(a.to, b.to, u), b: u < 0.5 ? a.b : b.b }
  if (!isIK(a) && !isIK(b)) return short ? [lerpShort(a[0], b[0], u), lerpShort(a[1], b[1], u)] : [lerp(a[0], b[0], u), lerp(a[1], b[1], u)]
  // one is "reach a point", the other angles: compare them as angles
  const fix = (v: [number, number]): [number, number] => (mirror < 0 ? [-v[0], -v[1]] : v)
  const aa = isIK(a) ? fix(limbAngles(...ja)) : a
  const bb = isIK(b) ? fix(limbAngles(...jb)) : b
  return [lerpShort(aa[0], bb[0], u), lerpShort(aa[1], bb[1], u)]
}

/** The pose a fraction `u` of the way from `a` to `b`. `short` turns limbs the short way round (for looping cycles). */
export function mix(a: Pose, b: Pose, u: number, view: View = 'side', short = false): Pose {
  if (u <= 0) return a
  if (u >= 1) return b
  const ja = resolve(a, view), jb = resolve(b, view)
  const m2 = view === 'side' ? 1 : -1
  const num = (x: number | undefined, y: number | undefined, d: number) => lerp(x ?? d, y ?? d, u)
  const bothPlanted = !a.hip && !b.hip && !isIK(a.l) && !isIK(b.l)
  const out: Pose = {
    t: short ? lerpShort(a.t, b.t, u) : lerp(a.t, b.t, u),
    a: mixLimb(a.a, b.a, [ja.s1, ja.el, ja.wr], [jb.s1, jb.el, jb.wr], u, short, 1),
    a2: mixLimb(a.a2 ?? a.a, b.a2 ?? b.a, [ja.s2, ja.el2, ja.wr2], [jb.s2, jb.el2, jb.wr2], u, short, m2),
    l: mixLimb(a.l, b.l, [ja.h1, ja.kn, ja.an], [jb.h1, jb.kn, jb.an], u, short, 1),
    l2: mixLimb(a.l2 ?? a.l, b.l2 ?? b.l, [ja.h2, ja.kn2, ja.an2], [jb.h2, jb.kn2, jb.an2], u, short, m2),
    as: num(a.as, b.as, 1), ls: num(a.ls, b.ls, 1), sy: num(a.sy, b.sy, 0), c: num(a.c, b.c, 0), h: num(a.h, b.h, 0),
  }
  if (bothPlanted) out.foot = lerpPt(a.foot ?? [100, GA], b.foot ?? [100, GA], u)
  else out.hip = lerpPt(ja.hip, jb.hip, u)
  if (a.ft != null || b.ft != null) out.ft = lerp(a.ft ?? 90, b.ft ?? 90, u)
  // a far leg that simply copied a planted near leg must stay a copy
  if (bothPlanted && !a.l2 && !b.l2) delete out.l2
  return out
}

// ---------------------------------------------------------------- timing

export interface Timing { frames: number; mode: 'pp' | 'cycle'; dur: number; hold: number }

const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2)

/**
 * Where the animation is at `ms`: moving from frame `i` to frame `j`, a fraction `u` of the way.
 * 'pp' plays the frames forwards then backwards with a short pause at each; 'cycle' loops round steadily.
 */
export function at(ms: number, tm: Timing): { i: number; j: number; u: number; wrap: boolean; phase: number } {
  const n = tm.frames
  if (n < 2) return { i: 0, j: 0, u: 0, wrap: false, phase: 0 }
  if (tm.mode === 'cycle') {
    const total = tm.dur * n
    const x = (((ms % total) + total) % total) / tm.dur
    const i = Math.floor(x) % n
    return { i, j: (i + 1) % n, u: x - Math.floor(x), wrap: i === n - 1, phase: x / n }
  }
  const segs = 2 * (n - 1)
  const total = tm.dur * segs
  const x = (((ms % total) + total) % total) / tm.dur
  const s = Math.floor(x) % segs
  const f = x - Math.floor(x)
  const u = ease(Math.min(1, f / (1 - tm.hold)))
  const fwd = s < n - 1
  const i = fwd ? s : segs - s
  return { i, j: fwd ? i + 1 : i - 1, u, wrap: false, phase: x / segs }
}

/** Where two circles cross (the upper crossing when `upper`), for bodies resting on hands and feet. */
export function meet(c1: Pt, r1: number, c2: Pt, r2: number, upper = true): Pt {
  const dx = c2[0] - c1[0], dy = c2[1] - c1[1]
  const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(r1 - r2) + 0.01), r1 + r2 - 0.01)
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a))
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy)
  const mx = c1[0] + ux * a, my = c1[1] + uy * a
  const p1: Pt = [mx + uy * h, my - ux * h], p2: Pt = [mx - uy * h, my + ux * h]
  return (p1[1] < p2[1]) === upper ? p1 : p2
}

/** Torso lean that points from `hip` to `shoulder`. */
export const leanTo = (hip: Pt, shoulder: Pt) => deg(Math.atan2(shoulder[0] - hip[0], -(shoulder[1] - hip[1])))

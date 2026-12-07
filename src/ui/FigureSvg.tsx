import type { ReactNode } from 'react'
import type { AnimSpec, Prop } from '../db/seed/exerciseAnim'
import type { Muscle } from '../db/types'
import { G, type Joints, type Pt } from '../logic/figure'

// Draws the exercise figure as a person: skin, shirt, shorts, shoes, shaped torso and tapered
// limbs, with the working muscles marked on the body. Pure drawing — the movement comes from
// src/logic/figure.ts and the poses from src/db/seed/exerciseAnim.ts.

type V = [number, number]
const sub = (a: Pt, b: Pt): V => [a[0] - b[0], a[1] - b[1]]
const addv = (a: Pt, v: V, k = 1): Pt => [a[0] + v[0] * k, a[1] + v[1] * k]
const len = (v: V) => Math.hypot(v[0], v[1]) || 1e-6
const nrm = (v: V): V => { const l = len(v); return [v[0] / l, v[1] / l] }
const lerpPt = (a: Pt, b: Pt, u: number): Pt => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
const f1 = (n: number) => Math.round(n * 10) / 10
const pts = (p: Pt[]) => p.map((q) => `${f1(q[0])},${f1(q[1])}`).join(' ')

/** A rounded, tapered limb from `a` (radius ra) to `b` (radius rb), as polygon points. */
function capsule(a: Pt, b: Pt, ra: number, rb: number, n = 6): Pt[] {
  const d = nrm(sub(b, a)), p: V = [-d[1], d[0]]
  const out: Pt[] = []
  for (let k = 0; k <= n; k++) {
    const f = Math.PI / 2 - (Math.PI * k) / n
    out.push([b[0] + rb * (Math.cos(f) * d[0] + Math.sin(f) * p[0]), b[1] + rb * (Math.cos(f) * d[1] + Math.sin(f) * p[1])])
  }
  for (let k = 0; k <= n; k++) {
    const f = -Math.PI / 2 - (Math.PI * k) / n
    out.push([a[0] + ra * (Math.cos(f) * d[0] + Math.sin(f) * p[0]), a[1] + ra * (Math.cos(f) * d[1] + Math.sin(f) * p[1])])
  }
  return out
}
const Cap = ({ a, b, ra, rb, c }: { a: Pt; b: Pt; ra: number; rb: number; c: string }) => <polygon className={c} points={pts(capsule(a, b, ra, rb))} />

/** "Front" side of a limb pointing from a to b (biceps, quads…): the facing side when the limb hangs down. */
const limbFront = (a: Pt, b: Pt): V => { const d = nrm(sub(b, a)); return [d[1], -d[0]] }

// ---------------------------------------------------------------- torso

const bez = (h: Pt, c: Pt, s: Pt, t: number): Pt => {
  const u = 1 - t
  return [u * u * h[0] + 2 * u * t * c[0] + t * t * s[0], u * u * h[1] + 2 * u * t * c[1] + t * t * s[1]]
}
const bezTan = (h: Pt, c: Pt, s: Pt, t: number): V => nrm([2 * (1 - t) * (c[0] - h[0]) + 2 * t * (s[0] - c[0]), 2 * (1 - t) * (c[1] - h[1]) + 2 * t * (s[1] - c[1])])
const prof = (table: number[][], t: number) => {
  for (let i = 1; i < table.length; i++) {
    if (t <= table[i][0]) { const [t0, w0] = table[i - 1], [t1, w1] = table[i]; return w0 + ((w1 - w0) * (t - t0)) / (t1 - t0) }
  }
  return table[table.length - 1][1]
}
// half-widths along the spine (0 = hips, 1 = shoulders)
const SIDE_FRONT = [[0, 7.6], [0.28, 6.4], [0.62, 9.2], [0.88, 8.2], [1, 6]]
const SIDE_BACK = [[0, 9], [0.16, 8.4], [0.34, 6], [0.62, 7], [0.9, 7.6], [1, 6]]
const FRONT_W = [[0, 11.6], [0.3, 9.6], [0.64, 12], [0.9, 13.6], [1, 12.4]]

interface Torso { at(t: number): Pt; n(t: number): V; outline(t0: number, t1: number): Pt[]; edge(t: number, side: 1 | -1, inset: number): Pt }
function torso(j: Joints, side: boolean): Torso {
  const at = (t: number) => bez(j.hip, j.spine, j.sh, t)
  const n = (t: number): V => { const d = bezTan(j.hip, j.spine, j.sh, t); return [-d[1], d[0]] }
  const wf = (t: number) => (side ? prof(SIDE_FRONT, t) : prof(FRONT_W, t))
  const wb = (t: number) => (side ? prof(SIDE_BACK, t) : prof(FRONT_W, t))
  const edge = (t: number, s: 1 | -1, inset: number): Pt => addv(at(t), n(t), s * ((s > 0 ? wf(t) : wb(t)) - inset))
  const outline = (t0: number, t1: number) => {
    const N = 12, front: Pt[] = [], back: Pt[] = []
    for (let k = 0; k <= N; k++) { const t = t0 + ((t1 - t0) * k) / N; front.push(edge(t, 1, 0)); back.push(edge(t, -1, 0)) }
    return [...front, ...back.reverse()]
  }
  return { at, n, outline, edge }
}

// ---------------------------------------------------------------- muscles

type Mark = { a: Pt; b: Pt; ra: number; rb: number; far?: boolean }
/** Where each muscle sits on the drawn body. */
function muscleMarks(m: Muscle, j: Joints, view: AnimSpec['view'], T: Torso): Mark[] {
  const side = view === 'side'
  const onLimb = (a: Pt, b: Pt, t0: number, t1: number, off: number, r: number, far?: boolean): Mark => {
    const f = side ? limbFront(a, b) : ([0, 0] as V)
    return { a: addv(lerpPt(a, b, t0), f, off), b: addv(lerpPt(a, b, t1), f, off), ra: r, rb: r * 0.85, far }
  }
  const both = (fn: (a: Pt, b: Pt, far: boolean) => Mark, near: [Pt, Pt], other: [Pt, Pt]) => [fn(other[0], other[1], side), fn(near[0], near[1], false)]
  const ARM: [Pt, Pt] = [j.s1, j.el], ARM2: [Pt, Pt] = [j.s2, j.el2], FA: [Pt, Pt] = [j.el, j.wr], FA2: [Pt, Pt] = [j.el2, j.wr2]
  const TH: [Pt, Pt] = [j.h1, j.kn], TH2: [Pt, Pt] = [j.h2, j.kn2], SH: [Pt, Pt] = [j.kn, j.an], SH2: [Pt, Pt] = [j.kn2, j.an2]
  const centre = (t0: number, t1: number, dx: number, r: number): Mark => {
    const a = T.at(t0), b = T.at(t1), n = T.n((t0 + t1) / 2)
    return { a: addv(a, n, dx), b: addv(b, n, dx), ra: r, rb: r }
  }
  if (view === 'top') {
    if (m === 'chest' || m === 'back' || m === 'shoulders') return [{ a: j.s2, b: j.s1, ra: 5, rb: 5 }]
    if (m === 'biceps' || m === 'triceps') return both((a, b, far) => onLimb(a, b, 0.25, 0.8, 0, 2.6, far), ARM, ARM2)
    if (m === 'forearms') return both((a, b, far) => onLimb(a, b, 0.1, 0.6, 0, 2.4, far), FA, FA2)
    return []
  }
  switch (m) {
    case 'chest': return side ? [{ a: T.edge(0.6, 1, 3), b: T.edge(0.84, 1, 3.2), ra: 3.4, rb: 3 }] : [centre(0.62, 0.82, 5, 3.6), centre(0.62, 0.82, -5, 3.6)]
    case 'core': return side ? [{ a: T.edge(0.18, 1, 2.6), b: T.edge(0.5, 1, 2.6), ra: 2.8, rb: 2.8 }] : [centre(0.2, 0.52, 0, 4)]
    case 'back': return side ? [{ a: T.edge(0.42, -1, 3), b: T.edge(0.86, -1, 3.2), ra: 3.6, rb: 3.4 }] : [centre(0.78, 0.98, 0, 5)]
    case 'glutes': return side ? [{ a: T.edge(0.02, -1, 3.4), b: T.edge(0.15, -1, 3.4), ra: 4, rb: 3.6 }] : [centre(0.02, 0.1, 5, 4), centre(0.02, 0.1, -5, 4)]
    case 'shoulders': return both((a, b, far) => onLimb(a, b, 0.02, 0.3, 0, 4.4, far), ARM, ARM2)
    case 'biceps': return both((a, b, far) => onLimb(a, b, 0.32, 0.82, 1.4, 2.6, far), ARM, ARM2)
    case 'triceps': return both((a, b, far) => onLimb(a, b, 0.32, 0.82, -1.4, 2.6, far), ARM, ARM2)
    case 'forearms': return both((a, b, far) => onLimb(a, b, 0.08, 0.6, 0, 2.5, far), FA, FA2)
    case 'quads': return both((a, b, far) => onLimb(a, b, 0.2, 0.86, 2, 3.6, far), TH, TH2)
    case 'hamstrings': return both((a, b, far) => onLimb(a, b, 0.2, 0.86, -2, 3.4, far), TH, TH2)
    case 'calves': return both((a, b, far) => onLimb(a, b, 0.1, 0.5, -1.3, 3, far), SH, SH2)
    default: return []
  }
}

// ---------------------------------------------------------------- the person

const R = { ua: [4.3, 3.4], fa: [3.3, 2.4], th: [6.4, 4.4], sh: [4.3, 3], neck: 2.9, hand: 2.6, shoe: [3.3, 2.4] }

function person(j: Joints, spec: AnimSpec, muscles: Muscle[]): ReactNode[] {
  const view = spec.view, side = view === 'side', top = view === 'top'
  const T = torso(j, side)
  const out: ReactNode[] = []
  let k = 0
  const key = () => `b${k++}`
  const cap = (a: Pt, b: Pt, r: number[], c: string) => out.push(<Cap key={key()} a={a} b={b} ra={r[0]} rb={r[1]} c={c} />)
  const far = (c: string, isFar: boolean) => (isFar ? c + ' far' : c)

  // working muscles, drawn right after the body part they sit on
  const marks: { m: Mark; level: 'p' | 's' }[] = []
  muscles.forEach((m, i) => muscleMarks(m, j, view, T).forEach((mk) => marks.push({ m: mk, level: i ? 's' : 'p' })))
  const near = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5
  const drawMarks = (test: (mk: Mark) => boolean) => {
    for (const { m, level } of marks) if (test(m)) out.push(<polygon key={key()} className={`fg-mus ${level}${m.far ? ' far' : ''}`} points={pts(capsule(m.a, m.b, m.ra, m.rb))} />)
  }
  const onSeg = (a: Pt, b: Pt) => (mk: Mark) => {
    // a mark belongs to the segment it was built from (it lies between the segment's ends)
    const d = sub(b, a), L = len(d) ** 2
    const proj = (p: Pt) => ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / L
    const ta = proj(mk.a), tb = proj(mk.b)
    const dist = (p: Pt, t: number) => len(sub(p, lerpPt(a, b, t)))
    return ta > -0.05 && tb < 1.05 && dist(mk.a, ta) < 4.5 && dist(mk.b, tb) < 4.5
  }

  const leg = (h: Pt, kn: Pt, an: Pt, toe: Pt, isFar: boolean) => {
    cap(kn, an, R.sh, far('fg-skin', isFar))
    drawMarks(onSeg(kn, an))
    cap(h, kn, R.th, far('fg-skin', isFar))
    cap(h, lerpPt(h, kn, 0.55), [R.th[0] + 0.6, R.th[0] - 0.2], far('fg-shorts', isFar))
    drawMarks(onSeg(h, kn))
    const heel = addv(an, nrm(sub(an, toe)), 1.6)
    cap(heel, toe, R.shoe, far('fg-shoe', isFar))
  }
  const arm = (s: Pt, el: Pt, wr: Pt, isFar: boolean) => {
    cap(s, el, R.ua, far('fg-skin', isFar))
    cap(s, lerpPt(s, el, 0.42), [R.ua[0] + 0.7, R.ua[0] + 0.3], far('fg-shirt', isFar))
    drawMarks(onSeg(s, el))
    cap(el, wr, R.fa, far('fg-skin', isFar))
    drawMarks(onSeg(el, wr))
    const hand = addv(wr, nrm(sub(wr, el)), 1.2)
    out.push(<circle key={key()} className={far('fg-skin', isFar)} cx={f1(hand[0])} cy={f1(hand[1])} r={R.hand} />)
  }
  const head = () => {
    const hv = nrm(sub(j.head, j.sh))
    if (top) {
      out.push(<circle key={key()} className="fg-hair" cx={f1(j.head[0])} cy={f1(j.head[1])} r={8.6} />)
      return
    }
    cap(j.sh, addv(j.sh, hv, 6), [R.neck, R.neck], 'fg-skin')
    const n: V = side ? [-hv[1], hv[0]] : [0, 0]
    const hair = addv(addv(j.head, n, -1.5), hv, 1.1), face = addv(addv(j.head, n, 0.7), hv, -0.5)
    out.push(
      <circle key={key()} className="fg-hair" cx={f1(hair[0])} cy={f1(hair[1])} r={7.3} />,
      <circle key={key()} className="fg-skin" cx={f1(face[0])} cy={f1(face[1])} r={6.8} />,
    )
    if (side) { const ear = addv(j.head, n, -1.6); out.push(<circle key={key()} className="fg-ear" cx={f1(ear[0])} cy={f1(ear[1])} r={1.5} />) }
  }
  const body = () => {
    if (top) {
      cap(j.s2, j.s1, [6.5, 6.5], 'fg-shirt')
      drawMarks((m) => near(m.a, j.s2) && near(m.b, j.s1))
      return
    }
    out.push(<polygon key={key()} className="fg-shirt" points={pts(T.outline(0, 1))} />)
    out.push(<polygon key={key()} className="fg-shorts" points={pts(T.outline(0, 0.2))} />)
    if (!side) cap(j.s2, j.s1, [4.6, 4.6], 'fg-shirt')
    drawMarks(isTorsoMark)
  }
  // torso marks are the ones not lying on any limb
  const limbSegs: [Pt, Pt][] = [[j.s1, j.el], [j.s2, j.el2], [j.el, j.wr], [j.el2, j.wr2], [j.h1, j.kn], [j.h2, j.kn2], [j.kn, j.an], [j.kn2, j.an2]]
  const isTorsoMark = (m: Mark) => !limbSegs.some(([a, b]) => onSeg(a, b)(m))

  if (top) {
    arm(j.s2, j.el2, j.wr2, false)
    arm(j.s1, j.el, j.wr, false)
    body()
    head()
    return out
  }
  if (side) {
    leg(j.h2, j.kn2, j.an2, j.toe2, true)
    arm(j.s2, j.el2, j.wr2, true)
    body()
    leg(j.h1, j.kn, j.an, j.toe, false)
    head()
    arm(j.s1, j.el, j.wr, false)
  } else {
    leg(j.h2, j.kn2, j.an2, j.toe2, false)
    leg(j.h1, j.kn, j.an, j.toe, false)
    body()
    head()
    arm(j.s2, j.el2, j.wr2, false)
    arm(j.s1, j.el, j.wr, false)
  }
  return out
}

// ---------------------------------------------------------------- equipment

const L = (a: Pt, b: Pt, cls: string, key: string, w?: number) => <line key={key} className={cls} x1={f1(a[0])} y1={f1(a[1])} x2={f1(b[0])} y2={f1(b[1])} strokeWidth={w} />
const unit = (a: Pt, b: Pt): V => nrm(sub(b, a))
const plate = (c: Pt, r: number, k: string) => [
  <circle key={k} className="fg-plate" cx={f1(c[0])} cy={f1(c[1])} r={r} />,
  <circle key={k + 'i'} className="fg-plate-in" cx={f1(c[0])} cy={f1(c[1])} r={Math.max(1.2, r * 0.32)} />,
]

function drawProps(spec: AnimSpec, j: Joints, phase: number, front: boolean): ReactNode[] {
  const out: ReactNode[] = []
  const flat = spec.view !== 'side'
  spec.props.forEach((p: Prop, i) => {
    const k = `p${i}`
    const back = p.k === 'pad' || p.k === 'box' || p.k === 'wall' || p.k === 'line' || p.k === 'circle' || p.k === 'bar' || p.k === 'water'
    if (back === front) return
    switch (p.k) {
      case 'pad':
        if (p.legs) out.push(L([p.p[0] + 5, p.p[1]], [p.p[0] + 5, G], 'fg-leg', k + 'a'), L([p.p[2] - 5, p.p[3]], [p.p[2] - 5, G], 'fg-leg', k + 'b'))
        out.push(L([p.p[0], p.p[1]], [p.p[2], p.p[3]], 'fg-pad', k))
        break
      case 'line': out.push(L([p.p[0], p.p[1]], [p.p[2], p.p[3]], 'fg-frame', k)); break
      case 'box': out.push(<rect key={k} className="fg-box" x={p.x} y={G - p.h} width={p.w} height={p.h} rx={2.5} />); break
      case 'wall': out.push(<rect key={k} className="fg-wall" x={p.x} y={-80} width={60} height={G + 80} />); break
      case 'circle': out.push(<circle key={k} className="fg-ring" cx={p.c[0]} cy={p.c[1]} r={p.r} />); break
      case 'bar':
        out.push(<path key={k} className="fg-frame" d={`M${p.at[0] - 6} ${p.at[1]} H${p.at[0] + 46} V${G}`} />)
        break
      case 'water':
        out.push(<rect key={k + 'f'} className="fg-water" x={-60} y={p.y} width={320} height={G - p.y + 10} />,
          <path key={k} className="fg-wave" d={`M-60 ${p.y} ${Array.from({ length: 16 }, (_, n) => `q10 ${n % 2 ? 4 : -4} 20 0`).join(' ')}`} transform={`translate(${-20 + ((phase * 40) % 40)} 0)`} />)
        break
      case 'barbell': {
        const r = p.r ?? 11
        if (flat) {
          const u = unit(j.wr2, j.wr)
          const a: Pt = addv(j.wr2, u, -14), b: Pt = addv(j.wr, u, 14)
          const pl = (c: Pt, kk: string) => <polygon key={kk} className="fg-plate" points={pts(capsule(addv(c, [-u[1], u[0]], -8), addv(c, [-u[1], u[0]], 8), 2.2, 2.2))} />
          out.push(L(a, b, 'fg-steel', k), pl(a, k + 'a'), pl(b, k + 'b'))
        } else out.push(...plate(p.at === 'hip' ? [j.hip[0] + 2, j.hip[1] - 9] : j.wr, r, k))
        break
      }
      case 'db': {
        const db = (c: Pt, kk: string, cls = '') => {
          const u = flat ? ([1, 0] as V) : ([0, 1] as V)
          return [<polygon key={kk} className={'fg-db ' + cls} points={pts(capsule(addv(c, u, -4.6), addv(c, u, 4.6), 2.8, 2.8))} />]
        }
        out.push(...db(j.wr2, k + 'f', flat ? '' : 'far'), ...db(j.wr, k + 'n'))
        break
      }
      case 'kb': { const u = unit(j.el, j.wr); const c = addv(j.wr, u, 6.5); out.push(<circle key={k} className="fg-plate" cx={f1(c[0])} cy={f1(c[1])} r={6} />, <circle key={k + 'h'} className="fg-handle" cx={f1(j.wr[0] + u[0] * 1.5)} cy={f1(j.wr[1] + u[1] * 1.5)} r={2.6} />); break }
      case 'wheel': out.push(...plate([j.wr[0], j.wr[1] + 1], 7, k)); break
      case 'ball': {
        const u = unit(j.el, j.wr), r = p.r ?? 5
        const c: Pt = p.at ?? addv(j.wr, u, r)
        out.push(<circle key={k} className="fg-ball" cx={f1(c[0])} cy={f1(c[1])} r={r} />)
        break
      }
      case 'cable': {
        const end = p.to === 'an2' ? j.an2 : j.wr
        if (p.tower) out.push(<rect key={k + 't'} className="fg-tower" x={p.from[0] - 3} y={p.from[1]} width={6} height={G - p.from[1]} rx={1.5} />)
        out.push(L(p.from, end, 'fg-cable', k), <circle key={k + 'p'} className="fg-pulley" cx={p.from[0]} cy={p.from[1]} r={3} />)
        if (spec.view === 'front' && p.tower) {
          const m: Pt = [200 - p.from[0], p.from[1]]
          out.push(<rect key={k + 'u'} className="fg-tower" x={m[0] - 3} y={m[1]} width={6} height={G - m[1]} rx={1.5} />, L(m, j.wr2, 'fg-cable', k + 'm'), <circle key={k + 'q'} className="fg-pulley" cx={m[0]} cy={m[1]} r={3} />)
        }
        break
      }
      case 'band': out.push(L(p.from === 'foot' ? j.toe : p.from, j.wr, 'fg-band', k)); break
      case 'band2': out.push(L(j.wr2, j.wr, 'fg-band', k)); break
      case 'footpad': { const u = unit(j.kn, j.an); const c = addv(j.an, u, 4.5); out.push(L(addv(c, [-u[1], u[0]], -13), addv(c, [-u[1], u[0]], 13), 'fg-pad', k)); break }
      case 'rope': {
        const th = phase * Math.PI * 4
        const c: Pt = [j.hip[0], (j.head[1] + G) / 2 - 4]
        const farPt: Pt = [c[0] + 34 * Math.cos(th), c[1] + 62 * Math.sin(th)]
        out.push(<path key={k} className="fg-rope" d={`M${f1(j.wr[0])} ${f1(j.wr[1])} Q${f1((j.wr[0] + farPt[0]) / 2 + 10 * Math.sin(th))} ${f1((j.wr[1] + farPt[1]) / 2)} ${f1(farPt[0])} ${f1(farPt[1])}`} />)
        break
      }
      case 'ropes':
        ;[j.wr2, j.wr].forEach((h, n) => out.push(<path key={k + n} className="fg-rope" d={`M${f1(h[0])} ${f1(h[1])} Q${f1((h[0] + 178) / 2)} ${f1(h[1] + (n ? 26 : -8) * Math.cos(phase * Math.PI * 8))} 178 ${G - 2}`} opacity={n ? 1 : 0.6} />))
        break
    }
  })
  return out
}

// ---------------------------------------------------------------- the whole picture

/** Box around the person (and anything held), for icons that zoom in on the figure. */
export function figureBox(j: Joints): [number, number, number, number] {
  const all = [j.head, j.hip, j.sh, j.el, j.wr, j.el2, j.wr2, j.kn, j.an, j.kn2, j.an2, j.toe, j.toe2, j.s1, j.s2]
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1])
  const x0 = Math.min(...xs) - 9, x1 = Math.max(...xs) + 9, y0 = Math.min(...ys) - 10, y1 = Math.max(...ys) + 7
  const s = Math.max(x1 - x0, y1 - y0)
  return [f1((x0 + x1) / 2 - s / 2), f1((y0 + y1) / 2 - s / 2), f1(s), f1(s)]
}

export function FigureSvg({ spec, j, muscles, phase = 0, icon }: { spec: AnimSpec; j: Joints; muscles: Muscle[]; phase?: number; icon?: boolean }) {
  const top = spec.view === 'top'
  const tf = icon ? undefined : `translate(100 ${G}) rotate(${spec.rot}) scale(${spec.z * 0.9}) translate(-100 ${-G})`
  const box = icon ? figureBox(j).join(' ') : '0 0 200 150'
  const feet = (j.an[0] + j.an2[0]) / 2
  return (
    <svg viewBox={box} aria-hidden="true" className={icon ? 'fig-icon-svg' : undefined}>
      {!icon && !top && (
        <g transform={spec.rot ? `rotate(${spec.rot} 100 ${G})` : undefined}>
          <rect className="fg-floor" x={-60} y={G + 2.5} width={320} height={40} />
          <line className="fg-ground" x1={-60} y1={G + 2.5} x2={260} y2={G + 2.5} />
        </g>
      )}
      <g transform={tf}>
        {!icon && !top && <ellipse className="fg-shadow" cx={f1(feet)} cy={G + 2.5} rx={24} ry={2.6} />}
        {!icon && drawProps(spec, j, phase, false)}
        {person(j, spec, muscles)}
        {drawProps(spec, j, phase, true)}
      </g>
    </svg>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useReducedMotion } from 'framer-motion'
import { animFor, type AnimSpec, type Prop } from '../db/seed/exerciseAnim'
import { SEED_EXERCISES } from '../db/seed/exercises'
import type { Muscle } from '../db/types'
import { at, G, mix, resolve, type Joints, type Pt } from '../logic/figure'
import { haptic } from './motion'

type Seg = 'torso' | 'uarm' | 'farm' | 'thigh' | 'shin'
const SEG_OF: Partial<Record<Muscle, Seg>> = {
  chest: 'torso', back: 'torso', core: 'torso', shoulders: 'uarm', biceps: 'uarm', triceps: 'uarm',
  forearms: 'farm', quads: 'thigh', hamstrings: 'thigh', glutes: 'thigh', calves: 'shin',
}

/** Milliseconds of running time; stops counting while `on` is false. */
function useClock(on: boolean): number {
  const [ms, setMs] = useState(0)
  const last = useRef(0)
  useEffect(() => {
    if (!on) return
    let raf = 0
    last.current = performance.now()
    const tick = (now: number) => {
      // a hidden tab can report a huge gap; never jump more than a tenth of a second
      setMs((m) => m + Math.min(100, now - last.current))
      last.current = now
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [on])
  return ms
}

const L = (a: Pt, b: Pt, cls: string, key: string, w?: number) => <line key={key} className={cls} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={w} />
const unit = (a: Pt, b: Pt): Pt => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d] }

function drawProps(spec: AnimSpec, j: Joints, phase: number, front: boolean): ReactNode[] {
  const out: ReactNode[] = []
  const flat = spec.view !== 'side'
  spec.props.forEach((p: Prop, i) => {
    const k = `p${i}`
    const back = p.k === 'pad' || p.k === 'box' || p.k === 'wall' || p.k === 'line' || p.k === 'circle' || p.k === 'bar' || p.k === 'water'
    if (back === front) return
    switch (p.k) {
      case 'pad':
        out.push(L([p.p[0], p.p[1]], [p.p[2], p.p[3]], 'fg-pad', k))
        if (p.legs) out.push(L([p.p[0] + 4, p.p[1]], [p.p[0] + 4, G], 'fg-thin', k + 'a'), L([p.p[2] - 4, p.p[3]], [p.p[2] - 4, G], 'fg-thin', k + 'b'))
        break
      case 'line': out.push(L([p.p[0], p.p[1]], [p.p[2], p.p[3]], 'fg-thin', k)); break
      case 'box': out.push(<rect key={k} className="fg-box" x={p.x} y={G - p.h} width={p.w} height={p.h} rx={3} />); break
      case 'wall': out.push(L([p.x, -80], [p.x, G], 'fg-pad', k, 4)); break
      case 'circle': out.push(<circle key={k} className="fg-ring" cx={p.c[0]} cy={p.c[1]} r={p.r} />); break
      case 'bar':
        out.push(<path key={k} className="fg-thin" d={`M${p.at[0] - 6} ${p.at[1]} H${p.at[0] + 46} V${G}`} />, <circle key={k + 'c'} className="fg-dot" cx={p.at[0]} cy={p.at[1]} r={3} />)
        break
      case 'water':
        out.push(<rect key={k + 'f'} className="fg-water" x={-60} y={p.y} width={320} height={G - p.y} />,
          <path key={k} className="fg-wave" d={`M-60 ${p.y} ${Array.from({ length: 16 }, (_, n) => `q10 ${n % 2 ? 4 : -4} 20 0`).join(' ')}`} transform={`translate(${-20 + ((phase * 40) % 40)} 0)`} />)
        break
      case 'barbell': {
        const r = p.r ?? 11
        if (flat) {
          const u = unit(j.wr2, j.wr)
          const a: Pt = [j.wr2[0] - u[0] * 14, j.wr2[1] - u[1] * 14], b: Pt = [j.wr[0] + u[0] * 14, j.wr[1] + u[1] * 14]
          out.push(L(a, b, 'fg-steel', k), L([a[0] - u[1] * 7, a[1] + u[0] * 7], [a[0] + u[1] * 7, a[1] - u[0] * 7], 'fg-plate', k + 'a'), L([b[0] - u[1] * 7, b[1] + u[0] * 7], [b[0] + u[1] * 7, b[1] - u[0] * 7], 'fg-plate', k + 'b'))
        } else {
          const c: Pt = p.at === 'hip' ? [j.hip[0] + 2, j.hip[1] - 8] : j.wr
          out.push(<circle key={k} className="fg-weight" cx={c[0]} cy={c[1]} r={r} />, <circle key={k + 'h'} className="fg-dot" cx={c[0]} cy={c[1]} r={2} />)
        }
        break
      }
      case 'db': out.push(<circle key={k} className="fg-weight" cx={j.wr2[0]} cy={j.wr2[1]} r={4.5} opacity={flat ? 1 : 0.5} />, <circle key={k + 'b'} className="fg-weight" cx={j.wr[0]} cy={j.wr[1]} r={4.5} />); break
      case 'kb': { const u = unit(j.el, j.wr); out.push(<circle key={k} className="fg-weight" cx={j.wr[0] + u[0] * 6} cy={j.wr[1] + u[1] * 6} r={6} />); break }
      case 'wheel': out.push(<circle key={k} className="fg-weight" cx={j.wr[0]} cy={j.wr[1] + 1} r={7} />); break
      case 'ball': {
        const u = unit(j.el, j.wr), r = p.r ?? 5
        const c: Pt = p.at ?? [j.wr[0] + u[0] * r, j.wr[1] + u[1] * r]
        out.push(<circle key={k} className="fg-weight" cx={c[0]} cy={c[1]} r={r} />)
        break
      }
      case 'cable': {
        const end = p.to === 'an2' ? j.an2 : j.wr
        if (p.tower) out.push(L([p.from[0], G], p.from, 'fg-thin', k + 't'))
        out.push(L(p.from, end, 'fg-cable', k), <circle key={k + 'p'} className="fg-dot" cx={p.from[0]} cy={p.from[1]} r={2.5} />)
        if (spec.view === 'front' && p.tower) {
          const m: Pt = [200 - p.from[0], p.from[1]]
          out.push(L([m[0], G], m, 'fg-thin', k + 'u'), L(m, j.wr2, 'fg-cable', k + 'm'), <circle key={k + 'q'} className="fg-dot" cx={m[0]} cy={m[1]} r={2.5} />)
        }
        break
      }
      case 'band': out.push(L(p.from === 'foot' ? j.toe : p.from, j.wr, 'fg-band', k)); break
      case 'band2': out.push(L(j.wr2, j.wr, 'fg-band', k)); break
      case 'footpad': { const u = unit(j.kn, j.an); out.push(L([j.an[0] - u[1] * 12 + u[0] * 4, j.an[1] + u[0] * 12 + u[1] * 4], [j.an[0] + u[1] * 12 + u[0] * 4, j.an[1] - u[0] * 12 + u[1] * 4], 'fg-pad', k)); break }
      case 'rope': {
        const th = phase * Math.PI * 4
        const c: Pt = [j.hip[0], (j.head[1] + G) / 2 - 4]
        const far: Pt = [c[0] + 34 * Math.cos(th), c[1] + 62 * Math.sin(th)]
        out.push(<path key={k} className="fg-cable" d={`M${j.wr[0]} ${j.wr[1]} Q${(j.wr[0] + far[0]) / 2 + 10 * Math.sin(th)} ${(j.wr[1] + far[1]) / 2} ${far[0]} ${far[1]}`} />)
        break
      }
      case 'ropes':
        ;[j.wr2, j.wr].forEach((h, n) => out.push(<path key={k + n} className="fg-cable" d={`M${h[0]} ${h[1]} Q${(h[0] + 178) / 2} ${h[1] + (n ? 26 : -8)} 178 ${G - 2}`} opacity={n ? 1 : 0.5} />))
        break
    }
  })
  return out
}

/**
 * A drawn, moving figure showing how an exercise is done: start and end position, the equipment,
 * the muscle doing the work (in the accent colour) and a short cue for each part of the movement.
 */
export function ExerciseAnim({ id, name, small, frame }: { id: number; name: string; small?: boolean; /** show one fixed position (for checking poses) */ frame?: number }) {
  const spec = animFor(id)
  const reduce = useReducedMotion()
  const [paused, setPaused] = useState(false)
  const [still, setStill] = useState(0)
  const fixed = frame != null
  const ms = useClock(!!spec && !reduce && !paused && !fixed)
  if (!spec) return null

  const tm = { frames: spec.frames.length, mode: spec.mode, dur: spec.dur, hold: spec.hold }
  const f = fixed ? frame % tm.frames : still % tm.frames
  const pos = reduce || fixed ? { i: f, j: f, u: 0, wrap: false, phase: 0 } : at(ms, tm)
  const pose = mix(spec.frames[pos.i], spec.frames[pos.j], pos.u, spec.view, spec.mode === 'cycle')
  const j = resolve(pose, spec.view)
  const cue = spec.cues[pos.u > 0.02 || tm.mode === 'cycle' ? pos.j : pos.i] ?? ''

  const muscles = SEED_EXERCISES[id - 1]?.muscles ?? []
  const hot = (s: Seg) => (SEG_OF[muscles[0]] === s ? ' hot' : muscles.slice(1).some((m) => SEG_OF[m] === s) ? ' warm' : '')
  const side = spec.view === 'side', top = spec.view === 'top'
  const far = side ? ' far' : ''
  const tf = `translate(100 ${G}) rotate(${spec.rot}) scale(${spec.z * 0.9}) translate(-100 ${-G})`

  return (
    <div
      className={`demo fig ${small ? 'sm' : ''}`} role="img" aria-label={`${name}: ${cue}`}
      onClick={small ? undefined : () => { haptic(); if (reduce) setStill((s) => s + 1); else setPaused((p) => !p) }}
    >
      <svg viewBox="0 0 200 150" aria-hidden="true">
        {!top && <line className="fg-ground" x1={-40} y1={G + 2.5} x2={240} y2={G + 2.5} transform={spec.rot ? `rotate(${spec.rot} 100 ${G})` : undefined} />}
        <g transform={tf}>
          {drawProps(spec, j, pos.phase, false)}
          {!top && L(j.h2, j.kn2, 'fg-limb' + far + hot('thigh'), 'th2')}
          {!top && L(j.kn2, j.an2, 'fg-limb' + far + hot('shin'), 'sh2')}
          {!top && L(j.an2, j.toe2, 'fg-foot' + far, 'ft2')}
          {side && L(j.s2, j.el2, 'fg-limb far' + hot('uarm'), 'ua2')}
          {side && L(j.el2, j.wr2, 'fg-limb far' + hot('farm'), 'fa2')}
          {top
            ? L(j.s2, j.s1, 'fg-torso' + hot('torso'), 'tor', 13)
            : <path className={'fg-torso' + hot('torso')} d={`M${j.hip[0]} ${j.hip[1]} Q${j.spine[0]} ${j.spine[1]} ${j.sh[0]} ${j.sh[1]}`} strokeWidth={side ? undefined : 15} />}
          {!side && !top && L(j.s2, j.s1, 'fg-torso' + hot('torso'), 'shl', 8)}
          {!top && L(j.h1, j.kn, 'fg-limb' + hot('thigh'), 'th')}
          {!top && L(j.kn, j.an, 'fg-limb' + hot('shin'), 'sh')}
          {!top && L(j.an, j.toe, 'fg-foot', 'ft')}
          {!side && L(j.s2, j.el2, 'fg-limb' + hot('uarm'), 'ua2f')}
          {!side && L(j.el2, j.wr2, 'fg-limb' + hot('farm'), 'fa2f')}
          <circle className="fg-head" cx={j.head[0]} cy={j.head[1]} r={top ? 10 : 8} />
          {L(j.s1, j.el, 'fg-limb' + hot('uarm'), 'ua')}
          {L(j.el, j.wr, 'fg-limb' + hot('farm'), 'fa')}
          {drawProps(spec, j, pos.phase, true)}
        </g>
      </svg>
      {!small && (
        <>
          <span className="demo-tag">{top ? 'From above' : spec.view === 'front' ? 'Front' : 'Side'}</span>
          <span className="fig-cue">{cue}</span>
          <span className="demo-bar" aria-hidden="true"><i style={{ width: `${Math.round((tm.mode === 'cycle' ? pos.phase : pos.phase < 0.5 ? pos.phase * 2 : (1 - pos.phase) * 2) * 100)}%` }} /></span>
          {paused && <span className="demo-pause" aria-hidden="true">▶</span>}
        </>
      )}
    </div>
  )
}

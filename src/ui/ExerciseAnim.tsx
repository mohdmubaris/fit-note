import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { animFor } from '../db/seed/exerciseAnim'
import { SEED_EXERCISES } from '../db/seed/exercises'
import { at, mix, resolve } from '../logic/figure'
import { FigureSvg } from './FigureSvg'
import { haptic } from './motion'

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
  const top = spec.view === 'top'

  return (
    <div
      className={`demo fig ${small ? 'sm' : ''}`} role="img" aria-label={`${name}: ${cue}`}
      onClick={small ? undefined : () => { haptic(); if (reduce) setStill((s) => s + 1); else setPaused((p) => !p) }}
    >
      <FigureSvg spec={spec} j={j} muscles={muscles} phase={pos.phase} />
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

/**
 * The exercise's icon: the person in the exercise's key position, zoomed in, with the working
 * muscle marked. Custom exercises (no drawing) keep their emoji.
 */
export function ExerciseIcon({ id, emoji, size = 40 }: { id: number; emoji: string; size?: number }) {
  const spec = animFor(id)
  if (!spec) return <span className="ex-ico emoji" style={{ width: size, height: size, fontSize: size * 0.56 }} aria-hidden="true">{emoji}</span>
  const k = spec.frames.length > 2 ? Math.floor(spec.frames.length / 2) : spec.frames.length - 1
  const j = resolve(spec.frames[k], spec.view)
  return (
    <span className="ex-ico" style={{ width: size, height: size }} aria-hidden="true">
      <FigureSvg spec={spec} j={j} muscles={SEED_EXERCISES[id - 1]?.muscles ?? []} icon />
    </span>
  )
}

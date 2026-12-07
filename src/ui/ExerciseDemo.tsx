import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { EXERCISE_HOWTO, hasMedia, mediaFrame } from '../db/seed/exerciseMedia'
import { animFor, hasAnim } from '../db/seed/exerciseAnim'
import { setSetting, useSettings } from '../state/settings'
import { Segmented } from './basics'
import { ExerciseAnim, ExerciseIcon } from './ExerciseAnim'
import { Sheet } from './Sheet'
import { haptic, spring } from './motion'

/**
 * Looping demo of an exercise: the start and end position cross-fade back and forth.
 * Tap to pause. With "reduce motion" on it stays still and a tap switches position.
 */
export function ExerciseDemo({ id, name, small }: { id: number; name: string; small?: boolean }) {
  const reduce = useReducedMotion()
  const [end, setEnd] = useState(false)
  const [paused, setPaused] = useState(false)
  const moving = !reduce && !paused

  useEffect(() => {
    if (!moving) return
    const t = setInterval(() => setEnd((e) => !e), 1150)
    return () => clearInterval(t)
  }, [moving])

  if (!hasMedia(id)) return null
  return (
    <div
      className={`demo ${small ? 'sm' : ''}`} role="img" aria-label={`${name}: ${end ? 'end' : 'start'} position`}
      onClick={small ? undefined : () => { haptic(); if (reduce) setEnd((e) => !e); else setPaused((p) => !p) }}
    >
      <img src={mediaFrame(id, 0)} alt="" loading={small ? 'eager' : 'lazy'} decoding="async" />
      <motion.img
        src={mediaFrame(id, 1)} alt="" loading={small ? 'eager' : 'lazy'} decoding="async"
        initial={false} animate={{ opacity: end ? 1 : 0 }} transition={{ duration: reduce ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] }}
      />
      {!small && (
        <>
          <span className="demo-tag">{end ? 'End' : 'Start'}</span>
          <span className="demo-bar" aria-hidden="true"><motion.i animate={{ width: end ? '100%' : '0%' }} transition={{ duration: moving ? 1.15 : 0.2, ease: 'linear' }} /></span>
          {paused && <span className="demo-pause" aria-hidden="true">▶</span>}
        </>
      )}
    </div>
  )
}

/** Is there anything to show for this exercise (photos or the drawn animation)? */
export const hasDemo = (id: number): boolean => hasMedia(id) || hasAnim(id)

/**
 * The exercise demo in the style the person picked: real photos or the drawn animation.
 * Falls back to whichever exists. The full-size one carries the Photos / Animation switch.
 */
export function ExerciseVisual({ id, name, small }: { id: number; name: string; small?: boolean }) {
  const pref = useSettings()?.demoStyle ?? 'photo'
  const photo = hasMedia(id), anim = hasAnim(id)
  if (!photo && !anim) return null
  const style = pref === 'anim' ? (anim ? 'anim' : 'photo') : photo ? 'photo' : 'anim'
  const view = style === 'anim' ? <ExerciseAnim id={id} name={name} small={small} /> : <ExerciseDemo id={id} name={name} small={small} />
  if (small) return view
  return (
    <>
      {photo && anim && (
        <div className="demo-switch">
          <Segmented label="Demo style" value={style} onChange={(v) => void setSetting('demoStyle', v)} options={[{ id: 'photo', label: 'Photos' }, { id: 'anim', label: 'Animation' }]} />
        </div>
      )}
      {view}
      <p className="sub" style={{ textAlign: 'center', margin: '8px 0 4px', fontSize: 12.5 }}>
        {style === 'anim' ? 'The working muscle is in colour. Tap to pause.' : 'Tap the picture to pause'}
      </p>
    </>
  )
}

/** Short written steps for an exercise: the full how-to when there is one, else the animation's cues. */
export function HowTo({ id }: { id: number }) {
  const steps = EXERCISE_HOWTO[id] ?? [...new Set(animFor(id)?.cues ?? [])]
  if (!steps?.length) return null
  return (
    <ol className="howto">
      {steps.map((s, i) => (
        <motion.li key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.05 * i }}>{s}</motion.li>
      ))}
    </ol>
  )
}

/** The exercise's icon in a list or card: a small moving demo when there is one, else the emoji. Tap for the full demo. */
export function ExerciseThumb({ id, name, emoji }: { id: number; name: string; emoji: string }) {
  const [open, setOpen] = useState(false)
  if (!hasDemo(id)) return <ExerciseIcon id={id} emoji={emoji} size={46} />
  return (
    <>
      <motion.button type="button" className="demo-btn" aria-label={`How to do ${name}`} whileTap={{ scale: 0.94 }} transition={spring} onClick={() => { haptic(); setOpen(true) }}>
        <ExerciseVisual id={id} name={name} small />
      </motion.button>
      <Sheet open={open} onClose={() => setOpen(false)} title={name} full>
        <ExerciseVisual id={id} name={name} />
        <HowTo id={id} />
      </Sheet>
    </>
  )
}

import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { EXERCISE_HOWTO, hasMedia, mediaFrame } from '../db/seed/exerciseMedia'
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

/** Short written steps for an exercise (empty when there are none). */
export function HowTo({ id }: { id: number }) {
  const steps = EXERCISE_HOWTO[id]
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
  if (!hasMedia(id)) return <span className="ex-emoji" aria-hidden="true">{emoji}</span>
  return (
    <>
      <motion.button type="button" className="demo-btn" aria-label={`How to do ${name}`} whileTap={{ scale: 0.94 }} transition={spring} onClick={() => { haptic(); setOpen(true) }}>
        <ExerciseDemo id={id} name={name} small />
      </motion.button>
      <Sheet open={open} onClose={() => setOpen(false)} title={name} full>
        <ExerciseDemo id={id} name={name} />
        <p className="sub" style={{ textAlign: 'center', margin: '8px 0 4px', fontSize: 12.5 }}>Tap the picture to pause</p>
        <HowTo id={id} />
      </Sheet>
    </>
  )
}

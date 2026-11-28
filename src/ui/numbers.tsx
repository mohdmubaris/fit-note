import { useEffect } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { softSpring, spring } from './motion'

/** Counts smoothly from the old value to the new one. */
export function AnimatedNumber({ value, decimals = 0, className }: { value: number; decimals?: number; className?: string }) {
  const reduce = useReducedMotion()
  const mv = useMotionValue(reduce ? value : 0)
  const text = useTransform(mv, (v) => v.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: decimals }))
  useEffect(() => {
    if (reduce) { mv.set(value); return }
    const controls = animate(mv, value, softSpring)
    return () => controls.stop()
  }, [value, reduce, mv])
  return <motion.span className={`num ${className ?? ''}`}>{text}</motion.span>
}

/** Each character rolls up when it changes — for timers, keypad display, reps. */
export function Roll({ value, className }: { value: string; className?: string }) {
  const chars = value.split('')
  return (
    <span className={`roll num ${className ?? ''}`} aria-label={value} role="text">
      {chars.map((c, i) => (
        <span key={chars.length - i} className="roll-cell" aria-hidden="true">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={c}
              style={{ display: 'inline-block' }}
              initial={{ y: '55%', opacity: 0, filter: 'blur(3px)' }}
              animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
              exit={{ y: '-55%', opacity: 0, filter: 'blur(3px)' }}
              transition={spring}
            >
              {c}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  )
}

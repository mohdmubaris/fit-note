import { motion } from 'framer-motion'
import type { Workout } from '../../db/types'
import { workoutElapsedMs } from '../../logic/workoutMath'
import { fmtDuration } from '../../logic/units'
import { nav } from '../../state/nav'
import { useNow } from '../../state/rest'
import { Roll } from '../../ui/numbers'
import { bouncy, haptic } from '../../ui/motion'

/** Floating shortcut back to the workout in progress, shown on every other tab. */
export function ActivePill({ workout }: { workout: Workout }) {
  const running = workout.clockStart != null
  const now = useNow(1000, running)
  return (
    <motion.button
      type="button" className="now-pill" aria-label={`Back to ${workout.name}`}
      initial={{ scale: 0, y: 30 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0, y: 30 }}
      whileTap={{ scale: 0.94 }} whileHover={{ scale: 1.04 }} transition={bouncy}
      onClick={() => { haptic(); nav.go('workout') }}
    >
      <motion.span aria-hidden="true" animate={running ? { rotate: [0, -12, 12, 0] } : {}} transition={{ duration: 1.6, repeat: Infinity }}>🏋️</motion.span>
      <span className="grow" style={{ textAlign: 'left', minWidth: 0 }}>
        <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{workout.name}</b>
        <small><Roll value={fmtDuration(workoutElapsedMs(workout, now) / 1000)} />{running ? '' : ' · paused'}</small>
      </span>
      <span aria-hidden="true">▸</span>
    </motion.button>
  )
}

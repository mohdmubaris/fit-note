import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { rest, softChime, useNow, useRest } from '../../state/rest'
import { fmtDuration } from '../../logic/units'
import { notifyRestDone } from '../../platform/notify'
import { Ring } from '../../ui/Ring'
import { Roll } from '../../ui/numbers'
import { toast } from '../../ui/feedback'
import { bouncy, haptic, spring } from '../../ui/motion'

/** Floating rest countdown above the tab bar; shown on every tab while resting. */
export function RestPill() {
  const r = useRest()
  const now = useNow(250, !!r)
  const left = r ? Math.max(0, r.endsAt - now) : 0
  const fired = useRef(0)

  useEffect(() => {
    if (!r || left > 0 || fired.current === r.endsAt) return
    fired.current = r.endsAt
    haptic('success')
    // The reminder system plays its own tone when it can; otherwise fall back to the built-in chime.
    void notifyRestDone().catch(() => false).then((handled) => {
      if (!handled && localStorage.getItem('fitnote.restSound') !== '0') softChime()
    })
    toast('💪', 'Rest done — go!')
    rest.stop()
  }, [r, left])

  return (
    <AnimatePresence>
      {r && left > 0 && (
        <motion.div
          className="rest-pill glass-strong" role="timer" aria-label={`Rest ${fmtDuration(left / 1000)}`}
          initial={{ y: 90, opacity: 0, scale: 0.9 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 90, opacity: 0, scale: 0.9 }}
          transition={bouncy}
        >
          <Ring value={left / (r.total * 1000)} color="var(--teal)" size={48} stroke={5}>
            <span aria-hidden="true" style={{ fontSize: 18 }}>😮‍💨</span>
          </Ring>
          <div className="grow">
            <div className="rest-time"><Roll value={fmtDuration(Math.ceil(left / 1000))} /></div>
            <div className="sub" style={{ fontSize: 12 }}>Rest — breathe</div>
          </div>
          <motion.button type="button" className="pill-btn" whileTap={{ scale: 0.9 }} transition={spring} aria-label="15 seconds less" onClick={() => { haptic(); rest.add(-15) }}>−15</motion.button>
          <motion.button type="button" className="pill-btn" whileTap={{ scale: 0.9 }} transition={spring} aria-label="15 seconds more" onClick={() => { haptic(); rest.add(15) }}>+15</motion.button>
          <motion.button type="button" className="pill-btn skip" whileTap={{ scale: 0.9 }} transition={spring} onClick={() => { haptic(); rest.stop() }}>Skip</motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

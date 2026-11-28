import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { bouncy, haptic } from './motion'

// ---------- tiny store ----------
interface State { toast: { id: number; emoji: string; text: string } | null; burst: number }
let state: State = { toast: null, burst: 0 }
const subs = new Set<() => void>()
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; subs.forEach((f) => f()) }
const useStore = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb) }, () => state)

let toastTimer: ReturnType<typeof setTimeout> | undefined

/** Top pill: emoji + short text, hides after 2.5 s. */
export function toast(emoji: string, text: string): void {
  clearTimeout(toastTimer)
  set({ toast: { id: Date.now(), emoji, text } })
  toastTimer = setTimeout(() => set({ toast: null }), 2500)
}

/** Confetti burst for PRs, finished workouts and goals. Never blocks. */
export function celebrate(): void {
  haptic('success')
  set({ burst: state.burst + 1 })
}

export function ToastHost() {
  const { toast: t } = useStore()
  return (
    <div className="toast-pos" aria-live="polite">
      <AnimatePresence mode="wait">
        {t && (
          <motion.div
            key={t.id} className="toast glass-strong"
            initial={{ y: -70, opacity: 0, scale: 0.85 }} animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: -50, opacity: 0, scale: 0.9 }} transition={bouncy}
          >
            <motion.span
              aria-hidden="true" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }}
              transition={{ ...bouncy, delay: 0.08 }}
            >
              {t.emoji}
            </motion.span>
            {t.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const COLORS = ['var(--red)', 'var(--orange)', 'var(--yellow)', 'var(--green)', 'var(--teal)', 'var(--blue)', 'var(--purple)', 'var(--pink)']

export function ConfettiHost() {
  const { burst } = useStore()
  const reduce = useReducedMotion()
  const bits = useMemo(
    () => Array.from({ length: 36 }, (_, i) => {
      const angle = (i / 36) * Math.PI * 2 + Math.random() * 0.4
      const dist = 120 + Math.random() * 220
      return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist - 60, r: Math.random() * 540 - 270, c: COLORS[i % COLORS.length], d: Math.random() * 0.12 }
    }),
    // new random spread for each burst
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [burst],
  )
  useEffect(() => {
    if (!burst) return
    const t = setTimeout(() => set({ burst: 0 }), 1300)
    return () => clearTimeout(t)
  }, [burst])

  if (!burst || reduce) return null
  return (
    <div className="confetti" aria-hidden="true" key={burst}>
      {bits.map((b, i) => (
        <motion.i
          key={i} style={{ background: b.c }}
          initial={{ x: 0, y: 0, scale: 0, rotate: 0, opacity: 1 }}
          animate={{ x: b.x, y: [0, b.y, b.y + 260], scale: [0, 1, 0.8], rotate: b.r, opacity: [1, 1, 0] }}
          transition={{ duration: 1.15, delay: b.d, ease: [0.22, 1, 0.36, 1] }}
        />
      ))}
    </div>
  )
}

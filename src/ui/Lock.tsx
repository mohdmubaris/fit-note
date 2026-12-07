import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { checkPin, type PinRecord } from '../logic/pin'
import { Icon } from './Icon'
import { haptic, spring } from './motion'

/** 4-digit entry with dots; shakes when `error` changes to a new value. */
export function PinPad({ title, sub, error, onDone }: { title: string; sub?: string; error?: number; onDone: (pin: string) => void }) {
  const [pin, setPin] = useState('')

  useEffect(() => { setPin('') }, [error, title])

  const press = (d: string) => {
    haptic()
    if (d === 'back') { setPin((p) => p.slice(0, -1)); return }
    setPin((p) => {
      if (p.length >= 4) return p
      const next = p + d
      if (next.length === 4) setTimeout(() => onDone(next), 120)
      return next
    })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('back')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <>
      <div style={{ textAlign: 'center' }}>
        <h2 className="title">{title}</h2>
        {sub && <p className="sub" style={{ marginTop: 4 }}>{sub}</p>}
      </div>
      <motion.div
        key={error ?? 0} className="pin-dots" role="status" aria-label={`${pin.length} of 4 digits entered`}
        animate={error ? { x: [0, -12, 12, -8, 8, 0] } : {}} transition={{ duration: 0.4 }}
      >
        {[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}
      </motion.div>
      <div className="pinpad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <motion.button key={d} type="button" whileTap={{ scale: 0.88 }} transition={spring} onClick={() => press(d)}>{d}</motion.button>
        ))}
        <span />
        <motion.button type="button" whileTap={{ scale: 0.88 }} transition={spring} onClick={() => press('0')}>0</motion.button>
        <motion.button type="button" className="ghost" aria-label="Delete" whileTap={{ scale: 0.88 }} transition={spring} onClick={() => press('back')}><Icon name="backspace" size={26} /></motion.button>
      </div>
    </>
  )
}

/** Covers the app until the PIN is entered; locks again when the app goes to the background. */
export function LockGate({ pin }: { pin: PinRecord | null }) {
  const [unlocked, setUnlocked] = useState(false)
  const [error, setError] = useState(0)

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') setUnlocked(false) }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])

  return (
    <AnimatePresence>
      {pin && !unlocked && (
        <motion.div className="lock" role="dialog" aria-modal="true" aria-label="App locked" initial={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.04 }} transition={{ duration: 0.25 }}>
          <img src="./icon.svg" alt="" width={64} height={64} style={{ borderRadius: 16 }} />
          <PinPad
            title="Enter PIN" sub={error ? 'Not quite — try again' : 'Fit Note is locked'} error={error}
            onDone={(p) => void checkPin(p, pin).then((ok) => { if (ok) { haptic('success'); setUnlocked(true); setError(0) } else setError((e) => e + 1) })}
          />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

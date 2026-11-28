import type { Variants } from 'framer-motion'

// DESIGN.md §5
export const spring = { type: 'spring', stiffness: 420, damping: 36 } as const
export const softSpring = { type: 'spring', stiffness: 260, damping: 30 } as const
export const bouncy = { type: 'spring', stiffness: 520, damping: 22 } as const

export const staggerParent: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.045, delayChildren: 0.03 } },
}

export const riseItem: Variants = {
  hidden: { opacity: 0, y: 16, scale: 0.98 },
  show: { opacity: 1, y: 0, scale: 1, transition: softSpring },
}

export const popItem: Variants = {
  hidden: { opacity: 0, scale: 0.8 },
  show: { opacity: 1, scale: 1, transition: bouncy },
}

type HapticKind = 'tick' | 'success'
let nativeHaptic: ((kind: HapticKind) => void) | null = null
/** Lets the phone apps use real haptics instead of navigator.vibrate. */
export function setHapticImpl(fn: (kind: HapticKind) => void): void { nativeHaptic = fn }

export function haptic(kind: HapticKind = 'tick'): void {
  try {
    if (localStorage.getItem('fitnote.haptics') === '0') return
    if (nativeHaptic) { nativeHaptic(kind); return }
    navigator.vibrate?.(kind === 'success' ? [12, 40, 18] : 10)
  } catch { /* not supported */ }
}

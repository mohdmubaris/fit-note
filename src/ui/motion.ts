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

export function haptic(kind: 'tick' | 'success' = 'tick'): void {
  try {
    if (localStorage.getItem('fitnote.haptics') === '0') return
    navigator.vibrate?.(kind === 'success' ? [12, 40, 18] : 10)
  } catch { /* not supported */ }
}

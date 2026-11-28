import type { ReactNode } from 'react'
import { motion } from 'framer-motion'

/** Circular progress with round caps; animates with a spring. */
export function Ring({ value, size = 64, stroke = 8, color, children, label }: {
  /** 0..1 (values above 1 show a full ring) */
  value: number
  size?: number
  stroke?: number
  color: string
  children?: ReactNode
  label?: string
}) {
  const r = (size - stroke) / 2
  const p = Math.max(0, Math.min(1, value))
  return (
    <div
      className="ring" style={{ width: size, height: size }}
      role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeOpacity={0.18} strokeWidth={stroke} />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: p, opacity: p > 0 ? 1 : 0 }}
          transition={{ pathLength: { type: 'spring', stiffness: 60, damping: 16, delay: 0.15 }, opacity: { duration: 0.2 } }}
          style={{ filter: `drop-shadow(0 0 6px color-mix(in srgb, ${color} 55%, transparent))` }}
        />
      </svg>
      {children && <div className="ring-center">{children}</div>}
    </div>
  )
}

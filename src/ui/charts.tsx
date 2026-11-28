import { useId, type CSSProperties } from 'react'
import { motion } from 'framer-motion'
import { softSpring } from './motion'

/** Vertical bars that grow in one after another; the last bar is highlighted. */
export function Bars({ data, color = 'var(--purple)', height = 120, format }: {
  data: { label: string; value: number }[]
  color?: string
  height?: number
  format?: (v: number) => string
}) {
  const max = Math.max(...data.map((d) => d.value), 1)
  return (
    <div className="bars" style={{ height, '--bar': color } as CSSProperties} role="img" aria-label={data.map((d) => `${d.label}: ${format ? format(d.value) : d.value}`).join(', ')}>
      {data.map((d, i) => (
        <div key={i} className={`bar-col ${i === data.length - 1 ? 'cur' : ''}`}>
          <div className="bar-track">
            <motion.i
              initial={{ height: '0%' }} animate={{ height: `${d.value > 0 ? Math.max(6, (d.value / max) * 100) : 2}%` }}
              transition={{ ...softSpring, delay: i * 0.04 }} style={{ opacity: d.value > 0 ? undefined : 0.35 }}
            />
          </div>
          <span>{d.label}</span>
        </div>
      ))}
    </div>
  )
}

/** Smooth line with a soft fill; draws itself in. */
export function LineChart({ points, color = 'var(--blue)', height = 120, label }: { points: number[]; color?: string; height?: number; label: string }) {
  const id = useId()
  if (points.length < 2) return null
  const max = Math.max(...points)
  const min = Math.min(...points)
  const W = 300
  const H = 100
  const xy = points.map((v, i): [number, number] => [(i * W) / (points.length - 1), H - 8 - ((v - min) / (max - min || 1)) * (H - 20)])
  const d = xy.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
  const last = xy[xy.length - 1]
  return (
    <div className="line-chart" style={{ height }} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.35" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <motion.path d={`${d} L${W} ${H} L0 ${H}Z`} fill={`url(#${id})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.3 }} />
        <motion.path
          d={d} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <motion.i
        className="line-dot" style={{ left: `${(last[0] / W) * 100}%`, top: `${(last[1] / H) * 100}%`, background: color }}
        initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ ...softSpring, delay: 0.8 }}
      />
    </div>
  )
}

export function HBar({ label, pct, color = 'var(--green)', note }: { label: string; pct: number; color?: string; note: string }) {
  return (
    <div className="hbar">
      <span>{label}</span>
      <div className="prog"><motion.i style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${Math.max(2, Math.min(100, pct))}%` }} transition={softSpring} /></div>
      <em style={{ color }}>{note}</em>
    </div>
  )
}

/** Workout calendar: columns are weeks, rows Monday..Sunday. */
export function HeatMap({ weeks, today }: { weeks: { key: string; count: number; future: boolean }[][]; today: string }) {
  return (
    <div className="heat" style={{ gridTemplateColumns: `repeat(${weeks.length}, 1fr)` }} role="img" aria-label="Workout calendar">
      {weeks.map((w, wi) =>
        w.map((d, di) => (
          <motion.i
            key={d.key} className={`${d.count ? 'on' : ''} ${d.key === today ? 'today' : ''}`}
            style={{ gridColumn: wi + 1, gridRow: di + 1, opacity: d.future ? 0.25 : 1 }}
            initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ ...softSpring, delay: wi * 0.02 }}
          />
        )))}
    </div>
  )
}

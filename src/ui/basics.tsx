import { useId, type CSSProperties, type ReactNode } from 'react'
import { motion, type HTMLMotionProps } from 'framer-motion'
import { Icon } from './Icon'
import { bouncy, haptic, riseItem, spring, staggerParent } from './motion'

const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ')
const tint = (color?: string): CSSProperties | undefined => (color ? ({ '--c': color } as CSSProperties) : undefined)

/** Children marked with <Rise> fade + rise in, one after another. */
export function Stagger({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <motion.div className={className} variants={staggerParent} initial="hidden" animate="show">
      {children}
    </motion.div>
  )
}

export function Rise({ className, children, ...rest }: HTMLMotionProps<'div'>) {
  return <motion.div className={className} variants={riseItem} {...rest}>{children}</motion.div>
}

interface CardProps extends HTMLMotionProps<'div'> { glassy?: boolean; hero?: boolean }
export function Card({ glassy, hero, className, onClick, children, ...rest }: CardProps) {
  return (
    <motion.div
      className={cx('card', glassy && 'glassy', hero && 'hero', onClick && 'tap', className)}
      variants={riseItem}
      whileTap={onClick ? { scale: 0.96 } : undefined}
      whileHover={onClick ? { y: -2 } : undefined}
      transition={spring}
      onClick={onClick}
      {...rest}
    >
      {children}
    </motion.div>
  )
}

interface BtnProps extends HTMLMotionProps<'button'> {
  variant?: 'default' | 'primary' | 'green' | 'danger'
  sm?: boolean
  block?: boolean
}
export function Btn({ variant = 'default', sm, block, className, children, onClick, ...rest }: BtnProps) {
  return (
    <motion.button
      type="button"
      className={cx('btn', variant !== 'default' && variant, sm && 'sm', block && 'block', className)}
      whileTap={{ scale: 0.97 }}
      whileHover={{ scale: 1.015 }}
      transition={spring}
      onClick={(e) => { haptic(); onClick?.(e) }}
      {...rest}
    >
      {children}
    </motion.button>
  )
}

export function IconBtn({ label, badge, children, onClick, ...rest }: HTMLMotionProps<'button'> & { label: string; badge?: number; children: ReactNode }) {
  return (
    <motion.button
      type="button" className="icon-btn" aria-label={label}
      whileTap={{ scale: 0.9 }} whileHover={{ scale: 1.06 }} transition={spring}
      onClick={(e) => { haptic(); onClick?.(e) }}
      {...rest}
    >
      {children}
      {badge ? <motion.span className="badge" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={bouncy}>{badge}</motion.span> : null}
    </motion.button>
  )
}

export function Chip({ on, color, children, onClick, ...rest }: HTMLMotionProps<'button'> & { on?: boolean; color?: string }) {
  return (
    <motion.button
      type="button" className={cx('chip', on && 'on')} style={tint(color)} aria-pressed={on}
      whileTap={{ scale: 0.95 }} transition={spring}
      onClick={(e) => { haptic(); onClick?.(e) }}
      {...rest}
    >
      {children}
    </motion.button>
  )
}

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: { id: T; label: string }[]
  value: T
  onChange: (id: T) => void
  label: string
}) {
  const id = useId()
  return (
    <div className="seg" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id} type="button" role="tab" aria-selected={o.id === value}
          className={o.id === value ? 'on' : undefined}
          onClick={() => { haptic(); onChange(o.id) }}
        >
          {o.id === value && <motion.span className="seg-thumb" layoutId={`seg-${id}`} transition={spring} />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label}
      className={cx('toggle', on && 'on')}
      onClick={(e) => { e.stopPropagation(); haptic(); onChange(!on) }}
    >
      <motion.i layout transition={spring} />
    </button>
  )
}

export function List({ children, className }: { children: ReactNode; className?: string }) {
  return <motion.div className={cx('list', className)} variants={riseItem}>{children}</motion.div>
}

interface RowProps {
  icon?: ReactNode
  color?: string
  emoji?: string
  title: ReactNode
  sub?: ReactNode
  end?: ReactNode
  chevron?: boolean
  onClick?: () => void
}
export function Row({ icon, color, emoji, title, sub, end, chevron, onClick }: RowProps) {
  const body = (
    <>
      {icon && <span className="row-icon" style={tint(color)}>{icon}</span>}
      {emoji && <span className="row-emoji" aria-hidden="true">{emoji}</span>}
      <span className="grow">
        <span className="row-title" style={{ display: 'block' }}>{title}</span>
        {sub && <span className="row-sub" style={{ display: 'block' }}>{sub}</span>}
      </span>
      {(end || chevron) && (
        <span className="row-end">
          {end}
          {chevron && <span className="chev"><Icon name="chevron" size={16} stroke={2.4} /></span>}
        </span>
      )}
    </>
  )
  const cls = cx('row', !icon && !emoji && 'noicon')
  return onClick
    ? <button type="button" className={cls} onClick={() => { haptic(); onClick() }}>{body}</button>
    : <div className={cls}>{body}</div>
}

export function SectionTitle({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <motion.div className="sec-title" variants={riseItem}>
      <h2>{children}</h2>
      {action && <button type="button" onClick={onAction}>{action}</button>}
    </motion.div>
  )
}

export function Label({ children }: { children: ReactNode }) {
  return <motion.div className="label" variants={riseItem}>{children}</motion.div>
}

export function Empty({ emoji, title, text, action, onAction }: { emoji: string; title: string; text: string; action?: string; onAction?: () => void }) {
  return (
    <motion.div className="empty" variants={staggerParent} initial="hidden" animate="show">
      <motion.div
        className="empty-emoji" aria-hidden="true"
        variants={{ hidden: { opacity: 0, scale: 0.4, rotate: -20 }, show: { opacity: 1, scale: 1, rotate: 0, transition: bouncy } }}
      >
        <motion.span
          style={{ display: 'inline-block' }}
          animate={{ y: [0, -7, 0] }} transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
        >
          {emoji}
        </motion.span>
      </motion.div>
      <motion.h2 className="title" variants={riseItem}>{title}</motion.h2>
      <motion.p variants={riseItem}>{text}</motion.p>
      {action && <motion.div variants={riseItem}><Btn variant="primary" onClick={onAction}>{action}</Btn></motion.div>}
    </motion.div>
  )
}

export function Skeleton({ h = 20, w = '100%', r = 12 }: { h?: number; w?: number | string; r?: number }) {
  return <div className="skel" style={{ height: h, width: w, borderRadius: r }} aria-hidden="true" />
}

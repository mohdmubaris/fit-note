import { useEffect, useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { Roll } from './numbers'
import { haptic, spring } from './motion'

/** Pure key handling so it can be unit-tested. */
export function pressKey(current: string, key: string, decimals: number, maxLen = 7): string {
  if (key === 'back') return current.slice(0, -1)
  if (key === 'clear') return ''
  if (key === '.') {
    if (decimals === 0 || current.includes('.')) return current
    return current === '' ? '0.' : current + '.'
  }
  if (current.length >= maxLen) return current
  const dot = current.indexOf('.')
  if (dot >= 0 && current.length - dot - 1 >= decimals) return current
  if (current === '0') return key
  return current + key
}

interface KeypadSheetProps {
  open: boolean
  onClose: () => void
  title: string
  unit: string
  /** Shown first; typing replaces it (last time's value). */
  initial?: number
  decimals?: number
  /** Quick-add buttons above the keys. */
  presets?: { label: string; value: number }[]
  hint?: ReactNode
  onSubmit: (value: number) => void
}

export function KeypadSheet({ open, onClose, title, unit, initial, decimals = 1, presets, hint, onSubmit }: KeypadSheetProps) {
  const [text, setText] = useState('')
  const [fresh, setFresh] = useState(true)

  useEffect(() => {
    if (open) { setText(initial != null ? String(initial) : ''); setFresh(true) }
  }, [open, initial])

  const press = (key: string) => {
    haptic()
    setText((t) => pressKey(fresh && key !== 'back' ? '' : t, key, decimals))
    setFresh(false)
  }
  const value = Number(text)
  const valid = text !== '' && Number.isFinite(value) && value > 0
  const submit = () => {
    if (!valid) return
    haptic('success')
    onSubmit(value)
    onClose()
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key)
      else if (e.key === '.' || e.key === ',') press('.')
      else if (e.key === 'Backspace') press('back')
      else if (e.key === 'Enter') submit()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const key = (k: string, label?: ReactNode, cls = '', aria?: string) => (
    <motion.button
      key={k} type="button" className={`key ${cls}`} aria-label={aria}
      whileTap={{ scale: 0.9, backgroundColor: 'var(--card-3)' }} transition={spring}
      onClick={() => press(k)}
    >
      {label ?? k}
    </motion.button>
  )

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="kp-display">
        <div className="hero-num" style={{ opacity: fresh && text ? 0.45 : 1, transition: 'opacity .2s' }}>
          <Roll value={text || '0'} />
          <span className="kp-unit">{unit}</span>
        </div>
        {hint && <div className="sub" style={{ marginTop: 6 }}>{hint}</div>}
      </div>
      {presets && (
        <div className="chips wrap" style={{ justifyContent: 'center', marginBottom: 14 }}>
          {presets.map((p) => (
            <motion.button
              key={p.label} type="button" className="chip" whileTap={{ scale: 0.95 }} transition={spring}
              onClick={() => { haptic('success'); onSubmit(p.value); onClose() }}
            >
              {p.label}
            </motion.button>
          ))}
        </div>
      )}
      <div className="keypad">
        {key('1')}{key('2')}{key('3')}
        {key('back', <Icon name="backspace" size={26} />, 'fn', 'Delete')}
        {key('4')}{key('5')}{key('6')}
        {key('clear', 'C', 'fn', 'Clear')}
        {key('7')}{key('8')}{key('9')}
        <motion.button
          type="button" className="key ok" aria-label="Save" disabled={!valid}
          style={{ opacity: valid ? 1 : 0.4 }}
          whileTap={{ scale: 0.94 }} transition={spring} onClick={submit}
        >
          <Icon name="check" size={30} stroke={2.6} />
        </motion.button>
        <motion.button
          type="button" className="key" style={{ gridColumn: 'span 2' }}
          whileTap={{ scale: 0.94, backgroundColor: 'var(--card-3)' }} transition={spring} onClick={() => press('0')}
        >
          0
        </motion.button>
        {decimals > 0 ? key('.') : <span />}
      </div>
    </Sheet>
  )
}

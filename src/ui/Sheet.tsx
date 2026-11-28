import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useDragControls } from 'framer-motion'
import { Icon } from './Icon'
import { Btn } from './basics'
import { softSpring, spring, staggerParent } from './motion'

const desktopQuery = typeof matchMedia === 'function' ? matchMedia('(min-width: 1024px)') : null
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (cb) => { desktopQuery?.addEventListener('change', cb); return () => desktopQuery?.removeEventListener('change', cb) },
    () => desktopQuery?.matches ?? false,
  )
}

interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  full?: boolean
  children: ReactNode
}

/** Bottom sheet on phones (drag down to close), centred modal on desktop. Esc closes. */
export function Sheet({ open, onClose, title, full, children }: SheetProps) {
  const desktop = useIsDesktop()
  const drag = useDragControls()
  const titleId = useId()
  const sheetRef = useRef<HTMLDivElement>(null)

  // Move focus into the sheet while it's open and give it back afterwards.
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    const raf = requestAnimationFrame(() => sheetRef.current?.focus({ preventScroll: true }))
    return () => { cancelAnimationFrame(raf); before?.focus?.({ preventScroll: true }) }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="bd" className="backdrop" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
          />
          <div key="pos" className="sheet-pos">
            <motion.div
              className={`sheet glass-strong ${full ? 'full' : ''}`}
              ref={sheetRef} tabIndex={-1} style={{ outline: 'none' }}
              role="dialog" aria-modal="true" aria-labelledby={titleId}
              initial={desktop ? { opacity: 0, scale: 0.92, y: 20 } : { y: '100%' }}
              animate={desktop ? { opacity: 1, scale: 1, y: 0 } : { y: 0 }}
              exit={desktop ? { opacity: 0, scale: 0.94, y: 10 } : { y: '100%' }}
              transition={desktop ? spring : softSpring}
              drag={desktop ? false : 'y'} dragControls={drag} dragListener={false}
              dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, info) => { if (info.offset.y > 110 || info.velocity.y > 600) onClose() }}
            >
              <div onPointerDown={(e) => drag.start(e)} style={{ touchAction: 'none', cursor: desktop ? undefined : 'grab' }}>
                <div className="grabber" />
                <div className="sheet-head">
                  <h3 id={titleId}>{title}</h3>
                  <motion.button
                    type="button" className="sheet-x" aria-label="Close" onClick={onClose}
                    onPointerDown={(e) => e.stopPropagation()}
                    whileTap={{ scale: 0.9 }} whileHover={{ rotate: 90 }} transition={spring}
                  >
                    <Icon name="x" size={16} stroke={2.6} />
                  </motion.button>
                </div>
              </div>
              <motion.div className="sheet-body" variants={staggerParent} initial="hidden" animate="show">
                {children}
              </motion.div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export function Confirm({ open, onClose, title, text, action, onConfirm }: {
  open: boolean
  onClose: () => void
  title: string
  text: string
  action: string
  onConfirm: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <p className="sub" style={{ textAlign: 'center', padding: '4px 12px 18px', fontSize: 15 }}>{text}</p>
      <div className="stack" style={{ gap: 10 }}>
        <Btn variant="danger" block onClick={() => { onConfirm(); onClose() }}>{action}</Btn>
        <Btn block onClick={onClose}>Cancel</Btn>
      </div>
    </Sheet>
  )
}

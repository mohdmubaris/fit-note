import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Icon } from './Icon'
import { IconBtn } from './basics'
import { softSpring, spring, staggerParent } from './motion'
import { nav } from '../state/nav'

interface ScreenProps {
  title: string
  /** Pushed screens get a back button and a small centred title. */
  pushed?: boolean
  left?: ReactNode
  right?: ReactNode
  children: ReactNode
}

export function Screen({ title, pushed, left, right, children }: ScreenProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(false)

  return (
    <div
      ref={ref} className="screen"
      onScroll={(e) => {
        const s = e.currentTarget.scrollTop > (pushed ? 6 : 34)
        if (s !== scrolled) setScrolled(s)
      }}
    >
      <header className="header" style={{ '--hdr-o': scrolled ? 1 : 0 } as CSSProperties}>
        <div className="header-side">
          {pushed && (
            <IconBtn label="Back" onClick={() => nav.pop()}>
              <Icon name="back" size={20} stroke={2.4} />
            </IconBtn>
          )}
          {left}
        </div>
        <AnimatePresence>
          {(pushed || scrolled) && (
            <motion.div
              className="header-title"
              initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring}
            >
              {title}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="header-side end">{right}</div>
      </header>
      <motion.div className="screen-inner" variants={staggerParent} initial="hidden" animate="show">
        {!pushed && (
          <motion.h1
            className="large-title"
            variants={{ hidden: { opacity: 0, x: -18 }, show: { opacity: 1, x: 0, transition: softSpring } }}
          >
            {title}
          </motion.h1>
        )}
        {children}
      </motion.div>
    </div>
  )
}

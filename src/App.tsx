import { useEffect } from 'react'
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'framer-motion'
import { applyLook, useSettings } from './state/settings'
import { nav, useNav, type Tab } from './state/nav'
import { Icon, type IconName } from './ui/Icon'
import { Btn } from './ui/basics'
import { ConfettiHost, ToastHost } from './ui/feedback'
import { bouncy, haptic, softSpring, spring } from './ui/motion'
import { Today } from './screens/Today'
import { Plans } from './screens/Plans'
import { More } from './screens/More'
import { Progress } from './screens/Progress'
import { Workout } from './screens/workout/Workout'
import { Onboarding } from './screens/Onboarding'
import { LockGate } from './ui/Lock'
import { initBridge } from './platform/bridge'
import { Bubble } from './screens/Devices'
import { RestPill } from './screens/workout/RestPill'
import { ActivePill } from './screens/workout/ActivePill'
import { activeWorkout } from './db/workouts'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRest } from './state/rest'
import { accountRequired, useUser } from './sync/auth'
import { GateLoading, SignInGate } from './screens/SignInGate'

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'workout', label: 'Workout', icon: 'dumbbell' },
  { id: 'progress', label: 'Progress', icon: 'chart' },
  { id: 'plans', label: 'Plans', icon: 'plans' },
  { id: 'more', label: 'More', icon: 'more' },
]

const SCREENS: Record<Tab, () => React.JSX.Element> = { today: Today, workout: Workout, progress: Progress, plans: Plans, more: More }

const IS_BUBBLE = typeof location !== 'undefined' && location.hash === '#bubble'

export function App() {
  const s = useSettings()
  const { tab, stack } = useNav()
  const pushed = stack.length > 0
  const resting = !!useRest()
  const active = useLiveQuery(() => activeWorkout().then((w) => w ?? null), [])
  const user = useUser()
  // Fit Note needs an account: nothing opens until someone is signed in
  const gate = !IS_BUBBLE && accountRequired() ? (user === undefined ? 'loading' : user === null ? 'signin' : null) : null

  useEffect(() => {
    if (!s) return
    applyLook(s)
    try {
      localStorage.setItem('fitnote.haptics', s.haptics ? '1' : '0')
      localStorage.setItem('fitnote.restSound', s.restSound ? '1' : '0')
    } catch { /* private mode */ }
    if (s.theme !== 'system') return
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyLook(s)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [s])

  useEffect(() => { if (!IS_BUBBLE) initBridge() }, [])

  const go = (t: Tab) => { haptic(); nav.go(t) }
  const Current = SCREENS[tab]

  return (
    <MotionConfig reducedMotion="user">
      {IS_BUBBLE ? <><Bubble /><ToastHost /></> : <>
      <div className="ambient" aria-hidden="true">
        <i className="blob b1" /><i className="blob b2" /><i className="blob b3" /><i className="blob b4" />
      </div>

      <LockGate pin={s?.pin ?? null} />
      {gate === 'loading' ? <GateLoading /> : gate === 'signin' ? <SignInGate /> : s && !s.onboarded ? <div className="app"><main className="main"><Onboarding /></main></div> : <>
      <div className="app">
        <LayoutGroup id="side">
          <nav className="sidebar" aria-label="Main">
            <div className="brand"><img src="./icon.svg" alt="" /> Fit Note</div>
            {TABS.map((t) => (
              <motion.button
                key={t.id} type="button" className={`side-item ${tab === t.id ? 'on' : ''}`}
                aria-current={tab === t.id ? 'page' : undefined}
                whileTap={{ scale: 0.97 }} whileHover={{ x: 3 }} transition={spring} onClick={() => go(t.id)}
              >
                {tab === t.id && <motion.span className="tab-pill" layoutId="pill" transition={spring} />}
                <Icon name={t.icon} /> {t.label}
              </motion.button>
            ))}
            <Btn variant="primary" block className="side-cta" onClick={() => nav.go('workout')}>
              <Icon name="plus" size={20} stroke={2.4} /> Start workout
            </Btn>
          </nav>
        </LayoutGroup>

        <main className="main">
          <motion.div
            className="screen-wrap"
            animate={pushed ? { x: '-14%', opacity: 0 } : { x: 0, opacity: 1 }}
            transition={softSpring} style={{ pointerEvents: pushed ? 'none' : undefined }}
            aria-hidden={pushed}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={tab} className="screen-wrap"
                initial={{ opacity: 0, y: 14, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.985, transition: { duration: 0.1 } }} transition={softSpring}
              >
                <Current />
              </motion.div>
            </AnimatePresence>
          </motion.div>

          <AnimatePresence>
            {stack.map((p) => (
              <motion.div
                key={p.key} className="screen-wrap"
                style={{ zIndex: 20, pointerEvents: p === stack[stack.length - 1] ? undefined : 'none' }}
                aria-hidden={p !== stack[stack.length - 1]}
                initial={{ x: '100%', opacity: 0.4 }}
                animate={p === stack[stack.length - 1] ? { x: 0, opacity: 1 } : { x: '-14%', opacity: 0 }}
                exit={{ x: '100%', opacity: 0 }}
                transition={softSpring}
              >
                {p.render()}
              </motion.div>
            ))}
          </AnimatePresence>
        </main>
      </div>

      <LayoutGroup id="tabs">
        <nav className="tabbar glass-strong" aria-label="Main">
          {TABS.map((t) => (
            <button
              key={t.id} type="button" className={`tab ${tab === t.id ? 'on' : ''}`}
              aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}
            >
              {tab === t.id && <motion.span className="tab-pill" layoutId="pill" transition={spring} />}
              <motion.span
                animate={tab === t.id ? { scale: [1, 1.28, 1.1], y: -1 } : { scale: 1, y: 0 }}
                transition={tab === t.id ? { duration: 0.4, ease: [0.22, 1, 0.36, 1] } : spring}
              >
                <Icon name={t.icon} size={24} />
              </motion.span>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
      </LayoutGroup>

      <AnimatePresence>
        {!pushed && tab !== 'workout' && !resting && !active && (
          <motion.button
            key="fab" type="button" className="fab" aria-label="Start workout"
            initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0, rotate: 90 }}
            whileTap={{ scale: 0.9 }} whileHover={{ scale: 1.08 }} transition={bouncy}
            onClick={() => go('workout')}
          >
            <Icon name="plus" size={30} stroke={2.4} />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {active && !pushed && tab !== 'workout' && !resting && <ActivePill key="now" workout={active} />}
      </AnimatePresence>
      <RestPill />
      </>}
      <ToastHost />
      <ConfettiHost />
      </>}
    </MotionConfig>
  )
}

import { useEffect, useState, useSyncExternalStore } from 'react'

// Rest timer: survives tab switches and reloads (kept in localStorage).
export interface Rest { endsAt: number; total: number }

const KEY = 'fitnote.rest'
const subs = new Set<() => void>()

function read(): Rest | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null') as Rest | null
    return r && r.endsAt > Date.now() ? r : null
  } catch { return null }
}

let state: Rest | null = typeof localStorage === 'undefined' ? null : read()

function set(next: Rest | null): void {
  state = next
  try { if (next) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY) } catch { /* private mode */ }
  subs.forEach((f) => f())
}

export const rest = {
  start(seconds: number): void { if (seconds > 0) set({ endsAt: Date.now() + seconds * 1000, total: seconds }) },
  add(seconds: number): void {
    if (!state) return
    const endsAt = Math.max(Date.now() + 1000, state.endsAt + seconds * 1000)
    set({ endsAt, total: Math.max(state.total + seconds, 1) })
  },
  stop(): void { set(null) },
  get(): Rest | null { return state },
}

/** Calls back on every start / change / stop of the rest timer. */
export function onRestChange(cb: (r: Rest | null) => void): () => void {
  const f = () => cb(state)
  subs.add(f)
  return () => subs.delete(f)
}

// Another window (the desktop bubble) changed the timer.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    state = read()
    subs.forEach((f) => f())
  })
}

export function useRest(): Rest | null {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb) }, () => state)
}

/** Re-renders on an interval; returns the current time. */
export function useNow(ms = 1000, active = true): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms, active])
  return now
}

/** Soft two-note chime, synthesized (no audio files). */
export function softChime(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    const tone = (freq: number, at: number) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at)
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + at + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.45)
      osc.connect(gain).connect(ctx.destination)
      osc.start(ctx.currentTime + at)
      osc.stop(ctx.currentTime + at + 0.5)
    }
    tone(660, 0)
    tone(880, 0.18)
    setTimeout(() => void ctx.close(), 1200)
  } catch { /* audio not available */ }
}

import { useSyncExternalStore, type ReactNode } from 'react'

export type Tab = 'today' | 'workout' | 'progress' | 'plans' | 'more'

interface Pushed { key: number; render: () => ReactNode }
interface NavState { tab: Tab; stack: Pushed[] }

let state: NavState = { tab: 'today', stack: [] }
let nextKey = 1
const subs = new Set<() => void>()
const set = (next: NavState) => { state = next; subs.forEach((f) => f()) }

export const nav = {
  /** Switch tab; also closes any pushed screens. */
  go(tab: Tab): void { set({ tab, stack: [] }) },
  /** Slide a new screen in from the right. */
  push(render: () => ReactNode): void { set({ ...state, stack: [...state.stack, { key: nextKey++, render }] }) },
  pop(): void { if (state.stack.length) set({ ...state, stack: state.stack.slice(0, -1) }) },
}

export function useNav(): NavState {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb) }, () => state)
}

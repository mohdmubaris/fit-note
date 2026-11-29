import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { PinRecord } from '../logic/pin'
import type { Goal } from '../logic/goals'
import type { Activity, DietPref } from '../logic/nutrition'

export const PALETTES = ['ember', 'ocean', 'aurora', 'forest', 'candy', 'lagoon', 'royal', 'azure', 'pure', 'mono'] as const
export type Palette = (typeof PALETTES)[number]

export interface Settings {
  onboarded: boolean
  theme: 'dark' | 'light' | 'system'
  palette: Palette
  style: 'glass' | 'solid' | 'minimal'
  weightUnit: 'kg' | 'lb'
  distanceUnit: 'km' | 'mi'
  goal: 'muscle' | 'lose' | 'fit' | 'strength'
  experience: 'new' | 'some' | 'pro'
  restSeconds: number
  autoRest: boolean
  haptics: boolean
  hideNumbers: boolean
  waterGoalMl: number
  glassMl: number
  stepsGoal: number
  moveGoalKcal: number
  workoutGoalMin: number
  /** Chime when the rest timer ends. */
  restSound: boolean
  /** App lock (salted hash only). */
  pin: PinRecord | null
  /** Workouts to aim for each week. */
  weeklyTarget: number
  goals: Goal[]
  /** Badge ids already celebrated. */
  badgesSeen: string[]
  /** Body profile for BMI, calories and diet suggestions (all optional). */
  heightCm: number | null
  birthYear: number | null
  sex: 'male' | 'female' | null
  activity: Activity
  dietPref: DietPref
  /** The user's own daily calorie number; null = use the calculated one. */
  kcalTarget: number | null
  /** How exercise demos are shown: real photos or the drawn animation. */
  demoStyle: 'photo' | 'anim'
}

export const DEFAULTS: Settings = {
  onboarded: false,
  theme: 'dark',
  palette: 'ember',
  style: 'glass',
  weightUnit: 'kg',
  distanceUnit: 'km',
  goal: 'fit',
  experience: 'some',
  restSeconds: 90,
  autoRest: true,
  haptics: true,
  hideNumbers: false,
  waterGoalMl: 2000,
  glassMl: 250,
  stepsGoal: 8000,
  moveGoalKcal: 400,
  workoutGoalMin: 45,
  restSound: true,
  pin: null,
  weeklyTarget: 4,
  goals: [],
  badgesSeen: [],
  heightCm: null,
  birthYear: null,
  sex: null,
  activity: 'light',
  dietPref: 'any',
  kcalTarget: null,
  demoStyle: 'photo',
}

/** These stay on this device and are never synced. */
export const DEVICE_ONLY: (keyof Settings)[] = ['theme', 'palette', 'style', 'haptics', 'hideNumbers', 'pin']

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  await db.settings.put({ key, value })
  if (key === 'theme' || key === 'palette' || key === 'style') cacheLook({ [key]: value })
}

export async function loadSettings(): Promise<Settings> {
  const rows = await db.settings.toArray()
  return { ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) } as Settings
}

/** Live settings; `undefined` while the first read is in flight. */
export function useSettings(): Settings | undefined {
  return useLiveQuery(loadSettings, [])
}

// --- Look (theme / palette / style) is mirrored to localStorage so the first paint is right.
type Look = Pick<Settings, 'theme' | 'palette' | 'style'>
const LOOK_KEY = 'fitnote.look'

function readLook(): Partial<Look> {
  try { return JSON.parse(localStorage.getItem(LOOK_KEY) || '{}') as Partial<Look> } catch { return {} }
}
function cacheLook(patch: Partial<Look>): void {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify({ ...readLook(), ...patch })) } catch { /* private mode */ }
}

export function applyLook(look: Partial<Look> = readLook()): void {
  const el = document.documentElement
  const theme = look.theme ?? DEFAULTS.theme
  const dark = theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme === 'dark'
  el.dataset.theme = dark ? 'dark' : 'light'
  el.dataset.palette = look.palette ?? DEFAULTS.palette
  el.dataset.style = look.style ?? DEFAULTS.style
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#000000' : '#f2f2f7')
}

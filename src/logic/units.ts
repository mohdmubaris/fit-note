// Everything is stored in kg / metres / ml; convert only for display and input.
export const LB_PER_KG = 2.2046226218
export const M_PER_MI = 1609.344

export type WeightUnit = 'kg' | 'lb'
export type DistanceUnit = 'km' | 'mi'

export const kgToLb = (kg: number): number => kg * LB_PER_KG
export const lbToKg = (lb: number): number => lb / LB_PER_KG

export const toDisplayWeight = (kg: number, unit: WeightUnit): number => (unit === 'lb' ? kgToLb(kg) : kg)
export const fromDisplayWeight = (value: number, unit: WeightUnit): number => (unit === 'lb' ? lbToKg(value) : value)

export const toDisplayDistance = (m: number, unit: DistanceUnit): number => (unit === 'mi' ? m / M_PER_MI : m / 1000)
export const fromDisplayDistance = (value: number, unit: DistanceUnit): number => (unit === 'mi' ? value * M_PER_MI : value * 1000)

/** Rounds to `step` (e.g. 0.5) and trims trailing zeros: 80, 82.5, 176.4 */
export function trimNum(value: number, decimals = 1): string {
  const f = 10 ** decimals
  return String(Math.round(value * f) / f)
}

export function fmtWeight(kg: number, unit: WeightUnit, withUnit = true): string {
  const s = trimNum(toDisplayWeight(kg, unit), unit === 'lb' ? 0 : 1)
  return withUnit ? `${s} ${unit}` : s
}

export function fmtDistance(m: number, unit: DistanceUnit, withUnit = true): string {
  const s = trimNum(toDisplayDistance(m, unit), 2)
  return withUnit ? `${s} ${unit}` : s
}

/** 95 → "1:35", 3725 → "1:02:05" */
export function fmtDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

export const fmtMl = (ml: number): string => (ml >= 1000 ? `${trimNum(ml / 1000, 2)} L` : `${Math.round(ml)} ml`)

/** Big totals stay short: 24,860 kg → "24.9 t"; smaller numbers stay whole. */
export function fmtBig(kg: number, unit: WeightUnit): string {
  const v = toDisplayWeight(kg, unit)
  if (v >= 10000) return unit === 'kg' ? `${trimNum(v / 1000, 1)} t` : `${trimNum(v / 1000, 1)}k lb`
  return `${Math.round(v).toLocaleString('en-US')} ${unit}`
}

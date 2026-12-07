export const PLATES = {
  kg: { plates: [25, 20, 15, 10, 5, 2.5, 1.25], bars: [20, 15, 10], step: 2.5 },
  lb: { plates: [45, 35, 25, 10, 5, 2.5], bars: [45, 35, 15], step: 5 },
} as const

/** Plates for ONE side of the bar, heaviest first. `rest` is what couldn't be loaded. */
export function platesPerSide(target: number, bar: number, plates: readonly number[]): { side: number[]; rest: number } {
  let left = Math.round(((target - bar) / 2) * 1000) / 1000
  const side: number[] = []
  if (left <= 0) return { side, rest: 0 }
  for (const p of plates) {
    while (left >= p - 1e-9) {
      side.push(p)
      left = Math.round((left - p) * 1000) / 1000
    }
  }
  return { side, rest: left * 2 }
}

export interface WarmupSet { weight: number; reps: number; label: string }

/** Empty bar, then 50 / 70 / 90 % of the working weight, rounded to what can be loaded. */
export function warmupSets(target: number, bar: number, step: number): WarmupSet[] {
  if (target <= bar) return []
  const round = (v: number) => Math.max(bar, Math.round(v / step) * step)
  const out: WarmupSet[] = [{ weight: bar, reps: 10, label: 'Empty bar' }]
  for (const [pct, reps] of [[0.5, 5], [0.7, 3], [0.9, 1]] as const) {
    const weight = round(target * pct)
    if (weight > out[out.length - 1].weight && weight < target) out.push({ weight, reps, label: `${pct * 100}%` })
  }
  return out
}

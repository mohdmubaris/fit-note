import { addDays } from './dates'

/**
 * Days in a row with a workout, ending today — or yesterday, so the streak
 * isn't shown as lost before today's workout ("Ready when you are").
 */
export function currentStreak(trainedDays: Iterable<string>, today: string): number {
  const days = new Set(trainedDays)
  let cursor = days.has(today) ? today : addDays(today, -1)
  let n = 0
  while (days.has(cursor)) {
    n++
    cursor = addDays(cursor, -1)
  }
  return n
}

export function longestStreak(trainedDays: Iterable<string>): number {
  const sorted = [...new Set(trainedDays)].sort()
  let best = 0
  let run = 0
  let prev = ''
  for (const d of sorted) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1
    if (run > best) best = run
    prev = d
  }
  return best
}

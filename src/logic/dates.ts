const DAY = 86_400_000

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(ts: number | Date = Date.now()): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function startOfDay(ts: number | Date = Date.now()): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Monday 00:00 of the week containing `ts`. */
export function startOfWeek(ts: number | Date = Date.now()): number {
  const d = new Date(startOfDay(ts))
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}

/** Shifts a day key by whole days (DST-safe: works at local noon). */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number)
  return dayKey(new Date(y, m - 1, d + days, 12))
}

/** The 7 day keys (Mon..Sun) of the week containing `ts`. */
export function weekKeys(ts: number | Date = Date.now()): string[] {
  const mon = dayKey(startOfWeek(ts))
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i))
}

export const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
export { DAY }

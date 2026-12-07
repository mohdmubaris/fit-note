import { db, type FitDB } from './db'
import type { Exercise, SetRow, Workout } from './types'

// Photos stay out of backups on purpose: they are large and local-only.
const TABLES = ['exercises', 'plans', 'workouts', 'sets', 'body', 'water', 'steps', 'diets', 'food', 'settings'] as const
type TableName = (typeof TABLES)[number]
/** Never restored from a file: they belong to this device. */
const SKIP_SETTINGS = new Set(['pin'])
const MAX_ROWS = 500_000

export interface Backup {
  app: 'fitnote'
  version: 1
  exportedAt: number
  tables: Record<TableName, unknown[]>
}

export async function exportBackup(d: FitDB = db): Promise<Backup> {
  const tables = {} as Backup['tables']
  for (const t of TABLES) tables[t] = await d.table(t).toArray()
  tables.settings = (tables.settings as { key: string }[]).filter((r) => !SKIP_SETTINGS.has(r.key))
  return { app: 'fitnote', version: 1, exportedAt: Date.now(), tables }
}

/** Throws a friendly Error when the file isn't a Fit Note backup. */
export function parseBackup(text: string): Backup {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error("That file isn't a Fit Note backup.") }
  const b = raw as Partial<Backup> | null
  if (!b || typeof b !== 'object' || b.app !== 'fitnote' || !b.tables || typeof b.tables !== 'object') throw new Error("That file isn't a Fit Note backup.")
  if (b.version !== 1) throw new Error('This backup was made by a newer version of Fit Note.')
  const tables = {} as Backup['tables']
  let total = 0
  for (const t of TABLES) {
    const rows = (b.tables as Record<string, unknown>)[t] ?? []
    if (!Array.isArray(rows)) throw new Error('The backup file is damaged.')
    const key = t === 'settings' ? 'key' : 'id'
    for (const r of rows) {
      const v = (r as Record<string, unknown> | null)?.[key]
      if (!r || typeof r !== 'object' || (key === 'id' ? !Number.isSafeInteger(v) : typeof v !== 'string')) throw new Error('The backup file is damaged.')
    }
    total += rows.length
    tables[t] = t === 'settings' ? rows.filter((r) => !SKIP_SETTINGS.has((r as { key: string }).key)) : rows
  }
  if (total > MAX_ROWS) throw new Error('The backup file is too large.')
  return { app: 'fitnote', version: 1, exportedAt: typeof b.exportedAt === 'number' ? b.exportedAt : 0, tables }
}

/** Replaces everything on this device with the backup (one transaction: all or nothing). */
export async function restoreBackup(b: Backup, d: FitDB = db): Promise<number> {
  let n = 0
  await d.transaction('rw', TABLES.map((t) => d.table(t)), async () => {
    for (const t of TABLES) {
      const table = d.table(t)
      if (t === 'settings') {
        const keep = await table.where('key').anyOf([...SKIP_SETTINGS]).toArray()
        await table.clear()
        await table.bulkPut(keep)
      } else await table.clear()
      await table.bulkPut(b.tables[t])
      n += b.tables[t].length
    }
  })
  return n
}

/** One CSV cell: quoted when needed, and never starting a spreadsheet formula. */
export function csvCell(value: string | number | undefined): string {
  if (value == null) return ''
  let s = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Every finished set as a spreadsheet row, oldest first. Weights are in kg. */
export function setsCsv(workouts: Workout[], sets: SetRow[], exercises: Exercise[]): string {
  const wById = new Map(workouts.filter((w) => !w.del && w.endedAt).map((w) => [w.id, w]))
  const eById = new Map(exercises.map((e) => [e.id, e]))
  const rows = sets
    .filter((s) => !s.del && s.done && wById.has(s.workoutId))
    .sort((a, b) => wById.get(a.workoutId)!.startedAt - wById.get(b.workoutId)!.startedAt || a.order - b.order)
    .map((s) => {
      const w = wById.get(s.workoutId)!
      const d = new Date(w.startedAt)
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      return [date, w.name, eById.get(s.exerciseId)?.name ?? 'Unknown', s.order + 1, s.kg, s.reps, s.seconds, s.meters, s.warm ? 'yes' : '', s.isPR ? 'yes' : '']
        .map(csvCell).join(',')
    })
  return ['date,workout,exercise,set,weight_kg,reps,seconds,meters,warmup,pr', ...rows].join('\r\n') + '\r\n'
}

export async function exportCsv(d: FitDB = db): Promise<string> {
  return setsCsv(await d.workouts.toArray(), await d.sets.toArray(), await d.exercises.toArray())
}

/** Hands a file to the user (browser download). */
export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

import { describe, expect, it } from 'vitest'
import { FitDB, ensureSeed } from '../src/db/db'
import { addWater, logWeight } from '../src/db/actions'
import { csvCell, exportBackup, exportCsv, parseBackup, restoreBackup, setsCsv } from '../src/db/backup'
import { seedId } from '../src/db/seed/exercises'
import { completeSet, finishWorkout, startWorkout, updateSet } from '../src/db/workouts'
import { checkPin, isValidPin, makePin } from '../src/logic/pin'

async function filled(name: string): Promise<FitDB> {
  const d = new FitDB(name)
  await ensureSeed(d)
  const id = await startWorkout({ name: 'Push, "heavy"', items: [{ exerciseId: seedId('Bench Press'), sets: 2, reps: 8, rest: 90 }] }, d)
  for (const s of await d.sets.where('workoutId').equals(id).toArray()) {
    await updateSet(s.id, { kg: 80 }, d)
    await completeSet((await d.sets.get(s.id))!, d)
  }
  await finishWorkout((await d.workouts.get(id))!, 80, d)
  await logWeight(79.5, d)
  await addWater(500, d)
  await d.settings.bulkPut([{ key: 'weightUnit', value: 'lb' }, { key: 'pin', value: { salt: 'x', hash: 'y' } }])
  return d
}

describe('backup', () => {
  it('round-trips everything into an empty database', async () => {
    const a = await filled('backup-a')
    const text = JSON.stringify(await exportBackup(a))
    const b = new FitDB('backup-b')
    await b.settings.put({ key: 'pin', value: { salt: 'mine', hash: 'mine' } })
    await b.water.add({ id: 1, at: 1, ml: 999, mt: 1 })

    const n = await restoreBackup(parseBackup(text), b)
    expect(n).toBeGreaterThan(170)
    expect(await b.workouts.count()).toBe(1)
    expect(await b.sets.count()).toBe(2)
    expect((await b.body.toArray())[0].weightKg).toBe(79.5)
    expect((await b.water.toArray()).map((w) => w.ml)).toEqual([500]) // old rows replaced
    expect((await b.settings.get('weightUnit'))?.value).toBe('lb')
  })
  it('never exports or overwrites the PIN', async () => {
    const a = await filled('backup-c')
    const backup = await exportBackup(a)
    expect(backup.tables.settings.some((r) => (r as { key: string }).key === 'pin')).toBe(false)
    const b = new FitDB('backup-d')
    await b.settings.put({ key: 'pin', value: { salt: 'mine', hash: 'mine' } })
    const tampered = { ...backup, tables: { ...backup.tables, settings: [...backup.tables.settings, { key: 'pin', value: null }] } }
    await restoreBackup(parseBackup(JSON.stringify(tampered)), b)
    expect((await b.settings.get('pin'))?.value).toEqual({ salt: 'mine', hash: 'mine' })
  })
  it('rejects files that are not backups', () => {
    expect(() => parseBackup('not json')).toThrow(/isn't a Fit Note backup/)
    expect(() => parseBackup('{"app":"other","tables":{}}')).toThrow(/isn't a Fit Note backup/)
    expect(() => parseBackup('{"app":"fitnote","version":2,"tables":{}}')).toThrow(/newer version/)
    expect(() => parseBackup('{"app":"fitnote","version":1,"tables":{"sets":"x"}}')).toThrow(/damaged/)
    expect(() => parseBackup('{"app":"fitnote","version":1,"tables":{"sets":[{"id":"1"}]}}')).toThrow(/damaged/)
    expect(() => parseBackup('{"app":"fitnote","version":1,"tables":{"settings":[{"key":5}]}}')).toThrow(/damaged/)
    expect(parseBackup('{"app":"fitnote","version":1,"tables":{}}').tables.workouts).toEqual([])
  })
})

describe('CSV export', () => {
  it('escapes cells and blocks spreadsheet formulas', () => {
    expect(csvCell('Bench Press')).toBe('Bench Press')
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvCell('@cmd')).toBe("'@cmd")
    expect(csvCell(-5)).toBe('-5') // real numbers stay numbers
    expect(csvCell(undefined)).toBe('')
  })
  it('writes one row per finished set', async () => {
    const d = await filled('csv-a')
    const lines = (await exportCsv(d)).trim().split('\r\n')
    expect(lines[0]).toBe('date,workout,exercise,set,weight_kg,reps,seconds,meters,warmup,pr')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2},"Push, ""heavy""",Bench Press,1,80,8,,,,$/)
  })
  it('leaves out deleted and unfinished work', () => {
    const w = { id: 1, mt: 0, name: 'W', startedAt: 1, endedAt: 2, order: [] }
    const base = { mt: 0, workoutId: 1, exerciseId: 1, order: 0, at: 1 }
    const csv = setsCsv([w, { ...w, id: 2, del: 1 }], [
      { ...base, id: 1, done: 1, kg: 50, reps: 5 }, { ...base, id: 2, done: 0 }, { ...base, id: 3, done: 1, del: 1 }, { ...base, id: 4, done: 1, workoutId: 2 },
    ], [])
    expect(csv.trim().split('\r\n')).toHaveLength(2)
    expect(csv).toContain('Unknown')
  })
})

describe('PIN', () => {
  it('accepts only four digits', () => {
    expect(isValidPin('1234')).toBe(true)
    expect(isValidPin('123')).toBe(false)
    expect(isValidPin('12a4')).toBe(false)
  })
  it('stores a salted hash and checks it', async () => {
    const a = await makePin('1234')
    const b = await makePin('1234')
    expect(a.hash).not.toContain('1234')
    expect(a.hash).not.toBe(b.hash) // different salt each time
    expect(await checkPin('1234', a)).toBe(true)
    expect(await checkPin('1235', a)).toBe(false)
    expect(await checkPin('', a)).toBe(false)
    await expect(makePin('12')).rejects.toThrow()
  })
})

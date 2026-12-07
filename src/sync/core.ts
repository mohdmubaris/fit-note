/**
 * Sync — the parts that need no network and no database (fully unit-tested).
 *
 *  • Every synced row has a global `id`, a modified time `mt` and an optional tombstone `del: 1`.
 *  • Two copies are merged row by row: the higher `mt` wins. A delete is just a newer row with `del`,
 *    so it wins over older edits and loses to newer ones. Nothing is ever dropped while merging.
 *  • Settings merge per key, last writer wins.
 *  • The account copy is one snapshot: JSON → gzip → AES-256-GCM → base64, cut into chunks that
 *    fit in a Firestore document.
 *
 * No Firebase and no Dexie imports in this file.
 */

export type Row = { id: number; mt: number; del?: 1 } & Record<string, unknown>
export interface SettingValue { v: unknown; mt: number }

export interface Snapshot {
  v: 1
  tables: Record<string, Row[]>
  settings: Record<string, SettingValue>
}

export const emptySnapshot = (): Snapshot => ({ v: 1, tables: {}, settings: {} })

// ───────── stable JSON (same text for the same data, whatever the key order) ─────────
export function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  const o = value as Record<string, unknown>
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}'
}

// ───────── settings ─────────
/** Rows the sync engine keeps for itself in the settings table. */
export const SYNC_KEY_PREFIX = 'sync.'
const MAX_SETTING_KEY = 64

/** May this settings key leave the device / be written by another device? */
export function isSyncableSetting(key: string, deviceOnly: ReadonlySet<string>): boolean {
  return typeof key === 'string' && key.length > 0 && key.length <= MAX_SETTING_KEY && !key.startsWith(SYNC_KEY_PREFIX) && !deviceOnly.has(key)
}

/** What this device remembers about each synced setting: when it changed and what it was then. */
export type SettingStamps = Record<string, { mt: number; s: string }>

/**
 * Settings rows have no modified time of their own, so we keep one per key.
 * A key whose value differs from what we saw last gets `now`.
 * `firstSync`: values never seen before are treated as oldest (mt 0), so a fresh install's
 * onboarding answers never overwrite the settings already saved in the account.
 */
export function stampSettings(
  rows: { key: string; value: unknown }[],
  prev: SettingStamps,
  now: number,
  deviceOnly: ReadonlySet<string>,
  firstSync = false,
): { settings: Snapshot['settings']; stamps: SettingStamps } {
  const settings: Snapshot['settings'] = {}
  const stamps: SettingStamps = {}
  for (const r of rows) {
    if (!isSyncableSetting(r.key, deviceOnly) || r.value === undefined) continue
    const s = stable(r.value)
    const old = prev[r.key]
    const mt = old && old.s === s ? old.mt : old ? Math.max(now, old.mt + 1) : firstSync ? 0 : now
    stamps[r.key] = { mt, s }
    settings[r.key] = { v: r.value, mt }
  }
  return { settings, stamps }
}

export function mergeSettings(a: Snapshot['settings'], b: Snapshot['settings']): Snapshot['settings'] {
  const out: Snapshot['settings'] = {}
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = a[k]
    const y = b[k]
    if (!x || !y) out[k] = (x ?? y)!
    else if (x.mt !== y.mt) out[k] = x.mt > y.mt ? x : y
    else out[k] = stable(x.v) >= stable(y.v) ? x : y
  }
  return out
}

// ───────── rows ─────────
/** The copy that survives: newer wins; on a tie a delete wins; then a fixed order, so every device agrees. */
export function pickRow(a: Row, b: Row): Row {
  if (a.mt !== b.mt) return a.mt > b.mt ? a : b
  if (!!a.del !== !!b.del) return a.del ? a : b
  return stable(a) >= stable(b) ? a : b
}

export function mergeRows(a: Row[], b: Row[]): Row[] {
  const m = new Map<number, Row>()
  for (const r of a) m.set(r.id, m.has(r.id) ? pickRow(m.get(r.id)!, r) : r)
  for (const r of b) m.set(r.id, m.has(r.id) ? pickRow(m.get(r.id)!, r) : r)
  return [...m.values()].sort((x, y) => x.id - y.id)
}

/**
 * Some tables allow one row per value of a field (one steps row per day). Two devices can each
 * create such a row offline. The newest one stays; the others become bare tombstones (the field is
 * removed, so the local unique index is never violated).
 */
export function dedupeUnique(rows: Row[], field: string): Row[] {
  const keep = new Map<string, Row>()
  const better = (x: Row, y: Row) => (!!x.del !== !!y.del ? !x.del : x.mt !== y.mt ? x.mt > y.mt : x.id > y.id)
  for (const r of rows) {
    if (r[field] === undefined) continue
    const k = stable(r[field])
    const cur = keep.get(k)
    if (!cur || better(r, cur)) keep.set(k, r)
  }
  return rows.map((r) => {
    if (r[field] === undefined || keep.get(stable(r[field])) === r) return r
    return { id: r.id, mt: r.mt, del: 1 as const }
  })
}

/** table name → field that must be unique in it */
export type UniqueFields = Record<string, string>

/** Merge two full copies. Same result whichever side is `a` or `b`, and merging twice changes nothing. */
export function mergeSnapshots(a: Snapshot, b: Snapshot, unique: UniqueFields = {}): Snapshot {
  const tables: Snapshot['tables'] = {}
  for (const t of [...new Set([...Object.keys(a.tables), ...Object.keys(b.tables)])].sort()) {
    const rows = mergeRows(a.tables[t] ?? [], b.tables[t] ?? [])
    tables[t] = unique[t] ? dedupeUnique(rows, unique[t]) : rows
  }
  return { v: 1, tables, settings: mergeSettings(a.settings, b.settings) }
}

/** Rows of `to` that are missing from `from` or different there (what has to be written to turn `from` into `to`). */
export function changedRows(from: Row[], to: Row[]): Row[] {
  const have = new Map(from.map((r) => [r.id, r]))
  return to.filter((r) => {
    const h = have.get(r.id)
    return !h || stable(h) !== stable(r)
  })
}

export function changedSettings(from: Snapshot['settings'], to: Snapshot['settings']): string[] {
  return Object.keys(to).filter((k) => !from[k] || from[k].mt !== to[k].mt || stable(from[k].v) !== stable(to[k].v))
}

/** Does `to` hold anything `from` doesn't? (`to` is always a merge that includes `from`.) */
export function differs(from: Snapshot, to: Snapshot): boolean {
  if (changedSettings(from.settings, to.settings).length) return true
  return Object.keys(to.tables).some((t) => changedRows(from.tables[t] ?? [], to.tables[t]).length > 0)
}

export function countRows(s: Snapshot): number {
  return Object.values(s.tables).reduce((n, rows) => n + rows.length, 0)
}

/**
 * Keeps only well-formed data from a decoded copy: known tables, rows with a whole-number id and a
 * sane `mt`, and settings another device is allowed to send.
 */
export function sanitizeSnapshot(raw: unknown, tables: readonly string[], deviceOnly: ReadonlySet<string>): Snapshot {
  const out = emptySnapshot()
  const src = raw as Partial<Snapshot> | null
  if (!src || typeof src !== 'object' || src.v !== 1) throw new SyncDataError('newer')
  const srcTables = src.tables && typeof src.tables === 'object' ? src.tables : {}
  for (const t of tables) {
    const rows = (srcTables as Record<string, unknown>)[t]
    if (!Array.isArray(rows)) continue
    const good: Row[] = []
    for (const r of rows as Partial<Row>[]) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) continue
      if (!Number.isSafeInteger(r.id) || typeof r.mt !== 'number' || !Number.isFinite(r.mt) || r.mt < 0) continue
      if (r.del !== undefined && r.del !== 1) continue
      good.push(r as Row)
    }
    out.tables[t] = mergeRows(good, [])
  }
  const settings = src.settings && typeof src.settings === 'object' ? src.settings : {}
  for (const [k, val] of Object.entries(settings)) {
    if (!isSyncableSetting(k, deviceOnly)) continue
    if (!val || typeof val !== 'object' || typeof val.mt !== 'number' || !Number.isFinite(val.mt) || val.v === undefined) continue
    out.settings[k] = { v: val.v, mt: val.mt }
  }
  return out
}

// ───────── revisions ─────────
/** The account copy carries a revision that goes up by one with every upload. 0 = no copy yet. */
export const nextRev = (current: number | null | undefined): number => (current ?? 0) + 1
/** True when someone else uploaded since the copy we merged with (`base`): merge again before uploading. */
export const revConflict = (current: number | null | undefined, base: number): boolean => (current ?? 0) !== base

// ───────── errors ─────────
export type SyncDataCode = 'decrypt' | 'corrupt' | 'too-big' | 'newer'
const DATA_MESSAGES: Record<SyncDataCode, string> = {
  decrypt: "Couldn't unlock your synced data on this device.",
  corrupt: 'The synced copy looks damaged.',
  'too-big': 'There is too much data to sync.',
  newer: 'The synced copy was made by a newer version of Fit Note. Update the app to keep syncing.',
}
export class SyncDataError extends Error {
  code: SyncDataCode
  constructor(code: SyncDataCode) {
    super(DATA_MESSAGES[code])
    this.name = 'SyncDataError'
    this.code = code
  }
}

// ───────── encode / decode ─────────
/** base64 characters per chunk (a Firestore document may hold 1 MiB; base64 is 1 byte per character) */
export const CHUNK_CHARS = 700_000
export const MAX_CHUNKS = 12
/** refuse to inflate more than this (protects phones from a damaged or hostile copy) */
const MAX_PLAIN_BYTES = 96 * 1024 * 1024
const FORMAT = 1
const IV_BYTES = 12

export function toBase64(u: Uint8Array): string {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
export function fromBase64(s: string): Uint8Array {
  let bin: string
  try { bin = atob(s) } catch { throw new SyncDataError('corrupt') }
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return u
}

/** A new random 256-bit key, as base64 (44 characters). */
export function newKeyString(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32)))
}
export async function importKey(keyString: string): Promise<CryptoKey> {
  const raw = fromBase64(keyString)
  if (raw.length !== 32) throw new SyncDataError('decrypt')
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > MAX_PLAIN_BYTES) {
      await reader.cancel().catch(() => {})
      throw new SyncDataError('too-big')
    }
    parts.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

export function splitChunks(text: string, size = CHUNK_CHARS): string[] {
  const out: string[] = []
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size))
  return out.length ? out : ['']
}

/**
 * Snapshot → chunks ready to store. `context` (e.g. the account id) is bound into the encryption,
 * so a copy can't be decrypted as if it belonged to another account.
 */
export async function encodeSnapshot(snap: Snapshot, key: CryptoKey, context = '', chunkSize = CHUNK_CHARS): Promise<string[]> {
  const gz = await gzip(new TextEncoder().encode(JSON.stringify(snap)))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: new TextEncoder().encode(context) as BufferSource }, key, gz as BufferSource))
  const packed = new Uint8Array(1 + IV_BYTES + ct.length)
  packed[0] = FORMAT
  packed.set(iv, 1)
  packed.set(ct, 1 + IV_BYTES)
  const chunks = splitChunks(toBase64(packed), chunkSize)
  if (chunks.length > MAX_CHUNKS) throw new SyncDataError('too-big')
  return chunks
}

/** Chunks → the raw snapshot (run it through `sanitizeSnapshot` before use). Throws `SyncDataError`. */
export async function decodeSnapshot(chunks: string[], key: CryptoKey, context = ''): Promise<unknown> {
  const packed = fromBase64(chunks.join(''))
  if (packed.length < 1 + IV_BYTES + 16) throw new SyncDataError('corrupt')
  if (packed[0] !== FORMAT) throw new SyncDataError('newer')
  let gz: ArrayBuffer
  try {
    gz = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: packed.subarray(1, 1 + IV_BYTES) as BufferSource, additionalData: new TextEncoder().encode(context) as BufferSource },
      key,
      packed.subarray(1 + IV_BYTES) as BufferSource,
    )
  } catch {
    throw new SyncDataError('decrypt')
  }
  try {
    return JSON.parse(new TextDecoder().decode(await gunzip(new Uint8Array(gz))))
  } catch (e) {
    throw e instanceof SyncDataError ? e : new SyncDataError('corrupt')
  }
}

// Global ids: unique across devices without a server (time * 1024 + random).
let last = 0

export function newId(now: number = Date.now()): number {
  let id = now * 1024 + Math.floor(Math.random() * 1024)
  if (id <= last) id = last + 1
  last = id
  return id
}

/** Built-in rows (seeded exercises) use small ids so they match on every device. */
export const BUILTIN_MAX_ID = 100_000

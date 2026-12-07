/** exerciseId → group number. Exercises with the same number are done back to back. */
export type Groups = Record<number, number>

/** Members of the superset `id` belongs to, in workout order (just `[id]` when it is not linked). */
export function groupOf(order: number[], groups: Groups | undefined, id: number): number[] {
  const g = groups?.[id]
  if (g == null) return [id]
  const members = order.filter((x) => groups![x] === g)
  return members.length > 1 ? members : [id]
}

/**
 * After a set of `current` is logged: where to go and whether to rest.
 * Inside a superset you move straight to the next exercise and rest only after the last one in the round.
 */
export function supersetNext(order: number[], groups: Groups | undefined, current: number, hasUndone: (id: number) => boolean): { next: number | null; rest: boolean } {
  const members = groupOf(order, groups, current)
  if (members.length < 2) return { next: null, rest: true }
  const i = members.indexOf(current)
  for (let step = 1; step <= members.length; step++) {
    const j = (i + step) % members.length
    if (j === i) break
    if (hasUndone(members[j])) return { next: members[j], rest: j < i }
  }
  return { next: null, rest: true }
}

/** Links `id` with the exercise after it, or unlinks it when it is already linked. */
export function toggleLink(order: number[], groups: Groups | undefined, id: number): Groups {
  const out: Groups = { ...groups }
  if (out[id] != null) {
    const g = out[id]
    delete out[id]
    const rest = order.filter((x) => out[x] === g)
    if (rest.length === 1) delete out[rest[0]]
    return out
  }
  const next = order[order.indexOf(id) + 1]
  if (next == null) return out
  const g = out[next] ?? Math.max(0, ...Object.values(out)) + 1
  out[id] = g
  out[next] = g
  return out
}

/** Drops links to exercises that are no longer in the workout. */
export function cleanGroups(order: number[], groups: Groups | undefined): Groups {
  const out: Groups = {}
  for (const id of order) if (groups?.[id] != null) out[id] = groups[id]
  for (const id of order) if (out[id] != null && order.filter((x) => out[x] === out[id]).length < 2) delete out[id]
  return out
}

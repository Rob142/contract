// Stable, high-contrast colors: white text remains legible on every background.
const COLORS = ['#116e64', '#7252a0', '#a14d39', '#315c9c', '#875d13', '#a13c6a', '#416c36'] as const

function preferredIndex(id: string): number {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash % COLORS.length
}

/** Resolve collisions deterministically so projects visible together use distinct colors when possible. */
export function calendarColors(ids: readonly string[]): Map<string, string> {
  const result = new Map<string, string>()
  const used = new Set<number>()
  for (const id of [...new Set(ids)].sort()) {
    let index = preferredIndex(id)
    if (used.size < COLORS.length) {
      while (used.has(index)) index = (index + 1) % COLORS.length
      used.add(index)
    }
    result.set(id, COLORS[index]!)
  }
  return result
}

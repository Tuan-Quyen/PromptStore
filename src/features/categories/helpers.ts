import type { Category } from './api'

/** A-Z by `localeCompare` base sensitivity (case and accent insensitive), the system row ("Other") last (PROM-D21). */
export function sortCategories(categories: readonly Category[]): Category[] {
  return [...categories].sort((a, b) => {
    if (a.is_system !== b.is_system) return a.is_system ? 1 : -1
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  })
}

const fold = (name: string) => name.trim().toLowerCase()

/** Case-insensitive match on the trimmed name, as the unique index (PROM-E10); `exceptId` skips the renamed row. */
export function findDuplicate(name: string, categories: readonly Category[], exceptId?: string): Category | undefined {
  const wanted = fold(name)
  return categories.find((c) => c.id !== exceptId && fold(c.name) === wanted)
}

/** The `?category=` filter of a location, or null. `view=favorites` beats `category` (PROM-D20). */
export function categoryFilter(search: string): string | null {
  const params = new URLSearchParams(search)
  if (params.get('view') === 'favorites') return null
  return params.get('category') || null
}

export function categoryHref(id: string): string {
  return `/prompts?category=${encodeURIComponent(id)}`
}

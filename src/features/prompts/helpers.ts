import type { PromptListItem } from './api'
import type { PromptFilters } from './keys'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: string) => UUID.test(value)

/**
 * Filters of the list from the URL query (PROM-D1, D20): `view=favorites` beats `category`; `q` is trimmed and a
 * blank `q` means no search. Any other `view` value is ignored.
 */
export function parseListFilters(search: string): PromptFilters {
  const params = new URLSearchParams(search)
  const favorites = params.get('view') === 'favorites'
  return {
    favorites,
    categoryId: favorites ? null : params.get('category') || null,
    q: (params.get('q') ?? '').trim(),
  }
}

/** Query string for `q`: `search` with `q` set (trimmed) or removed when blank; other params stay. */
export function withSearchText(search: string, q: string): string {
  const params = new URLSearchParams(search)
  const trimmed = q.trim()
  if (trimmed) params.set('q', trimmed)
  else params.delete('q')
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/** Starred first, then `updated_at` newest first (PROM-AC16); equal rows keep their order. */
export function sortPrompts(items: readonly PromptListItem[]): PromptListItem[] {
  return [...items].sort((a, b) => {
    if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1
    return Date.parse(b.updated_at) - Date.parse(a.updated_at)
  })
}

export const promptCountLabel = (n: number) => `${n} ${n === 1 ? 'prompt' : 'prompts'}`

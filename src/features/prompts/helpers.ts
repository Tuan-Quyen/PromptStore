import type { PromptListItem } from './api'
import { parsePage } from '@/lib/pagination'
import type { PromptFilters } from './keys'
import { matchesTags, normalizeTag, tagCounts } from './tags'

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

/** The page of the list from `?page=`: a positive integer, anything else is page 1. */
export function parseListPage(search: string): number {
  return parsePage(new URLSearchParams(search).get('page'))
}

/** Query string with `page` set to `page`, or removed for page 1; other params stay. */
export function withPage(search: string, page: number): string {
  const params = new URLSearchParams(search)
  if (page > 1) params.set('page', String(page))
  else params.delete('page')
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/** Query string for `q`: `search` with `q` set (trimmed) or removed when blank, back on page 1; other params stay. */
export function withSearchText(search: string, q: string): string {
  const params = new URLSearchParams(search)
  params.delete('page')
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

/** Tag filter of the list (UIMF, ADR-0021, TAGU, PAGE): the server applies it to the page, the chip counts apply it to the tags of the whole view; AND with category, `view=favorites` and `q`. Tags only: the old `kind`, `source`, `refs`, `fav` params are ignored. */
export type Facets = {
  /** Normalized, in the order they were chosen; a row must carry every one. */
  tags: string[]
}

export const NO_FACETS: Facets = { tags: [] }

/** Facets from the URL query: repeated `tag` (normalized, invalid and duplicate dropped). */
export function parseFacets(search: string): Facets {
  const params = new URLSearchParams(search)
  const tags: string[] = []
  for (const raw of params.getAll('tag')) {
    const tag = normalizeTag(raw)
    if (tag && !tags.includes(tag)) tags.push(tag)
  }
  return { tags }
}

/** Query string with the facet params replaced by `facets`, back on page 1; the other params stay. The retired `kind`, `source`, `refs`, `fav` are dropped. */
export function withFacets(search: string, facets: Facets): string {
  const params = new URLSearchParams(search)
  params.delete('page')
  for (const key of ['tag', 'kind', 'source', 'refs', 'fav']) params.delete(key)
  for (const tag of facets.tags) params.append('tag', tag)
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/** Number of filters the facets switch on: every tag counts. */
export function facetCount(facets: Facets): number {
  return facets.tags.length
}

/** Rows that carry every selected tag. A row with no `tags` (an old cache entry) has none. */
export function applyFacets<T extends { tags?: string[] }>(rows: readonly T[], facets: Facets): T[] {
  if (facetCount(facets) === 0) return [...rows]
  return rows.filter((row) => matchesTags(row.tags ?? [], facets.tags))
}

export type TagChipData = { tag: string; count: number; pressed: boolean }

/**
 * The tag chips of the facet bar. A count is the rows left if the chip is added; a pressed chip shows the current
 * result size. Unselected chips with 0 are hidden, selected ones stay (so a stale URL value can be cleared). Selected
 * first in the order chosen, then the tags of `rows` by count (most first), then A-Z in Vietnamese order.
 */
export function facetChips(rows: readonly { tags?: string[] }[], facets: Facets): TagChipData[] {
  const current = applyFacets(rows, facets).length
  const selected: TagChipData[] = facets.tags.map((tag) => ({ tag, count: current, pressed: true }))
  const others = tagCounts(rows.map((row) => ({ tags: row.tags ?? [] })))
    .filter(({ tag }) => !facets.tags.includes(tag))
    .map(({ tag }) => ({ tag, count: applyFacets(rows, { tags: [...facets.tags, tag] }).length, pressed: false }))
    .filter((chip) => chip.count > 0)
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'vi'))
  return [...selected, ...others]
}

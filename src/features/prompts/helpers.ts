import type { PromptListItem } from './api'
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

/** Client-side filters over the rows of the current view (UIMF, ADR-0021); all AND with category, `view=favorites` and `q`. */
export type Facets = {
  /** Normalized, in the order they were chosen; a row must carry every one. */
  tags: string[]
  /** `kind=template` */
  template: boolean
  /** `source=generator`: saved from a Generator session that is still linked. */
  generator: boolean
  /** `refs=1`: has Library references. */
  library: boolean
  /** `fav=1`: starred. Not offered in the Favorites view. */
  favorites: boolean
}

export const NO_FACETS: Facets = { tags: [], template: false, generator: false, library: false, favorites: false }

export type KindKey = 'template' | 'generator' | 'library' | 'favorites'

/** The derived facets in bar order. */
export const KIND_CHIPS: readonly { key: KindKey; label: string }[] = [
  { key: 'template', label: 'Template' },
  { key: 'generator', label: 'From Generator' },
  { key: 'library', label: 'Uses Library' },
  { key: 'favorites', label: 'Favorites' },
]

/** Facets from the URL query: repeated `tag` (normalized, invalid and duplicate dropped), `kind`, `source`, `refs`, `fav`. Unknown values are ignored; `fav` means nothing in the Favorites view. */
export function parseFacets(search: string): Facets {
  const params = new URLSearchParams(search)
  const tags: string[] = []
  for (const raw of params.getAll('tag')) {
    const tag = normalizeTag(raw)
    if (tag && !tags.includes(tag)) tags.push(tag)
  }
  return {
    tags,
    template: params.get('kind') === 'template',
    generator: params.get('source') === 'generator',
    library: params.get('refs') === '1',
    favorites: params.get('fav') === '1' && params.get('view') !== 'favorites',
  }
}

/** Query string with the facet params replaced by `facets`; the other params stay. */
export function withFacets(search: string, facets: Facets): string {
  const params = new URLSearchParams(search)
  for (const key of ['tag', 'kind', 'source', 'refs', 'fav']) params.delete(key)
  for (const tag of facets.tags) params.append('tag', tag)
  if (facets.template) params.set('kind', 'template')
  if (facets.generator) params.set('source', 'generator')
  if (facets.library) params.set('refs', '1')
  if (facets.favorites) params.set('fav', '1')
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/** Number of filters the facets switch on: every tag counts, and each derived chip. */
export function facetCount(facets: Facets): number {
  return facets.tags.length + KIND_CHIPS.filter(({ key }) => facets[key]).length
}

/** Rows that pass every facet. A row with no `tags` (an old cache entry) has none. */
export function applyFacets<T extends PromptListItem>(rows: readonly T[], facets: Facets): T[] {
  if (facetCount(facets) === 0) return [...rows]
  return rows.filter(
    (row) =>
      matchesTags(row.tags ?? [], facets.tags) &&
      (!facets.template || row.is_template) &&
      (!facets.generator || Boolean(row.source_session_id)) &&
      (!facets.library || (row.refs?.length ?? 0) > 0) &&
      (!facets.favorites || row.is_favorite),
  )
}

export type TagChipData = { tag: string; count: number; pressed: boolean }
export type KindChipData = { key: KindKey; label: string; count: number; pressed: boolean }

/**
 * The chips of the facet bar. A count is the rows left if the chip is added; a pressed chip shows the current result
 * size. Unselected chips with 0 are hidden, selected ones stay (so a stale URL value can be cleared). Tags: selected
 * first in the order chosen, then the tags of `rows` by count (most first), then A-Z in Vietnamese order.
 * `favoritesView` hides the Favorites chip.
 */
export function facetChips(
  rows: readonly PromptListItem[],
  facets: Facets,
  { favoritesView }: { favoritesView: boolean },
): { tags: TagChipData[]; kinds: KindChipData[] } {
  const current = applyFacets(rows, facets).length
  const tags: TagChipData[] = facets.tags.map((tag) => ({ tag, count: current, pressed: true }))
  const others = tagCounts(rows.map((row) => ({ tags: row.tags ?? [] })))
    .filter(({ tag }) => !facets.tags.includes(tag))
    .map(({ tag }) => ({ tag, count: applyFacets(rows, { ...facets, tags: [...facets.tags, tag] }).length, pressed: false }))
    .filter((chip) => chip.count > 0)
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'vi'))
  const kinds: KindChipData[] = []
  for (const { key, label } of KIND_CHIPS) {
    if (key === 'favorites' && favoritesView) continue
    const pressed = facets[key]
    const count = pressed ? current : applyFacets(rows, { ...facets, [key]: true }).length
    if (pressed || count > 0) kinds.push({ key, label, count, pressed })
  }
  return { tags: [...tags, ...others], kinds }
}

import { describe, expect, it } from 'vitest'
import { makePrompt } from './fakePromptsDb'
import type { PromptListItem } from './api'
import {
  applyFacets,
  facetChips,
  isUuid,
  parseFacets,
  parseListFilters,
  promptCountLabel,
  sortPrompts,
  withFacets,
  withSearchText,
  type Facets,
} from './helpers'

const ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

describe('parseListFilters (PROM-D1, D20)', () => {
  it('no query = all prompts', () => {
    expect(parseListFilters('')).toEqual({ favorites: false, categoryId: null, q: '' })
  })

  it('reads category and q; q is trimmed', () => {
    expect(parseListFilters(`?category=${ID}&q=%20seo%20`)).toEqual({ favorites: false, categoryId: ID, q: 'seo' })
  })

  it('view=favorites beats category', () => {
    expect(parseListFilters(`?view=favorites&category=${ID}`)).toEqual({ favorites: true, categoryId: null, q: '' })
  })

  it('a blank q is no search; other view values are ignored', () => {
    expect(parseListFilters('?q=%20%20&view=all')).toEqual({ favorites: false, categoryId: null, q: '' })
    expect(parseListFilters('?category=')).toEqual({ favorites: false, categoryId: null, q: '' })
  })
})

describe('withSearchText', () => {
  it('sets a trimmed q and keeps the other params', () => {
    expect(withSearchText(`?category=${ID}`, '  seo ')).toBe(`?category=${ID}&q=seo`)
  })

  it('removes q when blank, and returns an empty string when nothing is left', () => {
    expect(withSearchText('?view=favorites&q=a', '   ')).toBe('?view=favorites')
    expect(withSearchText('?q=a', '')).toBe('')
  })

  it('encodes the text', () => {
    expect(withSearchText('', 'a&b=c')).toBe('?q=a%26b%3Dc')
  })
})

describe('sortPrompts (PROM-AC16)', () => {
  it('starred first, then updated_at newest first', () => {
    const oldStarred = makePrompt({ id: 'a', is_favorite: true, updated_at: '2026-01-01T00:00:00+00:00' })
    const newest = makePrompt({ id: 'b', updated_at: '2026-12-01T00:00:00+00:00' })
    const middle = makePrompt({ id: 'c', updated_at: '2026-06-01T00:00:00+00:00' })
    const newStarred = makePrompt({ id: 'd', is_favorite: true, updated_at: '2026-11-01T00:00:00+00:00' })
    expect(sortPrompts([middle, newest, oldStarred, newStarred]).map((p) => p.id)).toEqual(['d', 'a', 'b', 'c'])
  })

  it('does not mutate its input and keeps the order of equal rows', () => {
    const a = makePrompt({ id: 'a' })
    const b = makePrompt({ id: 'b' })
    const input = [a, b]
    expect(sortPrompts(input).map((p) => p.id)).toEqual(['a', 'b'])
    expect(input).toEqual([a, b])
  })
})

describe('small helpers', () => {
  it('isUuid accepts a UUID in any case and rejects the rest', () => {
    expect(isUuid(ID)).toBe(true)
    expect(isUuid(ID.toUpperCase())).toBe(true)
    for (const bad of ['', 'abc', 'c1', `${ID}x`, `x${ID}`, "' or 1=1"]) expect(isUuid(bad)).toBe(false)
  })

  it('promptCountLabel pluralises', () => {
    expect(promptCountLabel(0)).toBe('0 prompts')
    expect(promptCountLabel(1)).toBe('1 prompt')
    expect(promptCountLabel(12)).toBe('12 prompts')
  })
})

describe('facets in the URL (UIMF)', () => {
  it('no query = no facet', () => {
    expect(parseFacets('')).toEqual({ tags: [], template: false, generator: false, library: false, favorites: false })
  })

  it('reads repeated tags (normalized, invalid and duplicates dropped, order kept) and the derived facets', () => {
    expect(parseFacets('?tag=Debug&tag=%20front%20%20end&tag=debug&tag=a%2Cb&tag=&kind=template&source=generator&refs=1&fav=1')).toEqual({
      tags: ['debug', 'front end'],
      template: true,
      generator: true,
      library: true,
      favorites: true,
    })
  })

  it('ignores unknown facet values', () => {
    expect(parseFacets('?kind=prompt&source=x&refs=0&fav=yes')).toEqual(parseFacets(''))
  })

  it('fav is ignored in the Favorites view', () => {
    expect(parseFacets('?view=favorites&fav=1').favorites).toBe(false)
  })

  it('withFacets replaces the facet params and keeps the others', () => {
    const facets = { tags: ['a', 'b'], template: true, generator: false, library: true, favorites: false }
    expect(withFacets(`?category=${ID}&q=x&tag=old`, facets)).toBe(`?category=${ID}&q=x&tag=a&tag=b&kind=template&refs=1`)
    expect(withFacets('?tag=a&kind=template', parseFacets(''))).toBe('')
  })

  it('applyFacets keeps rows that pass every facet (AND)', () => {
    const rows = [
      { ...makePrompt({ id: 'a', tags: ['x', 'y'], is_template: true }), source_session_id: 's' },
      makePrompt({ id: 'b', tags: ['x'], is_favorite: true, refs: [{ type: 'skill', plugin: '', name: 'n' }] }),
      makePrompt({ id: 'c' }),
    ]
    const ids = (f: Partial<Facets>) => applyFacets(rows, { ...parseFacets(''), ...f }).map((r) => r.id)
    expect(ids({})).toEqual(['a', 'b', 'c'])
    expect(ids({ tags: ['x'] })).toEqual(['a', 'b'])
    expect(ids({ tags: ['x', 'y'] })).toEqual(['a'])
    expect(ids({ template: true })).toEqual(['a'])
    expect(ids({ generator: true })).toEqual(['a'])
    expect(ids({ library: true })).toEqual(['b'])
    expect(ids({ favorites: true })).toEqual(['b'])
    expect(ids({ tags: ['x'], template: true, library: true })).toEqual([])
  })

  it('a row without tags (older cache) matches no tag', () => {
    const row = { ...makePrompt({ id: 'a' }), tags: undefined } as unknown as PromptListItem
    expect(applyFacets([row], { ...parseFacets(''), tags: ['x'] })).toEqual([])
  })

  it('facetChips counts rows left if the chip is added, hides unselected zeros, keeps selected ones', () => {
    const rows = [makePrompt({ id: 'a', tags: ['x', 'y'], is_template: true }), makePrompt({ id: 'b', tags: ['x'] }), makePrompt({ id: 'c', tags: ['z'] })]
    const chips = facetChips(rows, { ...parseFacets(''), tags: ['x'] }, { favoritesView: false })
    expect(chips.tags).toEqual([
      { tag: 'x', count: 2, pressed: true },
      { tag: 'y', count: 1, pressed: false },
    ])
    expect(chips.kinds.map((k) => [k.key, k.count, k.pressed])).toEqual([['template', 1, false]])
    const stale = facetChips(rows, { ...parseFacets(''), tags: ['ghost'] }, { favoritesView: true })
    expect(stale.tags[0]).toEqual({ tag: 'ghost', count: 0, pressed: true })
    expect(stale.tags.slice(1)).toEqual([])
  })
})

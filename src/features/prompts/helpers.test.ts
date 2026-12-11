import { describe, expect, it } from 'vitest'
import { makePrompt } from './fakePromptsDb'
import type { PromptListItem } from './api'
import {
  applyFacets,
  facetChips,
  isUuid,
  parseFacets,
  parseListFilters,
  parseListPage,
  promptCountLabel,
  sortPrompts,
  withFacets,
  withPage,
  withSearchText,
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

describe('facets in the URL (UIMF, TAGU)', () => {
  it('no query = no facet', () => {
    expect(parseFacets('')).toEqual({ tags: [] })
  })

  it('reads repeated tags (normalized, invalid and duplicates dropped, order kept); retired params are ignored', () => {
    expect(parseFacets('?tag=Debug&tag=%20front%20%20end&tag=debug&tag=a%2Cb&tag=&kind=template&source=generator&refs=1&fav=1')).toEqual({
      tags: ['debug', 'front end'],
    })
    expect(parseFacets('?kind=template&source=generator&refs=1&fav=1')).toEqual(parseFacets(''))
  })

  it('withFacets replaces the tag params, drops the retired ones and keeps the others', () => {
    expect(withFacets(`?category=${ID}&q=x&tag=old&kind=template&fav=1`, { tags: ['a', 'b'] })).toBe(`?category=${ID}&q=x&tag=a&tag=b`)
    expect(withFacets('?tag=a&kind=template&source=generator&refs=1&fav=1', parseFacets(''))).toBe('')
  })

  it('applyFacets keeps rows that carry every tag (AND)', () => {
    const rows = [makePrompt({ id: 'a', tags: ['x', 'y'], is_template: true }), makePrompt({ id: 'b', tags: ['x'], is_favorite: true }), makePrompt({ id: 'c' })]
    const ids = (tags: string[]) => applyFacets(rows, { tags }).map((r) => r.id)
    expect(ids([])).toEqual(['a', 'b', 'c'])
    expect(ids(['x'])).toEqual(['a', 'b'])
    expect(ids(['x', 'y'])).toEqual(['a'])
  })

  it('a row without tags (older cache) matches no tag', () => {
    const row = { ...makePrompt({ id: 'a' }), tags: undefined } as unknown as PromptListItem
    expect(applyFacets([row], { tags: ['x'] })).toEqual([])
  })

  it('facetChips counts rows left if the chip is added, hides unselected zeros, keeps selected ones', () => {
    const rows = [makePrompt({ id: 'a', tags: ['x', 'y'] }), makePrompt({ id: 'b', tags: ['x'] }), makePrompt({ id: 'c', tags: ['z'] })]
    expect(facetChips(rows, { tags: ['x'] })).toEqual([
      { tag: 'x', count: 2, pressed: true },
      { tag: 'y', count: 1, pressed: false },
    ])
    expect(facetChips(rows, { tags: ['ghost'] })).toEqual([{ tag: 'ghost', count: 0, pressed: true }])
  })
})

describe('page in the URL (PAGE)', () => {
  it('parseListPage reads ?page= as a positive integer, anything else is page 1', () => {
    expect(parseListPage('?page=3')).toBe(3)
    expect(parseListPage('')).toBe(1)
    for (const bad of ['0', '-2', 'x', '2.5', '']) expect(parseListPage(`?page=${bad}`)).toBe(1)
  })

  it('withPage sets page, drops it for page 1 and keeps the other params', () => {
    expect(withPage('?q=a', 2)).toBe('?q=a&page=2')
    expect(withPage('?q=a&page=2', 1)).toBe('?q=a')
    expect(withPage('?page=2', 1)).toBe('')
  })

  it('a new search text or new facets go back to page 1', () => {
    expect(withSearchText('?page=3&view=favorites', 'seo')).toBe('?view=favorites&q=seo')
    expect(withFacets('?page=3&tag=a', { tags: ['b'] })).toBe('?tag=b')
  })
})

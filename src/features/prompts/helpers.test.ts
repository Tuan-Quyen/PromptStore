import { describe, expect, it } from 'vitest'
import { makePrompt } from './fakePromptsDb'
import { isUuid, parseListFilters, promptCountLabel, sortPrompts, withSearchText } from './helpers'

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

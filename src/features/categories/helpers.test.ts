import { describe, expect, it } from 'vitest'
import type { Category } from './api'
import { categoryFilter, categoryHref, findDuplicate, sortCategories } from './helpers'

const cat = (id: string, name: string, is_system = false): Category => ({ id, name, is_system })

describe('sortCategories (PROM-D21)', () => {
  it('sorts A-Z ignoring case and accents, with the system row last', () => {
    const sorted = sortCategories([
      cat('1', 'writing'),
      cat('o', 'Other', true),
      cat('2', 'Écrit'),
      cat('3', 'Engineer'),
      cat('4', 'Video'),
    ])
    expect(sorted.map((c) => c.name)).toEqual(['Écrit', 'Engineer', 'Video', 'writing', 'Other'])
  })

  it('finds Other by is_system, not by name (a renamed system row stays last)', () => {
    const sorted = sortCategories([cat('s', 'Zzz', true), cat('1', 'Alpha'), cat('2', 'Other')])
    expect(sorted.map((c) => c.id)).toEqual(['1', '2', 's'])
  })

  it('does not mutate its input', () => {
    const input = [cat('1', 'b'), cat('2', 'a')]
    sortCategories(input)
    expect(input.map((c) => c.id)).toEqual(['1', '2'])
  })
})

describe('findDuplicate (PROM-E10)', () => {
  const all = [cat('1', 'Design'), cat('o', 'Other', true)]

  it('matches case-insensitively on the trimmed name', () => {
    expect(findDuplicate('design', all)?.id).toBe('1')
    expect(findDuplicate('  DESIGN  ', all)?.id).toBe('1')
    expect(findDuplicate('other', all)?.id).toBe('o')
  })

  it('no match for a different name or an empty list', () => {
    expect(findDuplicate('Designs', all)).toBeUndefined()
    expect(findDuplicate('x', [])).toBeUndefined()
  })

  it('skips the row being renamed, so a case-only change is allowed (PROM-D21)', () => {
    expect(findDuplicate('DESIGN', all, '1')).toBeUndefined()
    expect(findDuplicate('other', all, '1')?.id).toBe('o')
  })
})

describe('categoryFilter and categoryHref', () => {
  it('reads ?category=, ignores it under view=favorites (PROM-D20), null when absent or blank', () => {
    expect(categoryFilter('?category=abc&q=x')).toBe('abc')
    expect(categoryFilter('?view=favorites&category=abc')).toBeNull()
    expect(categoryFilter('')).toBeNull()
    expect(categoryFilter('?category=')).toBeNull()
  })

  it('builds the list URL with an encoded id', () => {
    expect(categoryHref('a b')).toBe('/prompts?category=a%20b')
  })
})

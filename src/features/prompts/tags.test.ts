import { describe, expect, it } from 'vitest'
import {
  addTag,
  addTags,
  matchesTags,
  normalizeTag,
  splitTags,
  tagCounts,
  TAG_CONTROL_CHAR,
  TAG_DUPLICATE,
  TAG_MAX_LENGTH,
  TAG_TOO_LONG,
  TAGS_LIMIT,
  TAGS_MAX,
  TAGS_SAVE_REFUSED,
  isTagsRefused,
} from './tags'

describe('normalizeTag (UIMF-AC1)', () => {
  it('lowercases, trims and collapses every whitespace run to one space', () => {
    expect(normalizeTag('  Debug ')).toBe('debug')
    expect(normalizeTag('Front \t  End')).toBe('front end')
  })

  it('composes to NFC, so a decomposed Vietnamese tag equals the composed one', () => {
    const decomposed = 'Gỡ Lỗi'.normalize('NFD')
    expect(decomposed).not.toBe(decomposed.normalize('NFC'))
    expect(normalizeTag(decomposed)).toBe('gỡ lỗi'.normalize('NFC'))
    expect(normalizeTag('Gỡ Lỗi')).toBe('gỡ lỗi')
  })

  it('is null for empty or blank text', () => {
    expect(normalizeTag('')).toBeNull()
    expect(normalizeTag('   ')).toBeNull()
  })

  it('accepts exactly 32 characters and refuses 33 (counted in code points, like the DB)', () => {
    expect(TAG_MAX_LENGTH).toBe(32)
    expect(normalizeTag('a'.repeat(32))).toBe('a'.repeat(32))
    expect(normalizeTag('a'.repeat(33))).toBeNull()
    expect(normalizeTag('😀'.repeat(32))).toBe('😀'.repeat(32))
  })

  it('refuses a comma and control characters', () => {
    expect(normalizeTag('a,b')).toBeNull()
    expect(normalizeTag('a\u0000b')).toBeNull()
    expect(normalizeTag('a\u007fb')).toBeNull()
    expect(normalizeTag('a\u0085b')).toBeNull()
  })
})

describe('splitTags', () => {
  it('splits pasted text on commas and drops empty pieces', () => {
    expect(splitTags('a, b,,c ,')).toEqual(['a', ' b', 'c '])
    expect(splitTags('   ')).toEqual([])
  })
})

describe('addTag', () => {
  it('appends the normalized tag in user order, never sorting', () => {
    expect(addTag(['zeta'], ' Alpha ')).toEqual({ tags: ['zeta', 'alpha'] })
  })

  it('a duplicate (after normalizing) keeps the first and reports it', () => {
    expect(addTag(['debug'], 'DEBUG')).toEqual({ tags: ['debug'], error: TAG_DUPLICATE('debug') })
    expect(TAG_DUPLICATE('debug')).toBe('"debug" is already added.')
  })

  it('refuses the 11th tag with the limit message and keeps the list', () => {
    const ten = Array.from({ length: TAGS_MAX }, (_, i) => `t${i}`)
    expect(TAGS_MAX).toBe(10)
    expect(addTag(ten, 'extra')).toEqual({ tags: ten, error: TAGS_LIMIT })
    expect(TAGS_LIMIT).toBe('A prompt can have up to 10 tags. Remove one to add another.')
    expect(addTag(ten.slice(1), 'extra').tags).toHaveLength(10)
  })

  it('too long and control characters give their messages', () => {
    expect(addTag([], 'a'.repeat(33))).toEqual({ tags: [], error: TAG_TOO_LONG })
    expect(TAG_TOO_LONG).toBe('Use 32 characters or fewer for a tag.')
    expect(addTag([], 'a\u0000')).toEqual({ tags: [], error: TAG_CONTROL_CHAR })
    expect(TAG_CONTROL_CHAR).toBe("Tags can't contain that character.")
  })

  it('F8: refuses invisible Unicode format characters (zero-width space, joiner, word joiner, bidi marks)', () => {
    for (const bad of ['a\u200bb', '\u200b', 'x\u200d', 'a\u2060b', 'a\u202eb']) {
      expect(normalizeTag(bad)).toBeNull()
      expect(addTag([], bad)).toEqual({ tags: [], error: TAG_CONTROL_CHAR })
    }
    expect(normalizeTag('gỡ lỗi')).toBe('gỡ lỗi')
  })

  it('F5: isTagsRefused is true for a 23514 check violation only', () => {
    expect(isTagsRefused({ code: '23514' })).toBe(true)
    expect(isTagsRefused({ code: '23505' })).toBe(false)
    expect(isTagsRefused(null)).toBe(false)
    expect(TAGS_SAVE_REFUSED).toBe("Couldn't save the tags. Check them and try again.")
  })

  it('blank input is ignored without an error', () => {
    expect(addTag(['a'], '  ')).toEqual({ tags: ['a'] })
  })

  it('does not change the list it was given', () => {
    const before = ['a']
    addTag(before, 'b')
    expect(before).toEqual(['a'])
  })
})

describe('addTags (pasted "a, b")', () => {
  it('adds each piece, so "debug, Test" gives two tags', () => {
    expect(addTags([], 'debug, Test')).toEqual({ tags: ['debug', 'test'] })
  })

  it('keeps what fit and reports the first error', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `t${i}`)
    expect(addTags(nine, 'x, y, z')).toEqual({ tags: [...nine, 'x'], error: TAGS_LIMIT })
    expect(addTags(['a'], 'a, b')).toEqual({ tags: ['a', 'b'], error: TAG_DUPLICATE('a') })
  })
})

describe('matchesTags (AND)', () => {
  it('a row matches when it has every selected tag; none selected matches all', () => {
    expect(matchesTags(['a', 'b', 'c'], ['a', 'c'])).toBe(true)
    expect(matchesTags(['a'], ['a', 'c'])).toBe(false)
    expect(matchesTags([], [])).toBe(true)
    expect(matchesTags([], ['a'])).toBe(false)
  })
})

describe('tagCounts', () => {
  it('counts rows per tag, count desc then vi alphabetical', () => {
    const rows = [{ tags: ['b', 'a'] }, { tags: ['b', 'đ'] }, { tags: ['a', 'z'] }, { tags: [] }]
    expect(tagCounts(rows)).toEqual([
      { tag: 'a', count: 2 },
      { tag: 'b', count: 2 },
      { tag: 'đ', count: 1 },
      { tag: 'z', count: 1 },
    ])
  })
})

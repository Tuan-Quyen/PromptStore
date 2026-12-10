import { describe, expect, it } from 'vitest'
import { applyTagEdit } from './bulkTags'
import { TAGS_MAX } from './tags'

describe('applyTagEdit (PTAG-AC1, AC2)', () => {
  it('adds new tags after the existing ones, in the order given', () => {
    expect(applyTagEdit(['b', 'a'], { add: ['z', 'c'], remove: [] })).toEqual({ tags: ['b', 'a', 'z', 'c'], changed: true, overLimit: false })
  })

  it('skips a tag the prompt already has and reports no change when nothing is new', () => {
    expect(applyTagEdit(['a', 'b'], { add: ['b', 'a'], remove: [] })).toEqual({ tags: ['a', 'b'], changed: false, overLimit: false })
  })

  it('adds a tag once even when the edit lists it twice', () => {
    expect(applyTagEdit([], { add: ['x', 'x'], remove: [] }).tags).toEqual(['x'])
  })

  it('removes only the chosen tags and keeps the order of the rest', () => {
    expect(applyTagEdit(['a', 'b', 'c'], { add: [], remove: ['b'] })).toEqual({ tags: ['a', 'c'], changed: true, overLimit: false })
  })

  it('reports no change when none of the removed tags is present', () => {
    expect(applyTagEdit(['a'], { add: [], remove: ['q'] })).toEqual({ tags: ['a'], changed: false, overLimit: false })
  })

  it('a prompt with no tags and an empty edit is unchanged', () => {
    expect(applyTagEdit([], { add: [], remove: [] })).toEqual({ tags: [], changed: false, overLimit: false })
  })

  it('allows exactly TAGS_MAX tags', () => {
    const row = Array.from({ length: TAGS_MAX - 1 }, (_, i) => `t${i}`)
    const result = applyTagEdit(row, { add: ['last'], remove: [] })
    expect(result.overLimit).toBe(false)
    expect(result.tags).toHaveLength(TAGS_MAX)
  })

  it('a prompt that would exceed TAGS_MAX is left untouched and flagged overLimit', () => {
    const row = Array.from({ length: TAGS_MAX }, (_, i) => `t${i}`)
    expect(applyTagEdit(row, { add: ['extra'], remove: [] })).toEqual({ tags: row, changed: false, overLimit: true })
  })

  it('counts removals before additions, so a swap at the limit fits', () => {
    const row = Array.from({ length: TAGS_MAX }, (_, i) => `t${i}`)
    const result = applyTagEdit(row, { add: ['new'], remove: ['t0'] })
    expect(result).toMatchObject({ changed: true, overLimit: false })
    expect(result.tags).toEqual([...row.slice(1), 'new'])
  })

  it('does not modify the array it was given', () => {
    const row = ['a']
    applyTagEdit(row, { add: ['b'], remove: ['a'] })
    expect(row).toEqual(['a'])
  })
})

import { describe, expect, it } from 'vitest'
import { normalizeTag, TAG_DOMAINS, TAG_TASKS } from './tags'

describe('tag vocabulary (TAGU)', () => {
  const all = [...TAG_TASKS, ...TAG_DOMAINS]

  it('is not empty and has no duplicates, so tasks and domains never overlap', () => {
    expect(TAG_TASKS.length).toBeGreaterThan(0)
    expect(TAG_DOMAINS.length).toBeGreaterThan(0)
    expect(new Set(all).size).toBe(all.length)
  })

  it('every entry passes normalizeTag unchanged and is hyphenated, never spaced', () => {
    for (const t of all) {
      expect(normalizeTag(t), t).toBe(t)
      expect(t, t).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    }
  })

  it('the vocabulary has build as a task and media as a domain', () => {
    expect(TAG_TASKS).toContain('build')
    expect(TAG_DOMAINS).toContain('media')
    expect(TAG_TASKS).toContain('fix')
  })
})

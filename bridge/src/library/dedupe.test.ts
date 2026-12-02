import { describe, expect, it } from 'vitest'
import {
  compareSkills,
  comparePlugins,
  newest,
  normalizeProjectPath,
  parseSemver,
  parseTimestamp,
  type PluginCandidate,
  type SkillCandidate,
} from './dedupe'

const cand = (o: Partial<PluginCandidate>): PluginCandidate => ({
  version: '1.0.0',
  lastUpdated: null,
  rootOrder: 0,
  mtimeMs: 0,
  path: '/a',
  ...o,
})

describe('parseSemver', () => {
  it('accepts strict MAJOR.MINOR.PATCH only', () => {
    expect(parseSemver('1.2.3')).toEqual({ major: 1n, minor: 2n, patch: 3n })
    for (const v of ['v1.2.3', '1.2.3-beta', '1.2.3+b', '1.2', '1.2.3.4', '', 'unknown', null]) {
      expect(parseSemver(v)).toBeNull()
    }
  })
})

describe('parseTimestamp', () => {
  it('returns null for absent or unparsable values', () => {
    expect(parseTimestamp(null)).toBeNull()
    expect(parseTimestamp('not a date')).toBeNull()
    expect(parseTimestamp('2026-01-02T00:00:00Z')).toBe(Date.parse('2026-01-02T00:00:00Z'))
  })
})

describe('comparePlugins (E19 total order)', () => {
  const win = (list: PluginCandidate[]) => newest(list, comparePlugins)

  it('valid semver beats non-semver even when the other has a later lastUpdated', () => {
    const a = cand({ version: '0.0.1', path: '/semver' })
    const b = cand({ version: '2.0.0-rc1', lastUpdated: '2030-01-01T00:00:00Z', path: '/pre' })
    expect(win([b, a])?.path).toBe('/semver')
  })

  it('higher semver wins, numerically (1.10.0 > 1.9.0)', () => {
    const a = cand({ version: '1.9.0', path: '/9' })
    const b = cand({ version: '1.10.0', path: '/10' })
    expect(win([a, b])?.path).toBe('/10')
  })

  it('equal semver: later lastUpdated wins, null last, unparsable counts as null', () => {
    const old = cand({ lastUpdated: '2026-01-01T00:00:00Z', path: '/old', rootOrder: 0 })
    const recent = cand({ lastUpdated: '2026-06-01T00:00:00Z', path: '/new', rootOrder: 1 })
    const none = cand({ lastUpdated: null, path: '/none', rootOrder: 0 })
    const junk = cand({ lastUpdated: 'garbage', path: '/junk', rootOrder: 0 })
    expect(win([old, none, recent, junk])?.path).toBe('/new')
    expect(win([none, old])?.path).toBe('/old')
    expect(win([junk, none])?.path).toBe('/junk')
  })

  it('equal or both-null lastUpdated: earlier root wins before mtime (E18)', () => {
    const installed = cand({ rootOrder: 0, mtimeMs: 1, path: '/i' })
    const extra = cand({ rootOrder: 1, mtimeMs: 999, path: '/e' })
    expect(win([extra, installed])?.path).toBe('/i')
  })

  it('then later mtime, then path ascending', () => {
    const older = cand({ rootOrder: 1, mtimeMs: 1, path: '/a' })
    const newer = cand({ rootOrder: 1, mtimeMs: 2, path: '/b' })
    expect(win([older, newer])?.path).toBe('/b')
    const p1 = cand({ rootOrder: 1, mtimeMs: 2, path: '/b1' })
    const p2 = cand({ rootOrder: 1, mtimeMs: 2, path: '/b2' })
    expect(win([p2, p1])?.path).toBe('/b1')
  })

  it('winner is the same for every input order', () => {
    const list = [
      cand({ version: '1.0.0', lastUpdated: '2026-01-01T00:00:00Z', path: '/1' }),
      cand({ version: '1.0.0', lastUpdated: '2026-03-01T00:00:00Z', rootOrder: 2, path: '/2' }),
      cand({ version: null, path: '/3' }),
      cand({ version: '1.0.0', lastUpdated: '2026-03-01T00:00:00Z', rootOrder: 1, path: '/4' }),
    ]
    const [a, b, c, d] = list as [PluginCandidate, PluginCandidate, PluginCandidate, PluginCandidate]
    for (const p of [list, [...list].reverse(), [c, a, d, b], [d, c, b, a]]) expect(win(p)?.path).toBe('/4')
  })
})

describe('compareSkills (S15)', () => {
  const win = (l: SkillCandidate[]) => newest(l, compareSkills)

  it('later mtime first, then ~/.claude/skills before synced, then path', () => {
    expect(win([{ mtimeMs: 1, rootOrder: 0, path: '/u' }, { mtimeMs: 2, rootOrder: 1, path: '/s' }])?.path).toBe('/s')
    expect(win([{ mtimeMs: 2, rootOrder: 1, path: '/s' }, { mtimeMs: 2, rootOrder: 0, path: '/u' }])?.path).toBe('/u')
    expect(win([{ mtimeMs: 2, rootOrder: 0, path: '/b' }, { mtimeMs: 2, rootOrder: 0, path: '/a' }])?.path).toBe('/a')
  })
})

describe('normalizeProjectPath (E21)', () => {
  it('folds slash style and letter case', () => {
    expect(normalizeProjectPath('D:\\code\\AI\\Polaris')).toBe(normalizeProjectPath('d:/code/ai/polaris'))
  })
})

describe('newest', () => {
  it('returns undefined for an empty list', () => {
    expect(newest([], comparePlugins)).toBeUndefined()
  })
})

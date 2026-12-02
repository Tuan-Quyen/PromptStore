import { describe, expect, it } from 'vitest'
import {
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_ITEMS_PER_TURN,
  LIBRARY_MAX_REFS,
  LIBRARY_MAX_SKIPPED,
  LIBRARY_NAME,
  LibraryItemInput,
  LibraryItemInputs,
  PromptRef,
  PromptRefs,
  ScanResponse,
  ScannedItem,
  SkipScope,
  referenceText,
  refKey,
  type PromptRef as PromptRefT,
} from './library'

const pluginItem = {
  type: 'plugin',
  plugin: 'technical-team',
  marketplace: 'tt',
  name: 'technical-team',
  description: 'Team plugin',
  transport: null,
  details: {
    origin: '~/.claude/plugins',
    source: 'installed',
    version: '1.2.3',
    lastUpdated: '2026-12-01T00:00:00Z',
    scopes: [{ scope: 'user', projectPath: null }],
  },
}
const commandItem = {
  type: 'command',
  plugin: 'technical-team',
  marketplace: 'tt',
  name: 'feature',
  description: null,
  transport: null,
  details: { origin: '~/.claude/plugins' },
}
const mcpItem = {
  type: 'mcp',
  plugin: '',
  marketplace: '',
  name: 'github',
  description: null,
  transport: 'http',
  details: { origin: '~/.claude.json', source: 'user', projects: [] },
}

describe('referenceText (AC13-AC15)', () => {
  it('command -> /<plugin>:<name> (AC13)', () => {
    expect(referenceText({ type: 'command', plugin: 'technical-team', name: 'feature' })).toBe(
      '/technical-team:feature',
    )
  })

  it('skill with a plugin names the plugin (AC14)', () => {
    expect(referenceText({ type: 'skill', plugin: 'technical-team', name: 'review' })).toBe(
      'Use the "review" skill from the "technical-team" plugin.',
    )
  })

  it('standalone skill (AC15)', () => {
    expect(referenceText({ type: 'skill', plugin: '', name: 'sql-review' })).toBe(
      'Use the "sql-review" skill.',
    )
  })

  it('mcp server (AC15), plugin ignored', () => {
    expect(referenceText({ type: 'mcp', plugin: '', name: 'github' })).toBe('Use the "github" MCP server.')
    expect(referenceText({ type: 'mcp', plugin: 'p', name: 'github' })).toBe('Use the "github" MCP server.')
  })

  it('command without a plugin falls back to /<name>', () => {
    expect(referenceText({ type: 'command', plugin: '', name: 'feature' })).toBe('/feature')
  })

  it('keeps boundary-length names verbatim', () => {
    const name = 'a'.repeat(128)
    expect(referenceText({ type: 'command', plugin: 'p', name })).toBe(`/p:${name}`)
  })
})

describe('refKey', () => {
  it('is type + plugin + name; marketplace and description are not part of it', () => {
    const base: PromptRefT = { type: 'command', plugin: 'p', name: 'n' }
    expect(refKey(base)).toBe(refKey({ ...base, description: 'x', marketplace: 'm' } as PromptRefT))
  })

  it('differs when any part differs', () => {
    const keys = new Set([
      refKey({ type: 'command', plugin: 'p', name: 'n' }),
      refKey({ type: 'skill', plugin: 'p', name: 'n' }),
      refKey({ type: 'command', plugin: 'q', name: 'n' }),
      refKey({ type: 'command', plugin: 'p', name: 'm' }),
    ])
    expect(keys.size).toBe(4)
  })

  it('does not collide when parts shift across the boundary', () => {
    expect(refKey({ type: 'skill', plugin: 'ab', name: 'c' })).not.toBe(
      refKey({ type: 'skill', plugin: 'a', name: 'bc' }),
    )
  })
})

describe('LIBRARY_NAME', () => {
  it.each(['a', 'A1', 'technical-team', 'p.q_r:s@t-u', 'a'.repeat(128)])('accepts %s', (v) => {
    expect(LIBRARY_NAME.test(v)).toBe(true)
  })

  it.each(['', '-a', '.a', '_a', 'a b', 'a"b', 'a/b', 'a\\b', 'a\nb', 'a'.repeat(129), 'ä'])(
    'rejects %j',
    (v) => {
      expect(LIBRARY_NAME.test(v)).toBe(false)
    },
  )
})

describe('ScannedItem', () => {
  it.each([pluginItem, commandItem, mcpItem])('accepts a valid $type', (item) => {
    expect(ScannedItem.safeParse(item).success).toBe(true)
  })

  it('accepts plugin and standalone skills', () => {
    const skill = { ...commandItem, type: 'skill', details: { origin: '~/.claude/plugins' } }
    expect(ScannedItem.safeParse(skill).success).toBe(true)
    const standalone = {
      ...skill,
      plugin: '',
      marketplace: '',
      details: { origin: '~/.claude/skills/synced', source: 'synced' },
    }
    expect(ScannedItem.safeParse(standalone).success).toBe(true)
  })

  it('strips secret-bearing keys from an item and its details (AC3)', () => {
    const dirty = {
      ...mcpItem,
      url: 'https://x?key=abc',
      command: 'npx',
      args: ['--token', 't9'],
      env: { K: 'v7' },
      headers: { A: 'h' },
      details: { ...mcpItem.details, url: 'https://x?key=abc', env: { K: 'v7' } },
    }
    const out = ScannedItem.parse(dirty)
    const text = JSON.stringify(out)
    for (const leak of ['abc', 't9', 'v7', 'npx', 'url', 'command', 'args', 'env', 'headers']) {
      expect(text).not.toContain(leak)
    }
  })

  it('rejects an unknown type, a bad name, and a bad plugin or marketplace', () => {
    expect(ScannedItem.safeParse({ ...mcpItem, type: 'hook' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, name: 'bad name' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, plugin: 'a/b' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, marketplace: '-x' }).success).toBe(false)
  })

  it('rejects a plugin row whose plugin differs from its name', () => {
    expect(ScannedItem.safeParse({ ...pluginItem, plugin: 'other' }).success).toBe(false)
  })

  it('rejects a command without a plugin', () => {
    expect(ScannedItem.safeParse({ ...commandItem, plugin: '' }).success).toBe(false)
  })

  it('rejects a transport outside the enum and a transport on a non-mcp item', () => {
    expect(ScannedItem.safeParse({ ...mcpItem, transport: 'ws' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...commandItem, transport: 'http' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, transport: null }).success).toBe(true)
  })

  it('bounds the description at 500 and allows null', () => {
    expect(ScannedItem.safeParse({ ...mcpItem, description: 'x'.repeat(500) }).success).toBe(true)
    expect(ScannedItem.safeParse({ ...mcpItem, description: 'x'.repeat(501) }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, description: null }).success).toBe(true)
  })

  it('bounds scopes and projects at 20', () => {
    const scopes = (n: number) => Array.from({ length: n }, () => ({ scope: 'user', projectPath: null }))
    const projects = (n: number) => Array.from({ length: n }, (_, i) => `D:/p${i}`)
    expect(ScannedItem.safeParse({ ...pluginItem, details: { ...pluginItem.details, scopes: scopes(20) } }).success).toBe(true)
    expect(ScannedItem.safeParse({ ...pluginItem, details: { ...pluginItem.details, scopes: scopes(21) } }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, details: { ...mcpItem.details, projects: projects(20) } }).success).toBe(true)
    expect(ScannedItem.safeParse({ ...mcpItem, details: { ...mcpItem.details, projects: projects(21) } }).success).toBe(false)
  })

  it('requires details.origin', () => {
    expect(ScannedItem.safeParse({ ...commandItem, details: {} }).success).toBe(false)
  })
})

describe('SkipScope', () => {
  it.each([
    { kind: 'plugin', marketplace: 'm', plugin: 'p' },
    { kind: 'plugin', marketplace: '', plugin: 'p' },
    { kind: 'installed_plugins' },
    { kind: 'extra_dirs' },
    { kind: 'synced_plugins' },
    { kind: 'user_skills' },
    { kind: 'claude_json' },
    { kind: 'none' },
  ])('accepts %j', (scope) => {
    expect(SkipScope.safeParse(scope).success).toBe(true)
  })

  it('rejects an unknown kind and a plugin scope without a plugin', () => {
    expect(SkipScope.safeParse({ kind: 'everything' }).success).toBe(false)
    expect(SkipScope.safeParse({ kind: 'plugin', marketplace: 'm' }).success).toBe(false)
  })
})

describe('ScanResponse', () => {
  const ok = { items: [pluginItem, commandItem, mcpItem], skipped: [], truncated: false }

  it('accepts a valid response', () => {
    expect(ScanResponse.safeParse(ok).success).toBe(true)
  })

  it('accepts a skipped entry with a reason and scope, rejects an unknown reason', () => {
    const entry = { name: 'D:\\x', reason: 'not_found', scope: { kind: 'extra_dirs' } }
    expect(ScanResponse.safeParse({ ...ok, skipped: [entry] }).success).toBe(true)
    expect(ScanResponse.safeParse({ ...ok, skipped: [{ ...entry, reason: 'boom' }] }).success).toBe(false)
    expect(ScanResponse.safeParse({ ...ok, skipped: [{ name: 'x', reason: 'invalid' }] }).success).toBe(false)
  })

  it('caps items at 500 and skipped at 100', () => {
    const items = (n: number) => Array.from({ length: n }, () => mcpItem)
    expect(LIBRARY_MAX_ITEMS).toBe(500)
    expect(ScanResponse.safeParse({ ...ok, items: items(500) }).success).toBe(true)
    expect(ScanResponse.safeParse({ ...ok, items: items(501) }).success).toBe(false)
    const skip = { name: 'n', reason: 'invalid', scope: { kind: 'none' } }
    const skipped = (n: number) => Array.from({ length: n }, () => skip)
    expect(LIBRARY_MAX_SKIPPED).toBe(100)
    expect(ScanResponse.safeParse({ ...ok, skipped: skipped(100) }).success).toBe(true)
    expect(ScanResponse.safeParse({ ...ok, skipped: skipped(101) }).success).toBe(false)
  })

  it('requires truncated to be a boolean', () => {
    expect(ScanResponse.safeParse({ ...ok, truncated: undefined }).success).toBe(false)
  })
})

describe('PromptRef and LibraryItemInput', () => {
  it('PromptRef accepts command/skill/mcp and rejects plugin', () => {
    for (const type of ['command', 'skill', 'mcp']) {
      expect(PromptRef.safeParse({ type, plugin: '', name: 'n' }).success).toBe(true)
    }
    expect(PromptRef.safeParse({ type: 'plugin', plugin: 'p', name: 'p' }).success).toBe(false)
  })

  it('rejects a name or plugin that is not a LIBRARY_NAME (quote safety)', () => {
    expect(PromptRef.safeParse({ type: 'skill', plugin: '', name: 'a"b' }).success).toBe(false)
    expect(PromptRef.safeParse({ type: 'skill', plugin: 'a b', name: 'n' }).success).toBe(false)
  })

  it('LibraryItemInput adds a nullable description <= 500', () => {
    const ref = { type: 'mcp', plugin: '', name: 'github' }
    expect(LibraryItemInput.safeParse({ ...ref, description: null }).success).toBe(true)
    expect(LibraryItemInput.safeParse({ ...ref, description: 'x'.repeat(501) }).success).toBe(false)
    expect(LibraryItemInput.safeParse(ref).success).toBe(false)
  })

  it('LibraryItemInput strips unknown keys (marketplace, details)', () => {
    const out = LibraryItemInput.parse({
      type: 'mcp',
      plugin: '',
      name: 'github',
      description: null,
      marketplace: 'm',
      details: { origin: 'x' },
    })
    expect(Object.keys(out).sort()).toEqual(['description', 'name', 'plugin', 'type'])
  })
})

describe('PromptRefs and LibraryItemInputs', () => {
  const ref = (i: number): PromptRefT => ({ type: 'skill', plugin: '', name: `s${i}` })

  it('PromptRefs allows 50 and rejects 51', () => {
    expect(LIBRARY_MAX_REFS).toBe(50)
    expect(PromptRefs.safeParse(Array.from({ length: 50 }, (_, i) => ref(i))).success).toBe(true)
    expect(PromptRefs.safeParse(Array.from({ length: 51 }, (_, i) => ref(i))).success).toBe(false)
  })

  it('LibraryItemInputs allows 10 and rejects 11 (AC22)', () => {
    const item = (i: number) => ({ ...ref(i), description: null })
    expect(LIBRARY_MAX_ITEMS_PER_TURN).toBe(10)
    expect(LibraryItemInputs.safeParse(Array.from({ length: 10 }, (_, i) => item(i))).success).toBe(true)
    expect(LibraryItemInputs.safeParse(Array.from({ length: 11 }, (_, i) => item(i))).success).toBe(false)
    expect(LibraryItemInputs.safeParse([]).success).toBe(true)
  })

  it('rejects a duplicate identity in both lists', () => {
    expect(PromptRefs.safeParse([ref(1), ref(1)]).success).toBe(false)
    expect(LibraryItemInputs.safeParse([{ ...ref(1), description: null }, { ...ref(1), description: 'x' }]).success).toBe(false)
  })

  it('same name with a different type or plugin is not a duplicate', () => {
    expect(
      PromptRefs.safeParse([
        { type: 'skill', plugin: '', name: 'x' },
        { type: 'mcp', plugin: '', name: 'x' },
        { type: 'skill', plugin: 'p', name: 'x' },
      ]).success,
    ).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import {
  LIBRARY_MAX_DROP_ENTRIES,
  LIBRARY_MAX_ARGUMENT_HINT,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_ITEMS_PER_TURN,
  LIBRARY_MAX_REFS,
  LIBRARY_MAX_REPO_FILES,
  LIBRARY_MAX_REPO_PLUGINS,
  LIBRARY_MAX_SKIPPED,
  LIBRARY_NAME,
  LibraryItemDraft,
  LibraryItemInput,
  LibraryCatalog,
  LibraryItemInputs,
  PromptRef,
  PromptRefs,
  ScanResponse,
  ScannedItem,
  referenceText,
  refKey,
  type PromptRef as PromptRefT,
} from './library'

const commandItem = { type: 'command', plugin: 'technical-team', name: 'feature', description: null, transport: null }
const skillItem = { type: 'skill', plugin: '', name: 'sql-review', description: 'Review SQL', transport: null }
const mcpItem = { type: 'mcp', plugin: '', name: 'github', description: null, transport: 'http' }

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

describe('LibraryItemDraft (AC2, AC4)', () => {
  it('LibraryItemDraft refuses a command without plugin and a description over 500', () => {
    expect(LibraryItemDraft.safeParse({ ...commandItem, plugin: '' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...mcpItem, description: 'x'.repeat(501) }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...mcpItem, description: 'x'.repeat(500) }).success).toBe(true)
    expect(LibraryItemDraft.safeParse(commandItem).success).toBe(true)
  })

  it('names the plugin field when a command has none', () => {
    const r = LibraryItemDraft.safeParse({ ...commandItem, plugin: '' })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]?.path).toEqual(['plugin'])
  })

  it('accepts a skill or mcp with an empty plugin, a null description and a null transport', () => {
    expect(LibraryItemDraft.safeParse(skillItem).success).toBe(true)
    expect(LibraryItemDraft.safeParse({ ...mcpItem, transport: null }).success).toBe(true)
  })

  it('refuses a bad or empty name, a bad plugin, an unknown type and a bad transport', () => {
    expect(LibraryItemDraft.safeParse({ ...mcpItem, name: 'bad name!' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...mcpItem, name: '' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...skillItem, plugin: 'a/b' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...mcpItem, type: 'plugin' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...mcpItem, transport: 'ws' }).success).toBe(false)
  })

  it('requires description and transport to be present (null = none)', () => {
    const noDescription = { type: mcpItem.type, plugin: mcpItem.plugin, name: mcpItem.name, transport: mcpItem.transport }
    const noTransport = { type: mcpItem.type, plugin: mcpItem.plugin, name: mcpItem.name, description: mcpItem.description }
    expect(LibraryItemDraft.safeParse(noDescription).success).toBe(false)
    expect(LibraryItemDraft.safeParse(noTransport).success).toBe(false)
  })

  it('never carries marketplace, details or user_id out of a parse', () => {
    const out = LibraryItemDraft.parse({ ...mcpItem, marketplace: 'm', details: { origin: 'x' }, user_id: 'u' })
    expect(Object.keys(out).sort()).toEqual(['description', 'name', 'plugin', 'transport', 'type'])
  })
})

describe('LibraryItemDraft transport rule', () => {
  it('only an mcp item may carry a transport', () => {
    expect(LibraryItemDraft.safeParse({ ...skillItem, transport: 'http' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...commandItem, transport: 'stdio' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...mcpItem, transport: 'sse' }).success).toBe(true)
    expect(LibraryItemDraft.safeParse({ ...skillItem, transport: null }).success).toBe(true)
  })
})

describe('ScannedItem (AC14)', () => {
  it.each([commandItem, skillItem, mcpItem])('accepts a valid $type', (item) => {
    expect(ScannedItem.safeParse(item).success).toBe(true)
  })

  it.each(['url', 'command', 'args', 'env', 'headers', 'marketplace', 'details'])(
    'rejects an item carrying %s',
    (key) => {
      expect(ScannedItem.safeParse({ ...mcpItem, [key]: 'https://x?key=abc' }).success).toBe(false)
    },
  )

  it('rejects an unknown type (plugin rows are gone), a bad name and a bad plugin', () => {
    expect(ScannedItem.safeParse({ ...mcpItem, type: 'hook' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, type: 'plugin' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, name: 'bad name' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, plugin: 'a/b' }).success).toBe(false)
  })

  it('rejects a command without a plugin', () => {
    expect(ScannedItem.safeParse({ ...commandItem, plugin: '' }).success).toBe(false)
  })

  it('rejects a transport outside the enum and a transport on a non-mcp item', () => {
    expect(ScannedItem.safeParse({ ...mcpItem, transport: 'ws' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...commandItem, transport: 'http' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...skillItem, transport: 'stdio' }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, transport: null }).success).toBe(true)
  })

  it('bounds the description at 500 and allows null', () => {
    expect(ScannedItem.safeParse({ ...mcpItem, description: 'x'.repeat(500) }).success).toBe(true)
    expect(ScannedItem.safeParse({ ...mcpItem, description: 'x'.repeat(501) }).success).toBe(false)
    expect(ScannedItem.safeParse({ ...mcpItem, description: null }).success).toBe(true)
  })
})

describe('ScanResponse', () => {
  const ok = { items: [commandItem, skillItem, mcpItem], skipped: [], truncated: false }

  it('accepts a valid response', () => {
    expect(ScanResponse.safeParse(ok).success).toBe(true)
  })

  it('accepts a skipped entry with a source and reason, rejects an unknown source or reason', () => {
    const entry = { source: 'installed_plugins', reason: 'not_found' }
    expect(ScanResponse.safeParse({ ...ok, skipped: [entry] }).success).toBe(true)
    for (const source of ['installed_plugins', 'user_skills', 'claude_json']) {
      expect(ScanResponse.safeParse({ ...ok, skipped: [{ ...entry, source }] }).success).toBe(true)
    }
    expect(ScanResponse.safeParse({ ...ok, skipped: [{ ...entry, source: 'extra_dirs' }] }).success).toBe(false)
    expect(ScanResponse.safeParse({ ...ok, skipped: [{ ...entry, reason: 'boom' }] }).success).toBe(false)
    expect(ScanResponse.safeParse({ ...ok, skipped: [{ source: 'claude_json' }] }).success).toBe(false)
  })

  it('caps items at 500 and skipped at 100', () => {
    const items = (n: number) => Array.from({ length: n }, () => mcpItem)
    expect(LIBRARY_MAX_ITEMS).toBe(500)
    expect(ScanResponse.safeParse({ ...ok, items: items(500) }).success).toBe(true)
    expect(ScanResponse.safeParse({ ...ok, items: items(501) }).success).toBe(false)
    const skip = { source: 'claude_json', reason: 'invalid' }
    const skipped = (n: number) => Array.from({ length: n }, () => skip)
    expect(LIBRARY_MAX_SKIPPED).toBe(100)
    expect(ScanResponse.safeParse({ ...ok, skipped: skipped(100) }).success).toBe(true)
    expect(ScanResponse.safeParse({ ...ok, skipped: skipped(101) }).success).toBe(false)
  })

  it('rejects an unknown top-level key', () => {
    expect(ScanResponse.safeParse({ ...ok, found: true }).success).toBe(false)
    expect(ScanResponse.safeParse({ ...ok, plugins: [] }).success).toBe(false)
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

describe('argument_hint (AC3)', () => {
  it('limit is 200', () => expect(LIBRARY_MAX_ARGUMENT_HINT).toBe(200))
  it('draft, scanned item and catalog item accept null, absent and <= 200', () => {
    for (const schema of [LibraryItemDraft, ScannedItem, LibraryItemInput]) {
      const ok = (extra: object) => schema.safeParse({ ...skillItem, ...extra }).success
      expect(ok({ argument_hint: null })).toBe(true)
      expect(ok({ argument_hint: '[file]' })).toBe(true)
      expect(ok({ argument_hint: 'x'.repeat(200) })).toBe(true)
      expect(ok({})).toBe(true)
      expect(ok({ argument_hint: 'x'.repeat(201) })).toBe(false)
      expect(ok({ argument_hint: 5 })).toBe(false)
    }
  })
  it('ScannedItem stays strict', () => {
    expect(ScannedItem.safeParse({ ...skillItem, argument_hint: null, url: 'https://x' }).success).toBe(false)
  })
  it('LibraryItemInput keeps argument_hint when parsed', () => {
    const out = LibraryItemInput.parse({ type: 'command', plugin: 'p', name: 'n', description: null, argument_hint: '[a]' })
    expect(out.argument_hint).toBe('[a]')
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

  it('LibraryCatalog allows 500 and rejects 501 and duplicates', () => {
    const item = (i: number) => ({ ...ref(i), description: null })
    expect(LibraryCatalog.safeParse(Array.from({ length: 500 }, (_, i) => item(i))).success).toBe(true)
    expect(LibraryCatalog.safeParse(Array.from({ length: 501 }, (_, i) => item(i))).success).toBe(false)
    expect(LibraryCatalog.safeParse([item(1), item(1)]).success).toBe(false)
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

describe('Add-by-drop caps', () => {
  it('names the drop and repo limits of the design', () => {
    expect([LIBRARY_MAX_DROP_ENTRIES, LIBRARY_MAX_REPO_PLUGINS, LIBRARY_MAX_REPO_FILES]).toEqual([500, 50, 300])
  })
})

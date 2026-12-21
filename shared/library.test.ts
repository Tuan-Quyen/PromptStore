import { describe, expect, it } from 'vitest'
import {
  LIBRARY_MAX_ARGUMENT_HINT,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_ITEMS_PER_TURN,
  LIBRARY_MAX_CONNECTOR_NAME,
  LIBRARY_MAX_REFS,
  LIBRARY_MAX_SKIPPED,
  LIBRARY_NAME,
  LibraryItemDraft,
  LibraryItemInput,
  LibraryItemInputs,
  LibraryType,
  RefType,
  PromptRef,
  PromptRefs,
  referenceText,
  callLine,
  LinkRef,
  LinkRefs,
  refKey,
  type PromptRef as PromptRefT,
} from './library'
import { LibraryScan, scanEntryCount } from './libraryScan'

const commandItem = {
  type: 'command',
  plugin: 'technical-team',
  name: 'feature',
  description: null,
}
const skillItem = {
  type: 'skill',
  plugin: '',
  name: 'sql-review',
  description: 'Review SQL',
}
/** A stored or sent mcp item: the Library no longer produces or accepts one (ADR-0019). */
const mcpItem = {
  type: 'mcp',
  plugin: '',
  name: 'github',
  description: null,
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

  it('legacy mcp ref (stored prompts and sessions only), plugin ignored', () => {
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
    expect(LibraryItemDraft.safeParse({ ...skillItem, description: 'x'.repeat(501) }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...skillItem, description: 'x'.repeat(500) }).success).toBe(true)
    expect(LibraryItemDraft.safeParse(commandItem).success).toBe(true)
  })

  it('rejects type mcp', () => {
    expect(LibraryType.options).toEqual(['command', 'skill'])
    expect(LibraryItemDraft.safeParse(mcpItem).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...mcpItem, plugin: 'p' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ type: 'mcp', plugin: '', name: 'github', description: null }).success).toBe(false)
  })

  it('names the plugin field when a command has none', () => {
    const r = LibraryItemDraft.safeParse({ ...commandItem, plugin: '' })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]?.path).toEqual(['plugin'])
  })

  it('accepts a skill with an empty plugin and a null description', () => {
    expect(LibraryItemDraft.safeParse(skillItem).success).toBe(true)
    expect(LibraryItemDraft.safeParse({ ...skillItem, description: null }).success).toBe(true)
  })

  it('refuses a bad or empty name, a bad plugin and an unknown type', () => {
    expect(LibraryItemDraft.safeParse({ ...skillItem, name: 'bad name!' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...skillItem, name: '' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...skillItem, plugin: 'a/b' }).success).toBe(false)
    expect(LibraryItemDraft.safeParse({ ...skillItem, type: 'plugin' }).success).toBe(false)
  })

  it('requires description to be present (null = none)', () => {
    const noDescription = { type: skillItem.type, plugin: skillItem.plugin, name: skillItem.name }
    expect(LibraryItemDraft.safeParse(noDescription).success).toBe(false)
  })

  it('has no transport: a stray key is dropped from a parse', () => {
    const out = LibraryItemDraft.parse({ ...skillItem, transport: 'http' })
    expect('transport' in out).toBe(false)
  })

  it('never carries marketplace, details or user_id out of a parse', () => {
    const out = LibraryItemDraft.parse({ ...skillItem, marketplace: 'm', details: { origin: 'x' }, user_id: 'u' })
    expect(Object.keys(out).sort()).toEqual(['description', 'name', 'plugin', 'type'])
  })
})

describe('LibraryScan (ADR-0022)', () => {
  const plugin = {
    name: 'technical-team',
    marketplace: 'mk',
    description: null,
    disabled: false,
    commands: [{ name: 'feature', description: null, argument_hint: '<ticket>' }],
    skills: [{ name: 'sql-review', description: 'Review SQL' }],
    mcpServers: [{ name: 'db' }],
  }
  const ok = {
    skills: [{ name: 'sql-review', description: 'Review SQL' }],
    plugins: [plugin],
    mcpServers: [{ name: 'github' }],
    claudeAiConnectors: [{ name: 'claude.ai Google Drive' }],
    skipped: [],
    truncated: false,
  }

  it('accepts a valid scan and an empty one', () => {
    expect(LibraryScan.safeParse(ok).success).toBe(true)
    expect(LibraryScan.safeParse({ ...ok, skills: [], plugins: [], mcpServers: [], claudeAiConnectors: [] }).success).toBe(true)
  })

  it.each(['url', 'command', 'args', 'env', 'headers', 'type', 'transport'])('an MCP entry carrying %s is rejected', (key) => {
    const secret = { name: 'github', [key]: 'https://x?key=abc' }
    expect(LibraryScan.safeParse({ ...ok, mcpServers: [secret] }).success).toBe(false)
    expect(LibraryScan.safeParse({ ...ok, plugins: [{ ...plugin, mcpServers: [secret] }] }).success).toBe(false)
  })

  it('every object is strict: an unknown key is an error', () => {
    expect(LibraryScan.safeParse({ ...ok, items: [] }).success).toBe(false)
    expect(LibraryScan.safeParse({ ...ok, skills: [{ ...ok.skills[0], origins: [] }] }).success).toBe(false)
    expect(LibraryScan.safeParse({ ...ok, plugins: [{ ...plugin, installPath: '/x' }] }).success).toBe(false)
    expect(LibraryScan.safeParse({ ...ok, claudeAiConnectors: [{ name: 'claude.ai X', url: 'u' }] }).success).toBe(false)
  })

  it('requires every group and truncated', () => {
    for (const key of ['skills', 'plugins', 'mcpServers', 'claudeAiConnectors', 'skipped', 'truncated']) {
      const rest: Record<string, unknown> = { ...ok }
      delete rest[key]
      expect(LibraryScan.safeParse(rest).success, key).toBe(false)
    }
  })

  it('names are Library names, descriptions are <= 500, a command hint <= 200', () => {
    expect(LibraryScan.safeParse({ ...ok, skills: [{ name: 'bad name', description: null }] }).success).toBe(false)
    expect(LibraryScan.safeParse({ ...ok, plugins: [{ ...plugin, marketplace: 'a/b' }] }).success).toBe(false)
    expect(LibraryScan.safeParse({ ...ok, skills: [{ name: 's', description: 'x'.repeat(501) }] }).success).toBe(false)
    const cmd = (argument_hint: string | null) => ({ ...plugin, commands: [{ name: 'c', description: null, argument_hint }] })
    expect(LibraryScan.safeParse({ ...ok, plugins: [cmd('x'.repeat(200))] }).success).toBe(true)
    expect(LibraryScan.safeParse({ ...ok, plugins: [cmd('x'.repeat(201))] }).success).toBe(false)
  })

  it('a connector is a trimmed printable display name <= 128; spaces are allowed', () => {
    const c = (name: string) => LibraryScan.safeParse({ ...ok, claudeAiConnectors: [{ name }] }).success
    expect(c('claude.ai Mermaid Chart')).toBe(true)
    expect(c('x'.repeat(LIBRARY_MAX_CONNECTOR_NAME))).toBe(true)
    expect(c('x'.repeat(LIBRARY_MAX_CONNECTOR_NAME + 1))).toBe(false)
    for (const bad of ['', ' lead', 'trail ', 'a\x00b', 'a' + String.fromCharCode(0x202e) + 'b']) expect(c(bad), JSON.stringify(bad)).toBe(false)
  })

  it('skipped sources include claude_json; unknown source or reason is rejected', () => {
    const entry = { source: 'claude_json', reason: 'invalid' }
    expect(LibraryScan.safeParse({ ...ok, skipped: [entry] }).success).toBe(true)
    for (const source of ['installed_plugins', 'user_skills', 'claude_settings']) {
      expect(LibraryScan.safeParse({ ...ok, skipped: [{ ...entry, source }] }).success).toBe(true)
    }
    for (const source of ['projects', 'plugin_json', 'extra_dirs']) {
      expect(LibraryScan.safeParse({ ...ok, skipped: [{ ...entry, source }] }).success).toBe(false)
    }
    expect(LibraryScan.safeParse({ ...ok, skipped: [{ ...entry, reason: 'boom' }] }).success).toBe(false)
    expect(LibraryScan.safeParse({ ...ok, skipped: [{ source: 'user_skills' }] }).success).toBe(false)
  })

  it('caps skipped at 100 and all entries together at 500', () => {
    const skip = { source: 'user_skills', reason: 'invalid' }
    expect(LIBRARY_MAX_SKIPPED).toBe(100)
    expect(LibraryScan.safeParse({ ...ok, skipped: Array.from({ length: 100 }, () => skip) }).success).toBe(true)
    expect(LibraryScan.safeParse({ ...ok, skipped: Array.from({ length: 101 }, () => skip) }).success).toBe(false)
    const skills = (n: number) => Array.from({ length: n }, (_, i) => ({ name: 's' + i, description: null }))
    const servers = (n: number) => Array.from({ length: n }, (_, i) => ({ name: 'm' + i }))
    expect(LIBRARY_MAX_ITEMS).toBe(500)
    const base = { ...ok, plugins: [], claudeAiConnectors: [] }
    expect(LibraryScan.safeParse({ ...base, skills: skills(300), mcpServers: servers(200) }).success).toBe(true)
    expect(LibraryScan.safeParse({ ...base, skills: skills(300), mcpServers: servers(201) }).success).toBe(false)
    expect(scanEntryCount({ ...ok, skills: skills(2), mcpServers: servers(3) })).toBe(2 + 3 + 1 + 3)
  })
})

describe('PromptRef and LibraryItemInput', () => {
  it('PromptRef accepts command/skill and a legacy mcp ref, rejects plugin', () => {
    expect(RefType.options).toEqual(['command', 'skill', 'mcp'])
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
    const ref = { type: 'skill', plugin: '', name: 'github' }
    expect(LibraryItemInput.safeParse({ ...ref, description: null }).success).toBe(true)
    expect(LibraryItemInput.safeParse({ ...ref, description: 'x'.repeat(501) }).success).toBe(false)
    expect(LibraryItemInput.safeParse(ref).success).toBe(false)
  })

  it('LibraryItemInput strips unknown keys (marketplace, details)', () => {
    const out = LibraryItemInput.parse({
      type: 'skill',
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
  it('draft and catalog item accept null, absent and <= 200', () => {
    for (const schema of [LibraryItemDraft, LibraryItemInput]) {
      const ok = (extra: object) => schema.safeParse({ ...skillItem, ...extra }).success
      expect(ok({ argument_hint: null })).toBe(true)
      expect(ok({ argument_hint: '[file]' })).toBe(true)
      expect(ok({ argument_hint: 'x'.repeat(200) })).toBe(true)
      expect(ok({})).toBe(true)
      expect(ok({ argument_hint: 'x'.repeat(201) })).toBe(false)
      expect(ok({ argument_hint: 5 })).toBe(false)
    }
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

  it('stored mcp refs and session items still parse', () => {
    const legacy = { type: 'mcp', plugin: '', name: 'github' }
    expect(PromptRefs.safeParse([legacy]).success).toBe(true)
    expect(LibraryItemInputs.safeParse([{ ...legacy, description: null }]).success).toBe(true)
  })

  it('the turn catalog is gone from the module (ADR-0023)', async () => {
    const mod: Record<string, unknown> = await import('./library')
    expect('LibraryCatalog' in mod).toBe(false)
    expect('LibraryCatalogItem' in mod).toBe(false)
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

describe('LinkRef and callLine (DICT-AC4)', () => {
  it('LinkRef takes skill, plugin and mcp, never a command, and carries no description', () => {
    expect(LinkRef.safeParse({ type: 'skill', plugin: '', name: 'sql-review' }).success).toBe(true)
    expect(LinkRef.safeParse({ type: 'skill', plugin: 'tt', name: 'x' }).success).toBe(true)
    expect(LinkRef.safeParse({ type: 'plugin', plugin: '', name: 'technical-team' }).success).toBe(true)
    expect(LinkRef.safeParse({ type: 'mcp', plugin: '', name: 'github' }).success).toBe(true)
    expect(LinkRef.safeParse({ type: 'command', plugin: 'tt', name: 'feature' }).success).toBe(false)
    expect(LinkRef.safeParse({ type: 'skill', plugin: '', name: 'x', description: 'd' }).success).toBe(false)
    expect(LinkRef.safeParse({ type: 'skill', plugin: '', name: 'bad name' }).success).toBe(false)
  })
  it('LinkRefs: at most 5, no duplicate identity', () => {
    const s = (i: number) => ({ type: 'skill', plugin: '', name: `s${i}` })
    expect(LinkRefs.safeParse(Array.from({ length: 5 }, (_, i) => s(i))).success).toBe(true)
    expect(LinkRefs.safeParse(Array.from({ length: 6 }, (_, i) => s(i))).success).toBe(false)
    expect(LinkRefs.safeParse([s(1), s(1)]).success).toBe(false)
  })
  it('callLine is one line per form', () => {
    expect(callLine({ type: 'skill', plugin: '', name: 'sql-review' })).toBe('Use the Skill tool: sql-review')
    expect(callLine({ type: 'skill', plugin: 'tt', name: 'sql-review' })).toBe('Use the Skill tool: tt:sql-review')
    expect(callLine({ type: 'plugin', plugin: '', name: 'technical-team' })).toBe('Use the plugin: technical-team')
    expect(callLine({ type: 'mcp', plugin: '', name: 'github' })).toBe('Use the MCP server: github')
  })
  it('callLine never contains a newline for any valid name', () => {
    for (const type of ['skill', 'plugin', 'mcp'] as const) expect(callLine({ type, plugin: 'p', name: 'n' })).not.toMatch(/[\r\n]/)
  })
})

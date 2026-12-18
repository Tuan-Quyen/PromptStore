import { describe, expect, it } from 'vitest'
import { referenceText, type LibraryScan, type PromptRef } from '@shared/library'
import { emptyScan, scanOfRows } from './fakeScan'
import {
  buildLibraryView,
  buildMirror,
  copiedMessage,
  countMissing,
  flattenScan,
  mirrorCounts,
  refStatus,
  usedRefs,
  type LibraryRow,
} from './model'

let seq = 0
function row(over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow {
  seq += 1
  return { id: `id-${seq}`, plugin: '', description: null, argument_hint: null, disabled: false, ...over }
}

const ref = (type: PromptRef['type'], name: string, plugin = ''): PromptRef => ({ type, plugin, name })

const SCAN: LibraryScan = {
  ...emptyScan(),
  skills: [
    { name: 'sql-review', description: 'Review SQL' },
    { name: 'pdf', description: 'Read PDFs' },
  ],
  plugins: [
    {
      name: 'tt',
      marketplace: 'm',
      description: 'Team',
      disabled: true,
      commands: [{ name: 'feature', description: 'Run a feature', argument_hint: '[idea]' }],
      skills: [{ name: 'review', description: 'Review code' }],
      mcpServers: [{ name: 'browser' }],
    },
  ],
  mcpServers: [{ name: 'github' }, { name: 'browser' }],
  claudeAiConnectors: [{ name: 'claude.ai Gmail' }],
}

describe('flattenScan (ADR-0022)', () => {
  const rows = flattenScan(SCAN)
  const keys = rows.map((r) => r.id)

  it('lists skills, plugin commands and skills, and every MCP name; a plugin and a connector are not entries', () => {
    expect(keys.sort()).toEqual(['command|tt|feature', 'mcp||browser', 'mcp||github', 'mcp|tt|browser', 'skill|tt|review', 'skill||pdf', 'skill||sql-review'].sort())
  })

  it('a plugin item carries the plugin, its turned-off flag and the argument hint; a user entry is not turned off', () => {
    expect(rows.find((r) => r.id === 'command|tt|feature')).toMatchObject({ plugin: 'tt', disabled: true, argument_hint: '[idea]', description: 'Run a feature' })
    expect(rows.find((r) => r.id === 'skill||pdf')).toMatchObject({ plugin: '', disabled: false })
    expect(rows.find((r) => r.id === 'mcp||github')).toMatchObject({ type: 'mcp', plugin: '', description: null })
  })

  it('an MCP entry has no field beyond its name: no command, args, url, env or headers', () => {
    expect(Object.keys(rows.find((r) => r.id === 'mcp||github')!).sort()).toEqual(['description', 'disabled', 'id', 'name', 'plugin', 'type'])
  })

  it('is empty for an empty scan', () => {
    expect(flattenScan(emptyScan())).toEqual([])
  })
})

describe('refStatus (LMAN-AC22, ADR-0022)', () => {
  const library = flattenScan(SCAN)

  it('is unknown while the scan is loading or failed (undefined): no false "missing"', () => {
    expect(refStatus(ref('mcp', 'github'), undefined)).toBe('unknown')
    expect(countMissing([ref('mcp', 'github'), ref('skill', 'zzz')], undefined)).toBe(0)
  })

  it("is present when an entry has the ref's type + plugin + name (its refKey), MCP included", () => {
    expect(refStatus(ref('command', 'feature', 'tt'), library)).toBe('present')
    expect(refStatus(ref('skill', 'pdf'), library)).toBe('present')
    expect(refStatus(ref('mcp', 'github'), library)).toBe('present')
  })

  it('is missing when a complete scan has no such entry, and when it is empty', () => {
    expect(refStatus(ref('skill', 'never-added'), library, SCAN)).toBe('missing')
    expect(refStatus(ref('skill', 'x'), [], emptyScan())).toBe('missing')
  })

  it('matches on type and plugin too: same name, other type or plugin is another item', () => {
    expect(refStatus(ref('skill', 'pdf', 'tt'), library)).toBe('missing')
    expect(refStatus(ref('command', 'feature', 'other'), library)).toBe('missing')
    expect(refStatus(ref('command', 'feature', ''), library)).toBe('missing')
  })

  it('an absent ref is unknown, never missing, when its source was skipped or the scan was cut short', () => {
    const skipped = (source: LibraryScan['skipped'][number]['source']): LibraryScan => ({ ...emptyScan(), skipped: [{ source, reason: 'unreadable' }] })
    expect(refStatus(ref('skill', 'a'), [], skipped('user_skills'))).toBe('unknown')
    expect(refStatus(ref('skill', 'a', 'p'), [], skipped('installed_plugins'))).toBe('unknown')
    expect(refStatus(ref('command', 'a', 'p'), [], skipped('installed_plugins'))).toBe('unknown')
    expect(refStatus(ref('mcp', 'a'), [], skipped('claude_json'))).toBe('unknown')
    expect(refStatus(ref('skill', 'a'), [], { ...emptyScan(), truncated: true })).toBe('unknown')
    // another source skipped: this one was read in full
    expect(refStatus(ref('skill', 'a'), [], skipped('claude_json'))).toBe('missing')
    // what the scan did read is still present
    expect(refStatus(ref('skill', 'pdf'), library, { ...SCAN, truncated: true })).toBe('present')
  })

  it('countMissing counts only the missing refs of a complete scan', () => {
    const refs = [ref('skill', 'pdf'), ref('skill', 'removed'), ref('skill', 'removed-too')]
    expect(countMissing(refs, library, SCAN)).toBe(2)
    expect(countMissing(refs, library, { ...SCAN, truncated: true })).toBe(0)
    expect(countMissing([], library, SCAN)).toBe(0)
  })
})

describe('copiedMessage (LIB-AC17, LIB-AC32)', () => {
  it('is the plain toast when nothing is missing or unknown, and names the count otherwise', () => {
    expect(copiedMessage(0)).toBe('Copied')
    expect(copiedMessage(1)).toBe('Copied. 1 referenced item is missing')
    expect(copiedMessage(2)).toBe('Copied. 2 referenced items are missing')
  })
})

describe('buildMirror (the Library page)', () => {
  it('Skills, Plugins, MCP servers and connectors, each sorted by name; plugin MCP names join the MCP servers', () => {
    const m = buildMirror(SCAN)
    expect(m.skills.map((r) => r.name)).toEqual(['pdf', 'sql-review'])
    expect(m.plugins.map((p) => [p.name, p.commands.length, p.skills.length, p.commandTotal, p.skillTotal, p.hit])).toEqual([['tt', 1, 1, 1, 1, false]])
    expect(m.mcp.map((r) => r.id)).toEqual(['mcp||browser', 'mcp|tt|browser', 'mcp||github'])
    expect(m.connectors).toEqual([{ name: 'claude.ai Gmail' }])
    expect(m.matches).toBe(2 + 1 + 3 + 1)
  })

  it('counts each type over the whole scan', () => {
    expect(mirrorCounts(SCAN)).toEqual({ all: 7, skill: 2, plugin: 1, mcp: 3, claude_ai: 1 })
  })

  it('search is case-insensitive on name and description; a hit inside a plugin keeps only the matching children and opens it', () => {
    for (const q of ['rev', 'REV', ' Rev ']) {
      const m = buildMirror(SCAN, q)
      expect(m.skills.map((r) => r.name)).toEqual(['sql-review'])
      expect(m.plugins).toHaveLength(1)
      expect(m.plugins[0]).toMatchObject({ hit: true, commandTotal: 1 })
      expect(m.plugins[0].commands).toEqual([])
      expect(m.plugins[0].skills.map((r) => r.name)).toEqual(['review'])
      expect(m.mcp).toEqual([])
      expect(m.matches).toBe(2)
    }
  })

  it('a plugin whose own name or description matches keeps all its children and stays closed', () => {
    const m = buildMirror(SCAN, 'team')
    expect(m.plugins[0]).toMatchObject({ name: 'tt', hit: false })
    expect(m.plugins[0].commands).toHaveLength(1)
    expect(m.plugins[0].skills).toHaveLength(1)
  })

  it('the type chip keeps one section; a search with no hit leaves none', () => {
    expect(buildMirror(SCAN, '', 'skill')).toMatchObject({ plugins: [], mcp: [], connectors: [] })
    expect(buildMirror(SCAN, '', 'claude_ai').matches).toBe(1)
    expect(buildMirror(SCAN, 'zzz').matches).toBe(0)
  })

  it('does not change its input', () => {
    const copy = structuredClone(SCAN)
    buildMirror(SCAN, 'rev')
    expect(SCAN).toEqual(copy)
  })

  it('scanOfRows round-trips through flattenScan', () => {
    const rows = flattenScan(SCAN)
    expect(flattenScan(scanOfRows(rows)).map((r) => r.id).sort()).toEqual(rows.map((r) => r.id).sort())
  })
})

describe('buildLibraryView (the picker: two flat sections)', () => {
  const rows = [
    row({ type: 'skill', name: 'sql-review', description: 'Review SQL' }),
    row({ type: 'skill', name: 'pdf', description: 'Read PDFs' }),
    row({ type: 'command', plugin: 'tt', name: 'feature', description: 'Run a feature' }),
    row({ type: 'command', plugin: 'tt', name: 'review', description: 'Review code' }),
  ]

  it('Commands and Skills, each sorted by name; the plugin stays a field of the row', () => {
    const view = buildLibraryView(rows)
    expect(view.commands.map((r) => r.name)).toEqual(['feature', 'review'])
    expect(view.commands.every((r) => r.plugin === 'tt')).toBe(true)
    expect(view.skills.map((r) => r.name)).toEqual(['pdf', 'sql-review'])
    expect(view.matches).toBe(rows.length)
    expect(Object.keys(view).sort()).toEqual(['commands', 'matches', 'skills'])
  })

  it('same name, different plugin: both stay, ordered by plugin then id', () => {
    const view = buildLibraryView([
      row({ type: 'command', plugin: 'b', name: 'go' }),
      row({ type: 'command', plugin: 'a', name: 'go' }),
    ])
    expect(view.commands.map((r) => r.plugin)).toEqual(['a', 'b'])
  })

  it('search "rev" is case-insensitive on name and description', () => {
    for (const q of ['rev', 'REV', ' Rev ']) {
      const view = buildLibraryView(rows, q)
      expect(view.commands.map((r) => r.name)).toEqual(['review'])
      expect(view.skills.map((r) => r.name)).toEqual(['sql-review'])
      expect(view.matches).toBe(2)
    }
  })

  it('matches the description too, and no match leaves empty sections', () => {
    const view = buildLibraryView(rows, 'pdfs')
    expect(view.skills.map((r) => r.name)).toEqual(['pdf'])
    expect(view.matches).toBe(1)
    expect(buildLibraryView(rows, 'zzz')).toEqual({ commands: [], skills: [], matches: 0 })
  })

  it('an empty or blank query shows everything; an empty Library has empty sections', () => {
    expect(buildLibraryView(rows, '   ').matches).toBe(rows.length)
    expect(buildLibraryView([])).toEqual({ commands: [], skills: [], matches: 0 })
  })

  it('a legacy plugin row is in no section', () => {
    const legacy = { ...row({ type: 'skill', name: 'tt' }), type: 'plugin' } as unknown as LibraryRow
    expect(buildLibraryView([legacy]).matches).toBe(0)
  })

  it('does not change its input', () => {
    const copy = structuredClone(rows)
    buildLibraryView(rows, 'rev')
    expect(rows).toEqual(copy)
  })
})


describe('usedRefs (design S9, S14)', () => {
  const feature = ref('command', 'feature', 'p')
  const review = ref('skill', 'review', 'p')
  const sql = ref('skill', 'sql-review')
  const github = ref('mcp', 'github')
  const items = [feature, review, sql, github]
  const used = (content: string, list: PromptRef[] = items) => usedRefs(content, list).map((r) => r.name)

  it('picks the selected items whose reference text is in the content', () => {
    const content = `Run ${referenceText(feature)} then ${referenceText(sql)}`
    expect(used(content)).toEqual(['feature', 'sql-review'])
  })

  it('a boundary after the text: end of text, whitespace, punctuation', () => {
    expect(used('/p:feature')).toEqual(['feature'])
    expect(used('/p:feature now')).toEqual(['feature'])
    expect(used('/p:feature, then')).toEqual(['feature'])
    expect(used('(/p:feature)')).toEqual(['feature'])
    expect(used('/p:feature\nnext')).toEqual(['feature'])
  })

  it('a trailing `.` `:` `@` counts when it ends the text or leads into a non-name char', () => {
    expect(used('Run /p:feature.')).toEqual(['feature'])
    expect(used('/p:feature: do X')).toEqual(['feature'])
    expect(used('/p:feature@')).toEqual(['feature'])
    expect(used('/p:feature.. more')).toEqual(['feature'])
    expect(used('/p:feature. Next sentence')).toEqual(['feature'])
  })

  it('a prefix collision is not a use: -dev, .v2, a longer name', () => {
    expect(used('/p:feature-dev')).toEqual([])
    expect(used('/p:feature.v2')).toEqual([])
    expect(used('/p:feature:sub')).toEqual([])
    expect(used('/p:feature2')).toEqual([])
    expect(used('/p:feature_x')).toEqual([])
  })

  it('a later valid occurrence counts even when an earlier one is a prefix collision', () => {
    expect(used('/p:feature-dev and /p:feature.')).toEqual(['feature'])
  })

  it('skills and legacy MCP refs use their full sentence; a partial sentence is not a use', () => {
    expect(used('Use the "review" skill from the "p" plugin.')).toEqual(['review'])
    expect(used('Use the "github" MCP server.')).toEqual(['github'])
    expect(used('Use the "github" MCP server')).toEqual([])
    expect(used('Use the "review" skill.')).toEqual([])
    expect(used('github')).toEqual([])
  })

  it('an item that is not in the text is not used; unselected items are never refs', () => {
    expect(used('plain text')).toEqual([])
    expect(used('/p:feature', [github])).toEqual([])
    expect(used('/p:feature', [])).toEqual([])
  })

  it('returns the given objects (extra fields kept), in input order', () => {
    const withDesc = [{ ...github, description: 'GitHub' }, { ...feature, description: null }]
    expect(usedRefs('/p:feature Use the "github" MCP server.', withDesc)).toEqual(withDesc)
  })
})


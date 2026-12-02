import { describe, expect, it } from 'vitest'
import type { PromptRef } from '@shared/library'
import { referenceText } from '@shared/library'
import { BridgeError } from '@/lib/bridge'
import {
  LibrarySaveError,
  buildLibraryView,
  childrenOf,
  copiedMessage,
  countMissing,
  lastSyncedAt,
  refStatus,
  syncErrorCopy,
  usedRefs,
  type LibraryRow,
} from './model'

let seq = 0
function row(over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow {
  seq += 1
  return {
    id: `id-${seq}`,
    plugin: '',
    marketplace: '',
    description: null,
    transport: null,
    details: {},
    missing: false,
    last_seen_at: '2026-12-01T10:00:00Z',
    ...over,
  }
}

const ref = (type: PromptRef['type'], name: string, plugin = ''): PromptRef => ({ type, plugin, name })

describe('refStatus (LIB-AC17, LIB-AC32)', () => {
  const library = [
    row({ type: 'command', plugin: 'tt', marketplace: 'mk', name: 'feature' }),
    row({ type: 'skill', name: 'gone', missing: true }),
    row({ type: 'mcp', name: 'github' }),
    row({ type: 'plugin', plugin: 'tt', marketplace: 'mk', name: 'tt' }),
  ]

  it('is unknown while the list is loading or failed to load (undefined): no false "missing"', () => {
    expect(refStatus(ref('mcp', 'github'), undefined)).toBe('unknown')
    expect(countMissing([ref('mcp', 'github'), ref('skill', 'zzz')], undefined)).toBe(0)
  })

  it('is present for a present row of the same type + plugin + name; marketplace is not part of a ref (E6)', () => {
    expect(refStatus(ref('command', 'feature', 'tt'), library)).toBe('present')
    expect(refStatus(ref('mcp', 'github'), library)).toBe('present')
  })

  it('is missing for a row marked "Not found on last sync", for a removed item, and when the Library is empty', () => {
    expect(refStatus(ref('skill', 'gone'), library)).toBe('missing')
    expect(refStatus(ref('skill', 'never-synced'), library)).toBe('missing')
    expect(refStatus(ref('skill', 'x'), [])).toBe('missing')
  })

  it('matches on type and plugin too: same name, other type or plugin is another item', () => {
    expect(refStatus(ref('skill', 'github'), library)).toBe('missing')
    expect(refStatus(ref('command', 'feature', 'other'), library)).toBe('missing')
    expect(refStatus(ref('command', 'feature', ''), library)).toBe('missing')
  })

  it('a plugin row is never a reference target', () => {
    expect(refStatus(ref('skill', 'tt', 'tt'), library)).toBe('missing')
  })

  it('a present row wins over a missing duplicate of the same identity (two marketplaces)', () => {
    const two = [
      row({ type: 'command', plugin: 'tt', marketplace: 'a', name: 'feature', missing: true }),
      row({ type: 'command', plugin: 'tt', marketplace: 'b', name: 'feature' }),
    ]
    expect(refStatus(ref('command', 'feature', 'tt'), two)).toBe('present')
  })

  it('countMissing counts only the missing refs of a loaded list', () => {
    const refs = [ref('mcp', 'github'), ref('skill', 'gone'), ref('skill', 'removed')]
    expect(countMissing(refs, library)).toBe(2)
    expect(countMissing([], library)).toBe(0)
  })
})

describe('copiedMessage (LIB-AC17, LIB-AC32)', () => {
  it('is the plain toast when nothing is missing or unknown, and names the count otherwise', () => {
    expect(copiedMessage(0)).toBe('Copied')
    expect(copiedMessage(1)).toBe('Copied. 1 referenced item is missing')
    expect(copiedMessage(2)).toBe('Copied. 2 referenced items are missing')
  })
})

describe('buildLibraryView (LIB-AC10)', () => {
  const rows = [
    row({ type: 'skill', name: 'sql-review', description: 'Review SQL' }),
    row({ type: 'skill', name: 'pdf', description: 'Read PDFs' }),
    row({ type: 'plugin', plugin: 'tt', marketplace: 'mk', name: 'tt', description: 'Team tools' }),
    row({ type: 'skill', plugin: 'tt', marketplace: 'mk', name: 'review', description: 'Review code' }),
    row({ type: 'command', plugin: 'tt', marketplace: 'mk', name: 'feature', description: 'Run a feature' }),
    row({ type: 'mcp', plugin: 'tt', marketplace: 'mk', name: 'db', transport: 'stdio' }),
    row({ type: 'mcp', name: 'github', transport: 'http' }),
  ]

  it('2 skills, 1 plugin, 1 connector: three sections in order, children under their plugin', () => {
    const view = buildLibraryView(rows)
    expect(view.skills.map((r) => r.name)).toEqual(['pdf', 'sql-review'])
    expect(view.plugins).toHaveLength(1)
    expect(view.plugins[0].plugin.name).toBe('tt')
    expect(view.plugins[0].children.map((r) => `${r.type}:${r.name}`)).toEqual(['command:feature', 'skill:review', 'mcp:db'])
    expect(view.connectors.map((r) => r.name)).toEqual(['github'])
    expect(view.matches).toBe(rows.length)
  })

  it('search "rev" is case-insensitive on name and description and keeps matching items and children', () => {
    for (const q of ['rev', 'REV', ' Rev ']) {
      const view = buildLibraryView(rows, q)
      expect(view.skills.map((r) => r.name)).toEqual(['sql-review'])
      expect(view.plugins.map((g) => g.plugin.name)).toEqual(['tt'])
      expect(view.plugins[0].children.map((r) => r.name)).toEqual(['review'])
      expect(view.connectors).toEqual([])
      expect(view.matches).toBe(2)
    }
  })

  it('matches the description too', () => {
    const view = buildLibraryView(rows, 'pdfs')
    expect(view.skills.map((r) => r.name)).toEqual(['pdf'])
    expect(view.matches).toBe(1)
  })

  it('a plugin that matches by itself stays, its non-matching children are hidden; no match drops it', () => {
    const own = buildLibraryView(rows, 'team tools')
    expect(own.plugins).toHaveLength(1)
    expect(own.plugins[0].children).toEqual([])
    expect(own.matches).toBe(1)
    expect(buildLibraryView(rows, 'zzz')).toEqual({ skills: [], plugins: [], connectors: [], matches: 0 })
  })

  it('an empty or blank query shows everything', () => {
    expect(buildLibraryView(rows, '   ').matches).toBe(rows.length)
  })

  it('an empty Library has empty sections', () => {
    expect(buildLibraryView([])).toEqual({ skills: [], plugins: [], connectors: [], matches: 0 })
  })

  it('two plugins with one name in different marketplaces keep their own children (E6)', () => {
    const two = [
      row({ type: 'plugin', plugin: 'tt', marketplace: 'a', name: 'tt' }),
      row({ type: 'command', plugin: 'tt', marketplace: 'a', name: 'one' }),
      row({ type: 'plugin', plugin: 'tt', marketplace: 'b', name: 'tt' }),
      row({ type: 'command', plugin: 'tt', marketplace: 'b', name: 'two' }),
    ]
    const view = buildLibraryView(two)
    expect(view.plugins.map((g) => [g.plugin.marketplace, g.children.map((c) => c.name)])).toEqual([
      ['a', ['one']],
      ['b', ['two']],
    ])
  })

  it('missing rows stay in the list (AC6: counts unchanged except the badge)', () => {
    const view = buildLibraryView([row({ type: 'skill', name: 'old', missing: true })])
    expect(view.skills).toHaveLength(1)
  })

  it('an orphan child falls back to its type section; an orphan command is not shown', () => {
    const orphans = [
      row({ type: 'skill', plugin: 'gone', marketplace: 'mk', name: 's' }),
      row({ type: 'mcp', plugin: 'gone', marketplace: 'mk', name: 'm' }),
      row({ type: 'command', plugin: 'gone', marketplace: 'mk', name: 'c' }),
    ]
    const view = buildLibraryView(orphans)
    expect(view.skills.map((r) => r.name)).toEqual(['s'])
    expect(view.connectors.map((r) => r.name)).toEqual(['m'])
    expect(view.matches).toBe(2)
  })

  it('does not change its input', () => {
    const copy = structuredClone(rows)
    buildLibraryView(rows, 'rev')
    expect(rows).toEqual(copy)
  })
})

describe('childrenOf / lastSyncedAt', () => {
  const tt = row({ type: 'plugin', plugin: 'tt', marketplace: 'mk', name: 'tt' })
  const rows = [
    tt,
    row({ type: 'command', plugin: 'tt', marketplace: 'mk', name: 'feature' }),
    row({ type: 'skill', plugin: 'tt', marketplace: 'other', name: 'elsewhere' }),
    row({ type: 'skill', name: 'standalone' }),
  ]

  it('children are the non-plugin rows of the same marketplace + plugin', () => {
    expect(childrenOf(tt, rows).map((r) => r.name)).toEqual(['feature'])
  })

  it('lastSyncedAt is the newest last_seen_at, null for an empty Library', () => {
    expect(lastSyncedAt([])).toBeNull()
    const dated = [
      row({ type: 'skill', name: 'a', last_seen_at: '2026-12-01T10:00:00Z' }),
      row({ type: 'skill', name: 'b', last_seen_at: '2026-12-02T09:00:00Z' }),
      row({ type: 'skill', name: 'c', last_seen_at: 'not a date' }),
    ]
    expect(lastSyncedAt(dated)).toBe('2026-12-02T09:00:00Z')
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

  it('skills and MCP servers use their full sentence; a partial sentence is not a use', () => {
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

describe('syncErrorCopy (LIB-AC8, LIB-E14)', () => {
  it('bridge down', () => {
    expect(syncErrorCopy(new BridgeError('unreachable', 0, 'x'))).toEqual({
      title: 'Bridge unreachable',
      description: 'Start it with npm run dev, then sync again.',
    })
  })

  it('~/.claude absent', () => {
    expect(syncErrorCopy(new BridgeError('claude_dir_not_found', 404, 'x'))).toEqual({
      title: 'Claude Code folder not found',
      description: 'Prompt Store reads ~/.claude. Check that Claude Code is installed, then sync again.',
    })
  })

  it('other bridge errors show the bridge message', () => {
    expect(syncErrorCopy(new BridgeError('forbidden', 403, 'Forbidden'))).toEqual({
      title: "Couldn't read ~/.claude",
      description: 'Forbidden',
    })
  })

  it('a failed save asks for another Sync (E14)', () => {
    const copy = syncErrorCopy(new LibrarySaveError(new Error('boom')))
    expect(copy.title).toBe("Couldn't save the sync. Sync again to finish.")
    expect(new LibrarySaveError('c').cause).toBe('c')
  })

  it('anything else is a generic failure', () => {
    expect(syncErrorCopy(new Error('weird'))).toEqual({ title: 'Sync failed', description: 'weird' })
    expect(syncErrorCopy('nope')).toEqual({ title: 'Sync failed', description: null })
  })
})

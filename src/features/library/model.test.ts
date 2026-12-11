import { describe, expect, it } from 'vitest'
import type { LibraryItemDraft, PromptRef } from '@shared/library'
import { referenceText } from '@shared/library'
import type { Built } from '@shared/libraryFiles'
import {
  LibraryFullError,
  buildLibraryView,
  checkRoom,
  classify,
  copiedMessage,
  pluginCounts,
  splitPage,
  countNew,
  countMissing,
  refStatus,
  usedRefs,
  type LibraryRow,
} from './model'

let seq = 0
function row(over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow {
  seq += 1
  return { id: `id-${seq}`, plugin: '', description: null, argument_hint: null, ...over }
}

const ref = (type: PromptRef['type'], name: string, plugin = ''): PromptRef => ({ type, plugin, name })

describe('refStatus (LMAN-AC22)', () => {
  const library = [
    row({ type: 'command', plugin: 'tt', name: 'feature' }),
    row({ type: 'skill', name: 'github' }),
    // An old row (before the manual list) may still carry these; they are not part of the type and never read.
    { ...row({ type: 'skill', name: 'old' }), missing: true, marketplace: 'mk' } as LibraryRow,
  ]

  it('is unknown while the list is loading or failed to load (undefined): no false "missing"', () => {
    expect(refStatus(ref('mcp', 'github'), undefined)).toBe('unknown')
    expect(countMissing([ref('mcp', 'github'), ref('skill', 'zzz')], undefined)).toBe(0)
  })

  it('is present when a row has the ref\'s type + plugin + name (its refKey)', () => {
    expect(refStatus(ref('command', 'feature', 'tt'), library)).toBe('present')
    expect(refStatus(ref('skill', 'github'), library)).toBe('present')
  })

  it('is missing when no row has that refKey, and when the Library is empty', () => {
    // a legacy mcp ref has no row to match: the Library lists commands and skills only
    expect(refStatus(ref('mcp', 'github'), library)).toBe('missing')
    expect(refStatus(ref('skill', 'never-added'), library)).toBe('missing')
    expect(refStatus(ref('skill', 'x'), [])).toBe('missing')
  })

  it('ignores the `missing` and `marketplace` of an old row: it still counts as present', () => {
    expect(refStatus(ref('skill', 'old'), library)).toBe('present')
  })

  it('matches on type and plugin too: same name, other type or plugin is another item', () => {
    expect(refStatus(ref('skill', 'github', 'tt'), library)).toBe('missing')
    expect(refStatus(ref('command', 'feature', 'other'), library)).toBe('missing')
    expect(refStatus(ref('command', 'feature', ''), library)).toBe('missing')
  })

  it('a ref resolves again once the item is added, with no edit to the prompt', () => {
    const chip = ref('command', 'feature', 'technical-team')
    expect(refStatus(chip, [])).toBe('missing')
    expect(refStatus(chip, [row({ type: 'command', plugin: 'technical-team', name: 'feature' })])).toBe('present')
  })

  it('countMissing counts only the missing refs of a loaded list', () => {
    const refs = [ref('skill', 'github'), ref('skill', 'removed'), ref('skill', 'removed-too')]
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

describe('buildLibraryView (LMAN-AC1, two flat sections)', () => {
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

describe('checkRoom (LMAN-AC7, LMAN-AC17: the 500 cap)', () => {
  it('lets an add or an import through while it fits, up to exactly 500', () => {
    expect(() => checkRoom(0, 1)).not.toThrow()
    expect(() => checkRoom(499, 1)).not.toThrow()
    expect(() => checkRoom(480, 20)).not.toThrow()
  })

  it('refuses a 501st item with the cap message', () => {
    expect.assertions(4)
    try {
      checkRoom(500, 1)
    } catch (error) {
      expect(error).toBeInstanceOf(LibraryFullError)
      expect((error as LibraryFullError).message).toBe('The Library holds up to 500 items')
      expect((error as LibraryFullError).slots).toBe(0)
    }
    expect(() => checkRoom(612, 1)).toThrow('The Library holds up to 500 items')
  })

  it('refuses an import that does not fit as a whole and says how many slots remain', () => {
    expect(() => checkRoom(480, 30)).toThrow('Only 20 more items fit')
    expect(() => checkRoom(499, 2)).toThrow('Only 1 more item fits')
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

describe('classify (LMAN-AC30, AC34, E1: merge by type + plugin + name)', () => {
  const ok = (over: Partial<LibraryItemDraft> = {}, note: string | null = null): Built => ({
    ok: true,
    note,
    item: { type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs', ...over },
  })

  it('no row with the refKey is New', () => {
    const [c] = classify([ok()], [row({ type: 'skill', name: 'other' })])
    expect(c).toMatchObject({ status: 'new', item: { name: 'pdf' } })
  })

  it('the same name under another plugin or type is a different item: New', () => {
    const rows = [row({ type: 'skill', name: 'pdf', plugin: 'p' }), row({ type: 'command', name: 'pdf', plugin: 'q' })]
    expect(classify([ok()], rows)[0].status).toBe('new')
  })

  it('a changed non-null description is an Update and carries the row id', () => {
    const existing = row({ type: 'skill', name: 'pdf', description: 'Old' })
    expect(classify([ok()], [existing])[0]).toMatchObject({ status: 'update', id: existing.id, item: { description: 'Read PDFs' } })
  })

  it('the same description is Unchanged', () => {
    expect(classify([ok()], [row({ type: 'skill', name: 'pdf', description: 'Read PDFs' })])[0].status).toBe('unchanged')
  })

  it('a null or empty incoming description never overwrites a stored one: Unchanged', () => {
    const rows = [row({ type: 'skill', name: 'pdf', description: 'Kept' })]
    expect(classify([ok({ description: null })], rows)[0].status).toBe('unchanged')
    expect(classify([ok({ description: '' })], rows)[0].status).toBe('unchanged')
  })

  it('a null incoming description on an existing null one is Unchanged', () => {
    expect(classify([ok({ description: null })], [row({ type: 'skill', name: 'pdf' })])[0].status).toBe('unchanged')
  })

  it('a changed non-null argument_hint is an Update that carries it (AC7)', () => {
    const existing = row({ type: 'skill', name: 'pdf', description: 'Read PDFs', argument_hint: '<old>' })
    expect(classify([ok({ argument_hint: '<new>' })], [existing])[0]).toMatchObject({ status: 'update', id: existing.id, item: { argument_hint: '<new>' } })
  })

  it('the same argument_hint is Unchanged; a null one never overwrites a stored one', () => {
    const existing = row({ type: 'skill', name: 'pdf', description: 'Read PDFs', argument_hint: '<kept>' })
    expect(classify([ok({ argument_hint: '<kept>' })], [existing])[0].status).toBe('unchanged')
    expect(classify([ok({ argument_hint: null })], [existing])[0].status).toBe('unchanged')
    expect(classify([ok()], [existing])[0].status).toBe('unchanged')
  })

  it('an Update for another reason keeps the stored argument_hint when the incoming one is null', () => {
    const existing = row({ type: 'skill', name: 'pdf', description: 'Old', argument_hint: '<kept>' })
    const [c] = classify([ok({ argument_hint: null })], [existing])
    expect(c).toMatchObject({ status: 'update', item: { description: 'Read PDFs', argument_hint: '<kept>' } })
  })

  it('a new item carries its argument_hint', () => {
    expect(classify([ok({ argument_hint: '<x>' })], [])[0]).toMatchObject({ status: 'new', item: { argument_hint: '<x>' } })
  })

  it('an invalid candidate is Invalid with its name and reason, whatever the Library holds', () => {
    const [c] = classify([{ ok: false, name: 'Bad Name', reason: "Name isn't valid" }], [])
    expect(c).toEqual({ status: 'invalid', name: 'Bad Name', reason: "Name isn't valid" })
  })

  it('keeps the first of two candidates with the same refKey and shows the other as Invalid', () => {
    const out = classify([ok({ description: 'first' }, 'cut'), ok({ description: 'second' })], [])
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ status: 'new', note: 'cut', item: { description: 'first' } })
    expect(out[1]).toEqual({ status: 'invalid', name: 'pdf', reason: 'Duplicate in this drop' })
  })

  it('keeps the candidates order', () => {
    const out = classify([ok({ name: 'b' }), { ok: false, name: 'x', reason: 'r' }, ok({ name: 'a' })], [])
    expect(out.map((c) => c.status)).toEqual(['new', 'invalid', 'new'])
  })
})

describe('countNew (updates take no slot)', () => {
  it('counts only drafts whose refKey is not in the list', () => {
    const rows = [row({ type: 'skill', name: 'a' })]
    const d = (name: string): LibraryItemDraft => ({ type: 'skill', plugin: '', name, description: null })
    expect(countNew([d('a'), d('b'), d('c')], rows)).toBe(2)
    expect(countNew([d('a')], rows)).toBe(0)
  })
})

describe('buildLibraryView filters and pluginCounts (LMAN-AC47, AC48)', () => {
  const rows = [
    row({ type: 'command', name: 'run', plugin: 'alpha' }),
    row({ type: 'skill', name: 'lint', plugin: 'alpha' }),
    row({ type: 'skill', name: 'fmt', plugin: 'beta' }),
    row({ type: 'skill', name: 'pdf' }),
    row({ type: 'skill', name: 'gh', plugin: 'beta' }),
  ]
  it('type keeps one section; "all" keeps both', () => {
    const v = buildLibraryView(rows, '', { type: 'skill' })
    expect([v.commands.length, v.skills.length, v.matches]).toEqual([0, 4, 4])
    expect(buildLibraryView(rows, '', { type: 'all' }).matches).toBe(5)
  })
  it('plugins is an OR filter; empty = none; combines with type and search', () => {
    expect(buildLibraryView(rows, '', { plugins: ['alpha'] }).matches).toBe(2)
    expect(buildLibraryView(rows, '', { plugins: ['alpha', 'beta'] }).matches).toBe(4)
    expect(buildLibraryView(rows, '', { plugins: [] }).matches).toBe(5)
    expect(buildLibraryView(rows, 'fmt', { type: 'skill', plugins: ['beta'] }).matches).toBe(1)
    expect(buildLibraryView(rows, 'fmt', { plugins: ['alpha'] }).matches).toBe(0)
  })
  it('pluginCounts lists distinct non-empty plugins sorted, counted over the whole Library', () => {
    expect(pluginCounts(rows)).toEqual([{ plugin: 'alpha', count: 2 }, { plugin: 'beta', count: 2 }])
    expect(pluginCounts([row({ type: 'skill', name: 'x' })])).toEqual([])
  })
})

describe('splitPage (PAGE-9)', () => {
  const r = (id: string, type: 'command' | 'skill'): LibraryRow => ({ id, type, plugin: '', name: id, description: null })

  it('splits one merged page into Commands and Skills and keeps the server order', () => {
    const rows = [r('c1', 'command'), r('c2', 'command'), r('s1', 'skill'), r('s2', 'skill')]
    expect(splitPage(rows)).toEqual({ commands: [rows[0], rows[1]], skills: [rows[2], rows[3]] })
  })

  it('a page with one type leaves the other section empty; no rows is two empty sections', () => {
    expect(splitPage([r('s1', 'skill')])).toEqual({ commands: [], skills: [r('s1', 'skill')] })
    expect(splitPage([])).toEqual({ commands: [], skills: [] })
  })
})

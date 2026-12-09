import { describe, expect, it } from 'vitest'
import {
  cleanDescription,
  commandItem,
  mcpItems,
  parseFrontmatter,
  pluginItems,
  serversOf,
  skillItem,
  transportOf,
} from './libraryFiles'

describe('parseFrontmatter', () => {
  it('reads plain name and description', () => {
    expect(parseFrontmatter('---\nname: sql-review\ndescription: Review SQL\n---\nbody')).toEqual({
      name: 'sql-review',
      description: 'Review SQL',
    })
  })

  it('handles CRLF and a BOM', () => {
    expect(parseFrontmatter('﻿---\r\ndescription: Run a feature\r\n---\r\nx')).toEqual({
      description: 'Run a feature',
    })
  })

  it('returns nothing without frontmatter or with an unterminated block', () => {
    expect(parseFrontmatter('# title\nname: x')).toEqual({})
    expect(parseFrontmatter('---\nname: x\nno end')).toEqual({ broken: true })
    expect(parseFrontmatter('')).toEqual({})
  })

  it('unquotes quoted values and keeps a colon inside them', () => {
    const fm = parseFrontmatter("---\nname: \"a:b\"\ndescription: 'it''s fine'\n---\n")
    expect(fm).toEqual({ name: 'a:b', description: "it's fine" })
  })

  it('reads folded and literal block scalars and plain continuation lines', () => {
    const folded = parseFrontmatter('---\ndescription: >-\n  Line one\n  line two\n\n  para two\nname: x\n---\n')
    expect(folded.description).toBe('Line one line two\npara two')
    expect(folded.name).toBe('x')
    const literal = parseFrontmatter('---\ndescription: |\n  a\n  b\n---\n')
    expect(literal.description).toBe('a\nb')
    const plain = parseFrontmatter('---\ndescription: first\n  second\n---\n')
    expect(plain.description).toBe('first second')
  })

  it('ignores other keys, nested keys, comments and empty values', () => {
    const fm = parseFrontmatter(
      '---\nmetadata:\n  name: nested\nallowed-tools: Read\ndescription: Real # comment\nname:\n---\n',
    )
    expect(fm).toEqual({ description: 'Real' })
  })

  it('does not interpret YAML tags or anchors (kept as text)', () => {
    expect(parseFrontmatter('---\nname: !!js/function x\n---\n').name).toBe('!!js/function x')
  })

  it('keeps the first of a duplicated key', () => {
    expect(parseFrontmatter('---\nname: a\nname: b\n---\n').name).toBe('a')
  })

  it('strips a trailing comment only after whitespace and keeps the rest', () => {
    const d = (v: string) => parseFrontmatter(`---\ndescription: ${v}\n---\n`).description
    expect(d('a # c')).toBe('a')
    expect(d('a#b')).toBe('a#b')
    expect(d('a   # c # d')).toBe('a')
    expect(d('a \t# c')).toBe('a')
    expect(d('a   ')).toBe('a')
    expect(d('"a # b" # c')).toBe('a # b')
    expect(d("'a # b'")).toBe('a # b')
  })

  it('parses a line with a very long run of spaces in linear time', () => {
    const text = `---\ndescription: a${' '.repeat(90_000)}b\n---\n`
    const t0 = performance.now()
    expect(parseFrontmatter(text).description).toBe(`a${' '.repeat(90_000)}b`)
    expect(performance.now() - t0).toBeLessThan(200)
  })
})

describe('parseFrontmatter broken', () => {
  it('marks an unterminated block and an unterminated quote as broken', () => {
    expect(parseFrontmatter('---\nname: x\nno end').broken).toBe(true)
    expect(parseFrontmatter('---\nname: "x\n---\n').broken).toBe(true)
  })
  it('does not mark good, missing or empty frontmatter', () => {
    expect(parseFrontmatter('---\nname: x\n---\n').broken).toBeUndefined()
    expect(parseFrontmatter('# no frontmatter').broken).toBeUndefined()
    expect(parseFrontmatter('---\nname:\n---\n').broken).toBeUndefined()
  })
})

describe('cleanDescription', () => {
  it('trims, strips control characters and returns null for empty', () => {
    expect(cleanDescription('  a\u0000b\u0007c  ')).toEqual({ text: 'abc', cut: false })
    expect(cleanDescription('  ')).toEqual({ text: null, cut: false })
    expect(cleanDescription(undefined)).toEqual({ text: null, cut: false })
  })
  it('keeps newlines and tabs', () => {
    expect(cleanDescription('a\nb\tc').text).toBe('a\nb\tc')
  })
  it('cuts to 500 characters with an ellipsis', () => {
    const r = cleanDescription('x'.repeat(600))
    expect(r.text).toHaveLength(500)
    expect(r.text?.endsWith('…')).toBe(true)
    expect(r.cut).toBe(true)
  })
  it('never splits a surrogate pair', () => {
    const r = cleanDescription('x'.repeat(498) + '😀' + 'y'.repeat(10))
    expect(r.text?.length).toBeLessThanOrEqual(500)
    expect(r.text).not.toMatch(/[\ud800-\udbff]…$/)
  })
})

describe('transportOf and serversOf', () => {
  it('infers the transport and never keeps values', () => {
    expect(transportOf({ type: 'sse', url: 'u' })).toBe('sse')
    expect(transportOf({ command: 'x' })).toBe('stdio')
    expect(transportOf({ url: 'u' })).toBe('http')
    expect(transportOf({})).toBeNull()
  })
  it('reads mcpServers, else a top-level map of objects, else null (E8)', () => {
    expect(serversOf({ mcpServers: { a: {} } })).toEqual({ a: {} })
    expect(serversOf({ a: { command: 'x' } })).toEqual({ a: { command: 'x' } })
    expect(serversOf({ name: 'x', version: 1 })).toBeNull()
    expect(serversOf([])).toBeNull()
    expect(serversOf('x')).toBeNull()
  })
  it('a top-level map keeps only entries with a command, url or known type (a package.json is not an .mcp.json)', () => {
    expect(serversOf({ name: 'x', scripts: { a: 'b' }, dependencies: { c: '1' } })).toBeNull()
    expect(mcpItems({ scripts: { a: 'b' } }, '')).toBeNull()
    expect(serversOf({ scripts: { a: 'b' }, db: { command: 'x' }, empty: {} })).toEqual({ db: { command: 'x' } })
    expect(serversOf({ s: { type: 'sse' }, h: { url: 'https://x' } })).toEqual({ s: { type: 'sse' }, h: { url: 'https://x' } })
  })
})

describe('skillItem (AC26, AC28, AC29, AC31)', () => {
  const file = (path: string, text: string) => ({ path, text })
  it('uses the frontmatter name and description', () => {
    expect(skillItem(file('sql-review/SKILL.md', '---\nname: sql-review\ndescription: Review SQL\n---\n'), '')).toEqual({
      ok: true,
      item: { type: 'skill', plugin: '', name: 'sql-review', description: 'Review SQL', transport: null },
      note: null,
    })
  })
  it('falls back to the file name, then the folder name of a SKILL.md', () => {
    expect(skillItem(file('pdf-tools.md', 'body'), '')).toMatchObject({ ok: true, item: { name: 'pdf-tools', description: null } })
    expect(skillItem(file('a/pdf/SKILL.md', 'body'), '')).toMatchObject({ ok: true, item: { name: 'pdf' } })
  })
  it('refuses a lone SKILL.md without a name', () => {
    expect(skillItem(file('SKILL.md', 'body'), '')).toEqual({
      ok: false,
      name: 'SKILL.md',
      reason: 'Needs a name: add `name:` to the frontmatter',
    })
  })
  it('refuses a bad name and broken frontmatter', () => {
    expect(skillItem(file('bad name!.md', 'x'), '')).toMatchObject({ ok: false, reason: "Name isn't valid" })
    expect(skillItem(file('a.md', '---\nname: a\nno end'), '')).toMatchObject({ ok: false, reason: "Can't read the frontmatter" })
  })
  it('cuts a long description and notes it', () => {
    const r = skillItem(file('a.md', `---\ndescription: ${'x'.repeat(600)}\n---\n`), '')
    expect(r.ok && r.item.description).toHaveLength(500)
    expect(r.ok && r.note).toMatch(/500/)
  })
  it('cuts the label of an invalid row to 128 characters', () => {
    const long = 'n'.repeat(400)
    const r = skillItem(file('a.md', `---\nname: ${long} !\ndescription: d\n---\n`), '')
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.name).toHaveLength(128)
      expect(r.name.endsWith('…')).toBe(true)
    }
    const broken = skillItem(file(`${long}.md`, '---\nname: x\nno end'), '')
    expect(!broken.ok && broken.name).toHaveLength(128)
  })
  it('puts the skill under a plugin', () => {
    expect(skillItem(file('skills/a/SKILL.md', 'x'), 'p')).toMatchObject({ ok: true, item: { plugin: 'p', name: 'a' } })
  })
})

describe('commandItem', () => {
  it('names a command after its file and needs a plugin', () => {
    expect(commandItem({ path: 'commands/Run.md', text: '---\ndescription: Run it\n---\n' }, 'p')).toMatchObject({
      ok: true,
      item: { type: 'command', plugin: 'p', name: 'Run', description: 'Run it' },
    })
    expect(commandItem({ path: 'run.md', text: '' }, '')).toMatchObject({ ok: false })
    expect(commandItem({ path: 'bad name.md', text: '' }, 'p')).toMatchObject({ ok: false, reason: "Name isn't valid" })
  })
})

describe('mcpItems (AC37, E8)', () => {
  const secret = {
    db: { command: 'npx', args: ['-y', 'db-mcp'], env: { DB_URL: 'postgres://secret' } },
    docs: { type: 'http', url: 'https://docs.example/secret', headers: { Authorization: 'Bearer secret' } },
  }
  it('keeps name and transport only, description null, never a value', () => {
    const r = mcpItems({ mcpServers: secret }, '')
    expect(r).toEqual([
      { ok: true, item: { type: 'mcp', plugin: '', name: 'db', description: null, transport: 'stdio' }, note: null },
      { ok: true, item: { type: 'mcp', plugin: '', name: 'docs', description: null, transport: 'http' }, note: null },
    ])
    expect(JSON.stringify(r)).not.toMatch(/secret|npx|Bearer|db-mcp/)
  })
  it('reads a top-level map and marks a bad server name invalid', () => {
    const r = mcpItems({ ok: { command: 'x' }, '../bad': { command: 'x' } }, 'p')
    expect(r).toEqual([
      { ok: false, name: '../bad', reason: "Name isn't valid" },
      { ok: true, item: { type: 'mcp', plugin: 'p', name: 'ok', description: null, transport: 'stdio' }, note: null },
    ])
  })
  it('returns null for JSON that is not an .mcp.json', () => {
    expect(mcpItems({ name: 'x' }, '')).toBeNull()
  })
})

describe('pluginItems', () => {
  it('builds commands, skills and servers of a plugin folder; others are ignored', () => {
    const items = pluginItems({
      name: 'p',
      files: [
        { path: 'commands/go.md', text: '---\ndescription: Go\n---\n' },
        { path: 'skills/s/SKILL.md', text: '---\ndescription: S\n---\n' },
        { path: '.mcp.json', text: JSON.stringify({ mcpServers: { m: { url: 'https://secret' } } }) },
        { path: 'README.md', text: 'x' },
        { path: 'commands/sub/deep.md', text: 'x' },
      ],
    })
    expect(items.map((i) => (i.ok ? `${i.item.type}:${i.item.name}` : 'bad'))).toEqual(['command:go', 'skill:s', 'mcp:m'])
    expect(JSON.stringify(items)).not.toContain('secret')
  })
  it('flags a bad .mcp.json and finds nothing in an empty folder', () => {
    expect(pluginItems({ name: 'p', files: [{ path: '.mcp.json', text: '{ nope' }] })).toEqual([
      { ok: false, name: '.mcp.json', reason: 'Not an .mcp.json file' },
    ])
    expect(pluginItems({ name: 'p', files: [] })).toEqual([])
  })
})


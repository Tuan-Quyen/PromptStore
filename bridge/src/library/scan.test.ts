import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LIBRARY_MAX_FILE_BYTES, LIBRARY_MAX_ITEMS, type ScanResponse } from '@shared/library'
import { scanLibrary } from './scan'
import { setupFixture, type Fixture } from './testFixture'

const get = setupFixture()

type PluginSpec = {
  name?: string
  version?: string
  description?: string
  lastUpdated?: string
  commands?: Record<string, string>
  skills?: Record<string, string>
  mcp?: unknown
}

/** Writes a plugin folder (manifest, commands, skills, .mcp.json) and returns its path. */
async function pluginDir(f: Fixture, dir: string, spec: PluginSpec & { name: string }): Promise<string> {
  await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), {
    name: spec.name,
    ...(spec.version ? { version: spec.version } : {}),
    ...(spec.description ? { description: spec.description } : {}),
  })
  for (const [n, body] of Object.entries(spec.commands ?? {})) await f.write(path.join(dir, 'commands', `${n}.md`), body)
  for (const [n, body] of Object.entries(spec.skills ?? {})) await f.write(path.join(dir, 'skills', n, 'SKILL.md'), body)
  if (spec.mcp !== undefined) await f.write(path.join(dir, '.mcp.json'), spec.mcp as object)
  return dir
}

type Entry = { scope?: string; projectPath?: string | null; version?: string; lastUpdated?: string }

/** Registers installed plugins: key `name@marketplace` -> entries pointing to their install dirs. */
async function installed(f: Fixture, map: Record<string, { installPath: string; entries?: Entry[] }>): Promise<void> {
  const plugins: Record<string, unknown[]> = {}
  for (const [key, v] of Object.entries(map)) {
    plugins[key] = (v.entries ?? [{ scope: 'user' }]).map((e) => ({ ...e, installPath: v.installPath }))
  }
  await f.write(f.claude('plugins', 'installed_plugins.json'), { version: 2, plugins })
}

const find = (r: ScanResponse, type: string, name: string, plugin = '') =>
  r.items.find((i) => i.type === type && i.name === name && i.plugin === plugin)

const fmDesc = (d: string) => `---\ndescription: ${d}\n---\nbody`

describe('claude dir', () => {
  it('reports found:false when ~/.claude is absent (AC8)', async () => {
    const f = get()
    const out = await scanLibrary({ claudeHome: path.join(f.home, 'nowhere'), extraPluginDirs: [] })
    expect(out).toEqual({ found: false })
  })

  it('an empty ~/.claude is an empty, clean scan (E23)', async () => {
    expect(await get().scan()).toEqual({ items: [], skipped: [], truncated: false })
  })
})

describe('installed plugins (AC1, AC4, E3, E4, E5, E6)', () => {
  it('lists the plugin with its commands and skills and descriptions (AC1)', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'cache', 'mk', 'technical-team', '1.0.0'), {
      name: 'technical-team',
      version: '1.0.0',
      description: 'Team plugin',
      commands: { feature: fmDesc('Run a feature'), bare: 'no frontmatter' },
      skills: { review: '---\nname: review\ndescription: Review code\n---\n', other: '---\ndescription: Folder name used\n---\n' },
    })
    await installed(f, {
      'technical-team@mk': { installPath: dir, entries: [{ scope: 'user', lastUpdated: '2026-01-01T00:00:00Z' }] },
    })
    const r = await f.scan()
    expect(r.skipped).toEqual([])
    const plugin = find(r, 'plugin', 'technical-team', 'technical-team')
    expect(plugin).toMatchObject({
      marketplace: 'mk',
      description: 'Team plugin',
      details: {
        origin: '~/.claude/plugins',
        source: 'installed',
        version: '1.0.0',
        lastUpdated: '2026-01-01T00:00:00Z',
        scopes: [{ scope: 'user', projectPath: null }],
      },
    })
    expect(find(r, 'command', 'feature', 'technical-team')).toMatchObject({
      marketplace: 'mk',
      description: 'Run a feature',
      details: { origin: '~/.claude/plugins' },
    })
    expect(find(r, 'command', 'bare', 'technical-team')?.description).toBeNull() // E5
    expect(find(r, 'skill', 'review', 'technical-team')?.description).toBe('Review code')
    expect(find(r, 'skill', 'other', 'technical-team')?.description).toBe('Folder name used')
  })

  it('lists a plugin .mcp.json server with its transport and no secret (AC4, E16)', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), {
      name: 'tt',
      mcp: { mcpServers: { db: { command: 'npx', args: ['--token', 'zz9'], env: { K: 'v' } }, web: { url: 'https://x?key=SECRET' } } },
    })
    await installed(f, { 'tt@mk': { installPath: dir } })
    const r = await f.scan()
    expect(find(r, 'mcp', 'db', 'tt')).toMatchObject({
      transport: 'stdio',
      marketplace: 'mk',
      details: { source: 'plugin', projects: [] },
    })
    expect(find(r, 'mcp', 'web', 'tt')?.transport).toBe('http')
    const text = JSON.stringify(r)
    for (const s of ['zz9', 'SECRET', 'npx', 'https://', 'args', 'env']) expect(text).not.toContain(s)
  })

  it('reads a top-level server map when .mcp.json has no mcpServers key', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt', mcp: { db: { type: 'sse', url: 'u' } } })
    await installed(f, { 'tt@mk': { installPath: dir } })
    expect(find(await f.scan(), 'mcp', 'db', 'tt')?.transport).toBe('sse')
  })

  it('one item per plugin; scopes list every entry; newest lastUpdated supplies the data (E3)', async () => {
    const f = get()
    const oldDir = await pluginDir(f, f.claude('plugins', 'old'), { name: 'tt', version: '1.0.0', commands: { a: fmDesc('old a') } })
    const newDir = await pluginDir(f, path.join(f.claude('plugins'), 'new'), { name: 'tt', version: '1.1.0', commands: { a: fmDesc('new a') } })
    await f.write(f.claude('plugins', 'installed_plugins.json'), {
      plugins: {
        'tt@mk': [
          { scope: 'user', installPath: oldDir, lastUpdated: '2026-01-01T00:00:00Z' },
          { scope: 'project', projectPath: 'D:\\code\\app', installPath: newDir, lastUpdated: '2026-05-01T00:00:00Z' },
          { scope: 'local', projectPath: 'D:\\code\\app', installPath: oldDir, lastUpdated: 'garbage' },
        ],
      },
    })
    const r = await f.scan()
    expect(r.items.filter((i) => i.type === 'plugin')).toHaveLength(1)
    const p = find(r, 'plugin', 'tt', 'tt')
    expect(p).toMatchObject({ details: { version: '1.1.0', lastUpdated: '2026-05-01T00:00:00Z' } })
    expect(p?.type === 'plugin' && p.details.scopes).toEqual([
      { scope: 'user', projectPath: null },
      { scope: 'project', projectPath: 'D:\\code\\app' },
      { scope: 'local', projectPath: 'D:\\code\\app' },
    ])
    expect(find(r, 'command', 'a', 'tt')?.description).toBe('new a')
  })

  it('same plugin name in two marketplaces gives two plugins (E6)', async () => {
    const f = get()
    const a = await pluginDir(f, f.claude('plugins', 'a'), { name: 'tt', commands: { x: fmDesc('A') } })
    const b = await pluginDir(f, f.claude('plugins', 'b'), { name: 'tt', commands: { x: fmDesc('B') } })
    await installed(f, { 'tt@m1': { installPath: a }, 'tt@m2': { installPath: b } })
    const r = await f.scan()
    expect(r.items.filter((i) => i.type === 'plugin').map((i) => i.marketplace).sort()).toEqual(['m1', 'm2'])
    expect(r.items.filter((i) => i.type === 'command')).toHaveLength(2)
  })

  it('a missing installPath is skipped with its plugin scope; 12 others sync (AC7, E4, E22)', async () => {
    const f = get()
    const map: Record<string, { installPath: string }> = {}
    for (let i = 0; i < 12; i++) {
      map[`p${i}@mk`] = { installPath: await pluginDir(f, f.claude('plugins', `p${i}`), { name: `p${i}` }) }
    }
    map['gone@mk'] = { installPath: f.claude('plugins', 'gone') }
    await installed(f, map)
    const r = await f.scan()
    expect(r.items.filter((i) => i.type === 'plugin')).toHaveLength(12)
    expect(r.skipped).toEqual([
      { name: 'gone@mk', reason: 'not_found', scope: { kind: 'plugin', marketplace: 'mk', plugin: 'gone' } },
    ])
    expect(r.truncated).toBe(false)
  })

  it('a malformed plugin.json skips only that plugin (invalid)', async () => {
    const f = get()
    const good = await pluginDir(f, f.claude('plugins', 'g'), { name: 'good' })
    const bad = f.claude('plugins', 'b')
    await f.write(path.join(bad, '.claude-plugin', 'plugin.json'), '{ not json')
    await installed(f, { 'good@mk': { installPath: good }, 'bad@mk': { installPath: bad } })
    const r = await f.scan()
    expect(find(r, 'plugin', 'good', 'good')).toBeDefined()
    expect(r.skipped).toMatchObject([{ name: 'bad@mk', reason: 'invalid', scope: { kind: 'plugin', plugin: 'bad' } }])
  })

  it('an oversized command file is skipped with the plugin scope; the rest of the plugin stays (E7)', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt', commands: { ok: fmDesc('fine') } })
    await f.write(path.join(dir, 'commands', 'huge.md'), 'x'.repeat(LIBRARY_MAX_FILE_BYTES + 1))
    await installed(f, { 'tt@mk': { installPath: dir } })
    const r = await f.scan()
    expect(find(r, 'command', 'ok', 'tt')).toBeDefined()
    expect(find(r, 'command', 'huge', 'tt')).toBeUndefined()
    expect(r.skipped).toMatchObject([{ reason: 'too_large', scope: { kind: 'plugin', marketplace: 'mk', plugin: 'tt' } }])
  })

  it('a description over 500 characters is cut (E7)', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt', commands: { c: fmDesc('d'.repeat(900)) } })
    await installed(f, { 'tt@mk': { installPath: dir } })
    expect(find(await f.scan(), 'command', 'c', 'tt')?.description).toHaveLength(500)
  })

  it('an invalid item name is skipped with scope none', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt', commands: { 'bad name': fmDesc('x'), good: fmDesc('y') } })
    await installed(f, { 'tt@mk': { installPath: dir } })
    const r = await f.scan()
    expect(find(r, 'command', 'good', 'tt')).toBeDefined()
    expect(r.items.some((i) => i.name === 'bad name')).toBe(false)
    expect(r.skipped).toMatchObject([{ reason: 'invalid', scope: { kind: 'plugin' } }])
  })

  it('a malformed installed_plugins.json is a skip with scope installed_plugins; absent is empty (E22, E23)', async () => {
    const f = get()
    await f.write(f.claude('plugins', 'installed_plugins.json'), '{oops')
    expect((await f.scan()).skipped).toEqual([
      { name: 'installed_plugins.json', reason: 'invalid', scope: { kind: 'installed_plugins' } },
    ])
  })
})

describe('standalone skills (AC2, E23)', () => {
  it('reads skills/*/SKILL.md and skills/synced/** up to depth 4', async () => {
    const f = get()
    await f.write(f.claude('skills', 'sql-review', 'SKILL.md'), '---\nname: sql-review\ndescription: Review SQL\n---\n')
    await f.write(f.claude('skills', 'synced', 'team', 'pdf', 'SKILL.md'), '---\nname: pdf\ndescription: Read PDFs\n---\n')
    await f.write(f.claude('skills', 'synced', 'a', 'b', 'c', 'd', 'deep', 'SKILL.md'), '---\nname: too-deep\n---\n')
    await f.write(f.claude('skills', 'synced', 'a', 'b', 'c', 'edge', 'SKILL.md'), '---\nname: edge\n---\n')
    await f.write(f.claude('skills', 'loose.md'), 'not a skill dir')
    const r = await f.scan()
    expect(find(r, 'skill', 'sql-review')).toMatchObject({
      description: 'Review SQL',
      details: { source: 'user', origin: '~/.claude/skills' },
    })
    expect(find(r, 'skill', 'pdf')).toMatchObject({
      description: 'Read PDFs',
      details: { source: 'synced', origin: '~/.claude/skills/synced' },
    })
    expect(find(r, 'skill', 'edge')).toBeDefined() // 4 folders below synced
    expect(find(r, 'skill', 'too-deep')).toBeUndefined() // 5
    expect(r.skipped).toEqual([])
  })

  it('falls back to the folder name when the frontmatter has no name', async () => {
    const f = get()
    await f.write(f.claude('skills', 'folder-name', 'SKILL.md'), fmDesc('x'))
    expect(find(await f.scan(), 'skill', 'folder-name')).toBeDefined()
  })
})

describe('project and user MCP servers from ~/.claude.json (AC3, E1, E2, E21)', () => {
  it('lists servers by name and transport only; no secret reaches the response (AC3, E16)', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: {
        github: { type: 'http', url: 'https://x?key=abc', headers: { Authorization: 'Bearer h1' } },
        sentry: { command: 'npx', args: ['--token', 't9'], env: { K: 'v7' } },
      },
      projects: { 'D:/code/app': { mcpServers: { db: { command: 'npx', env: { P: 'w5' } } } } },
    })
    const r = await f.scan()
    expect(find(r, 'mcp', 'github')).toMatchObject({ transport: 'http', details: { source: 'user', origin: '~/.claude.json' } })
    expect(find(r, 'mcp', 'sentry')?.transport).toBe('stdio')
    expect(find(r, 'mcp', 'db')).toMatchObject({ transport: 'stdio', details: { source: 'project', projects: ['D:/code/app'] } })
    const text = JSON.stringify(r)
    for (const s of ['abc', 't9', 'v7', 'w5', 'h1', 'https', 'npx', 'headers', 'Authorization', 'token']) {
      expect(text).not.toContain(s)
    }
  })

  it('infers transport: type, else command, else url, else null', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: {
        a: { type: 'sse', command: 'x' },
        b: { type: 'weird', command: 'x' },
        c: { url: 'u' },
        d: {},
        e: { type: 'http', command: 'x' },
      },
    })
    const r = await f.scan()
    expect(['a', 'b', 'c', 'd', 'e'].map((n) => find(r, 'mcp', n)?.transport)).toEqual(['sse', 'stdio', 'http', null, 'http'])
  })

  it('user-level beats project-level; one item lists every project, case and slash folded (E19, E21)', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { shared: { command: 'u' } },
      projects: {
        'D:/code/AI/Polaris': { mcpServers: { shared: { type: 'http' }, only: { command: 'x' } } },
        'd:\\code\\ai\\polaris': { mcpServers: { only: { command: 'y' } } },
        'E:/other': { mcpServers: { only: { type: 'sse' } } },
      },
    })
    const r = await f.scan()
    expect(r.items.filter((i) => i.type === 'mcp')).toHaveLength(2)
    expect(find(r, 'mcp', 'shared')).toMatchObject({ transport: 'stdio', details: { source: 'user', projects: ['D:/code/AI/Polaris'] } })
    // first project by normalized path: d:/code/ai/polaris < e:/other; later spelling of the same project wins the config.
    expect(find(r, 'mcp', 'only')).toMatchObject({
      transport: 'stdio',
      details: { source: 'project', projects: ['D:/code/AI/Polaris', 'E:/other'] },
    })
  })

  it('duplicate JSON keys: last wins (E2)', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), '{"mcpServers":{"a":{"command":"x"},"a":{"type":"sse"}}}')
    expect(find(await f.scan(), 'mcp', 'a')?.transport).toBe('sse')
  })

  it('malformed or oversized file: MCP skipped with scope claude_json, plugins and skills still sync (E1, E22)', async () => {
    const f = get()
    await f.write(f.claude('skills', 's', 'SKILL.md'), fmDesc('ok'))
    await f.write(path.join(f.home, '.claude.json'), '{ broken')
    let r = await f.scan()
    expect(find(r, 'skill', 's')).toBeDefined()
    expect(r.skipped).toEqual([{ name: '.claude.json', reason: 'invalid', scope: { kind: 'claude_json' } }])
    await f.write(path.join(f.home, '.claude.json'), ' '.repeat(5 * 1024 * 1024 + 1))
    r = await f.scan()
    expect(r.skipped).toMatchObject([{ reason: 'too_large', scope: { kind: 'claude_json' } }])
  })

  it('an absent ~/.claude.json is empty, not a skip (E23); an invalid server name is skipped', async () => {
    const f = get()
    expect((await f.scan()).skipped).toEqual([])
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { '__proto__x': {}, 'bad name': {}, ok: {} } })
    const r = await f.scan()
    expect(r.items.map((i) => i.name)).toEqual(['ok'])
    expect(r.skipped.map((s) => s.reason)).toEqual(['invalid', 'invalid'])
  })
})

describe('extra plugin dirs (AC29, AC30, AC31, E17, E20)', () => {
  it('scans plugin folders directly inside an extra dir like an installed plugin (AC29)', async () => {
    const f = get()
    const extra = path.join(f.outside, 'plugins')
    await pluginDir(f, path.join(extra, 'a'), {
      name: 'technical-team',
      version: '1.2.0',
      commands: { feature: fmDesc('Run') },
      skills: { review: fmDesc('Rev') },
    })
    await f.write(path.join(extra, 'not-a-plugin', 'readme.md'), 'x')
    await f.write(path.join(extra, 'loose.txt'), 'x')
    const r = await f.scan([extra])
    expect(r.skipped).toEqual([])
    expect(find(r, 'plugin', 'technical-team', 'technical-team')).toMatchObject({
      marketplace: '',
      details: { source: 'extra_dir', origin: extra, lastUpdated: null, version: '1.2.0' },
    })
    expect(find(r, 'command', 'feature', 'technical-team')?.details).toEqual({ origin: extra })
    expect(find(r, 'skill', 'review', 'technical-team')).toBeDefined()
  })

  it('newest version wins across installed and extra; children and origin follow the winner (AC30)', async () => {
    const f = get()
    const old = await pluginDir(f, f.claude('plugins', 'tt'), {
      name: 'technical-team',
      version: '1.2.0',
      commands: { oldonly: fmDesc('o'), shared: fmDesc('old') },
    })
    await installed(f, { 'technical-team@mk': { installPath: old, entries: [{ scope: 'user', projectPath: 'D:/p' }] } })
    const extra = path.join(f.outside, 'x')
    await pluginDir(f, path.join(extra, 'tt'), { name: 'technical-team', version: '1.3.0', commands: { shared: fmDesc('new') } })
    const r = await f.scan([extra])
    const plugins = r.items.filter((i) => i.type === 'plugin')
    expect(plugins).toHaveLength(1)
    expect(plugins[0]).toMatchObject({
      marketplace: 'mk', // stays the installed identity
      details: { version: '1.3.0', source: 'extra_dir', origin: extra, scopes: [{ scope: 'user', projectPath: 'D:/p' }] },
    })
    expect(find(r, 'command', 'shared', 'technical-team')).toMatchObject({ description: 'new', details: { origin: extra } })
    expect(find(r, 'command', 'oldonly', 'technical-team')).toBeUndefined()
  })

  it('at equal version the installed copy wins by root order (E18)', async () => {
    const f = get()
    const inst = await pluginDir(f, f.claude('plugins', 'tt'), { name: 'tt', version: '1.0.0', description: 'installed' })
    await installed(f, { 'tt@mk': { installPath: inst } })
    const extra = path.join(f.outside, 'x')
    await pluginDir(f, path.join(extra, 'tt'), { name: 'tt', version: '1.0.0', description: 'extra' })
    expect(find(await f.scan([extra]), 'plugin', 'tt', 'tt')?.description).toBe('installed')
  })

  it('an extra plugin matching two installed marketplaces keeps its own key; matching none too (S5)', async () => {
    const f = get()
    const a = await pluginDir(f, f.claude('plugins', 'a'), { name: 'tt' })
    const b = await pluginDir(f, f.claude('plugins', 'b'), { name: 'tt' })
    await installed(f, { 'tt@m1': { installPath: a }, 'tt@m2': { installPath: b } })
    const extra = path.join(f.outside, 'x')
    await pluginDir(f, path.join(extra, 'tt'), { name: 'tt', version: '9.9.9' })
    await pluginDir(f, path.join(extra, 'solo'), { name: 'solo' })
    const marketplaces = (await f.scan([extra])).items.filter((i) => i.type === 'plugin').map((i) => `${i.name}@${i.marketplace}`).sort()
    expect(marketplaces).toEqual(['solo@', 'tt@', 'tt@m1', 'tt@m2'])
  })

  it('a missing extra dir is skipped as not_found and the existing one is scanned (AC31)', async () => {
    const f = get()
    const good = path.join(f.outside, 'good')
    await pluginDir(f, path.join(good, 'p'), { name: 'p' })
    const missing = path.join(f.outside, 'missing')
    const r = await f.scan([missing, good])
    expect(find(r, 'plugin', 'p', 'p')).toBeDefined()
    expect(r.skipped).toEqual([{ name: missing, reason: 'not_found', scope: { kind: 'extra_dirs' } }])
  })

  it('no extra dirs configured: no skip, no message (E17)', async () => {
    expect((await get().scan([])).skipped).toEqual([])
  })

  it('an extra dir outside the home folder is allowed (E20)', async () => {
    const f = get()
    const extra = path.join(f.outside, 'ok')
    await pluginDir(f, path.join(extra, 'p'), { name: 'p' })
    expect(find(await f.scan([extra]), 'plugin', 'p', 'p')).toBeDefined()
  })

  it('an extra plugin with an invalid name or a bad manifest is skipped', async () => {
    const f = get()
    const extra = path.join(f.outside, 'x')
    await f.write(path.join(extra, 'badname', '.claude-plugin', 'plugin.json'), { name: 'bad name' })
    await f.write(path.join(extra, 'broken', '.claude-plugin', 'plugin.json'), '{nope')
    const r = await f.scan([extra])
    expect(r.items).toEqual([])
    expect(r.skipped.map((s) => s.reason).sort()).toEqual(['invalid', 'invalid'])
  })
})

describe('links and junctions are never followed (E8, R11)', () => {
  it('an installPath that is a junction is skipped', async () => {
    const f = get()
    const target = await pluginDir(f, path.join(f.outside, 'evil'), { name: 'evil', commands: { leak: fmDesc('leak') } })
    const link = f.claude('plugins', 'cache', 'link')
    await f.junction(target, link)
    await installed(f, { 'evil@mk': { installPath: link } })
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toMatchObject([{ name: 'evil@mk', reason: 'symlink', scope: { kind: 'plugin', plugin: 'evil' } }])
  })

  it('an installPath outside ~/.claude/plugins is outside_root (realpath containment)', async () => {
    const f = get()
    const outside = await pluginDir(f, path.join(f.outside, 'elsewhere'), { name: 'els', commands: { leak: fmDesc('x') } })
    await installed(f, { 'els@mk': { installPath: outside } })
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toMatchObject([{ reason: 'outside_root' }])
  })

  it('an installPath reached through a junction parent is outside_root', async () => {
    const f = get()
    await pluginDir(f, path.join(f.outside, 'real', 'p'), { name: 'p' })
    await f.junction(path.join(f.outside, 'real'), f.claude('plugins', 'hop'))
    await installed(f, { 'p@mk': { installPath: f.claude('plugins', 'hop', 'p') } })
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toMatchObject([{ reason: 'outside_root' }])
  })

  it('a skills/ subfolder junction inside a plugin is not followed', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt', skills: { real: fmDesc('r') } })
    await f.write(path.join(f.outside, 'secret', 'SKILL.md'), fmDesc('leak'))
    await f.junction(path.join(f.outside, 'secret'), path.join(dir, 'skills', 'linked'))
    await installed(f, { 'tt@mk': { installPath: dir } })
    const r = await f.scan()
    expect(find(r, 'skill', 'real', 'tt')).toBeDefined()
    expect(find(r, 'skill', 'linked', 'tt')).toBeUndefined()
    expect(JSON.stringify(r)).not.toContain('leak')
    expect(r.skipped).toMatchObject([{ reason: 'symlink', scope: { kind: 'plugin', plugin: 'tt' } }])
  })

  it('a plugin whose commands/ dir is a junction is not followed', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt' })
    await f.write(path.join(f.outside, 'cmds', 'leak.md'), fmDesc('leak'))
    await f.junction(path.join(f.outside, 'cmds'), path.join(dir, 'commands'))
    await installed(f, { 'tt@mk': { installPath: dir } })
    const r = await f.scan()
    expect(r.items.some((i) => i.type === 'command')).toBe(false)
    expect(r.skipped).toMatchObject([{ reason: 'symlink' }])
  })

  it('junctions under skills/ and skills/synced/ are skipped with scope user_skills', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'ext', 'SKILL.md'), '---\nname: leaked\n---\n')
    await f.junction(path.join(f.outside, 'ext'), f.claude('skills', 'linked'))
    await f.junction(path.join(f.outside, 'ext'), f.claude('skills', 'synced', 'team', 'linked2'))
    await f.write(f.claude('skills', 'synced', 'team', 'ok', 'SKILL.md'), fmDesc('fine'))
    const r = await f.scan()
    expect(r.items.map((i) => i.name)).toEqual(['ok'])
    expect(r.skipped).toHaveLength(2)
    for (const s of r.skipped) expect(s).toMatchObject({ reason: 'symlink', scope: { kind: 'user_skills' } })
  })

  it('a skills/ root that is itself a junction is skipped as a whole', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'sk', 'a', 'SKILL.md'), fmDesc('leak'))
    await f.junction(path.join(f.outside, 'sk'), f.claude('skills'))
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toMatchObject([{ reason: 'symlink', scope: { kind: 'user_skills' } }])
  })

  it('a junction child of an extra dir is not followed', async () => {
    const f = get()
    const extra = path.join(f.outside, 'x')
    await pluginDir(f, path.join(f.outside, 'target', 'p'), { name: 'leaked' })
    await f.junction(path.join(f.outside, 'target', 'p'), path.join(extra, 'link'))
    await mkdir(extra, { recursive: true })
    const r = await f.scan([extra])
    expect(r.items).toEqual([])
    expect(r.skipped).toMatchObject([{ reason: 'symlink' }])
  })
})

describe('limits (E7)', () => {
  it('stops at 500 items with truncated: true', async () => {
    const f = get()
    const commands: Record<string, string> = {}
    for (let i = 0; i < LIBRARY_MAX_ITEMS + 20; i++) commands[`c${i}`] = fmDesc('x')
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt', commands })
    await installed(f, { 'tt@mk': { installPath: dir } })
    const r = await f.scan()
    expect(r.items).toHaveLength(LIBRARY_MAX_ITEMS)
    expect(r.truncated).toBe(true)
  }, 20_000) // ~520 files: 0.4 s alone, but timed out at 5 s in the full parallel `npm test` (2 of 2 runs)

  it('stops reading after 2000 files with truncated: true', async () => {
    const f = get()
    for (let i = 0; i < 2010; i++) await writeFile(await f.write(f.claude('skills', `s${i}`, 'SKILL.md'), fmDesc('x')), fmDesc('x'))
    const r = await f.scan()
    expect(r.truncated).toBe(true)
    expect(r.items.length).toBeLessThanOrEqual(2000)
    expect(r.items.length).toBeGreaterThan(0)
  }, 60_000)

  it('more than 100 skips mark the scan truncated so no scope is silently lost', async () => {
    const f = get()
    const map: Record<string, { installPath: string }> = {}
    for (let i = 0; i < 105; i++) map[`p${i}@mk`] = { installPath: f.claude('plugins', `none${i}`) }
    await installed(f, map)
    const r = await f.scan()
    expect(r.skipped).toHaveLength(100)
    expect(r.truncated).toBe(true)
  })
})

describe('dedupe of standalone skills (AC30, S15)', () => {
  it('one pdf item from the newer SKILL.md, whichever root holds it', async () => {
    const f = get()
    const a = await f.write(f.claude('skills', 'pdf', 'SKILL.md'), '---\nname: pdf\ndescription: older\n---\n')
    const b = await f.write(f.claude('skills', 'synced', 'x', 'pdf', 'SKILL.md'), '---\nname: pdf\ndescription: newer\n---\n')
    await f.touch(a, new Date('2026-01-01T00:00:00Z'))
    await f.touch(b, new Date('2026-06-01T00:00:00Z'))
    let r = await f.scan()
    expect(r.items.filter((i) => i.name === 'pdf')).toHaveLength(1)
    expect(find(r, 'skill', 'pdf')).toMatchObject({ description: 'newer', details: { source: 'synced', origin: '~/.claude/skills/synced' } })
    await f.touch(a, new Date('2026-12-01T00:00:00Z'))
    r = await f.scan()
    expect(find(r, 'skill', 'pdf')).toMatchObject({ description: 'older', details: { source: 'user' } })
  })

  it('equal mtime: ~/.claude/skills before synced', async () => {
    const f = get()
    const a = await f.write(f.claude('skills', 'pdf', 'SKILL.md'), '---\ndescription: user\n---\n')
    const b = await f.write(f.claude('skills', 'synced', 'pdf', 'SKILL.md'), '---\nname: pdf\ndescription: synced\n---\n')
    const t = new Date('2026-03-03T00:00:00Z')
    await f.touch(a, t)
    await f.touch(b, t)
    expect(find(await f.scan(), 'skill', 'pdf')?.description).toBe('user')
  })
})

describe('read-only guarantee (AC8, ADR-0006)', () => {
  async function snapshot(dir: string): Promise<string[]> {
    const out: string[] = []
    for (const e of await readdir(dir, { withFileTypes: true, recursive: true })) {
      const p = path.join(e.parentPath, e.name)
      out.push(`${p}:${e.isFile() ? (await stat(p)).mtimeMs + ':' + (await stat(p)).size : 'd'}`)
    }
    return out.sort()
  }

  it('a full scan changes nothing on disk', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt', commands: { a: fmDesc('x') }, mcp: { db: { command: 'x' } } })
    await installed(f, { 'tt@mk': { installPath: dir } })
    await f.write(f.claude('skills', 's', 'SKILL.md'), fmDesc('x'))
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { a: { command: 'x' } } })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'tt@mk': true } })
    const before = await snapshot(f.home)
    await f.scan()
    expect(await snapshot(f.home)).toEqual(before)
  })

  it('every serialized item holds only metadata keys', async () => {
    const f = get()
    const dir = await pluginDir(f, f.claude('plugins', 'p'), { name: 'tt', commands: { a: fmDesc('x') }, mcp: { db: { command: 'x', url: 'u' } } })
    await installed(f, { 'tt@mk': { installPath: dir } })
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { a: { command: 'x', env: { A: '1' } } } })
    const allowed = ['type', 'plugin', 'marketplace', 'name', 'description', 'transport', 'details']
    const detailKeys = ['origin', 'source', 'version', 'lastUpdated', 'scopes', 'projects']
    for (const item of (await f.scan()).items) {
      expect(Object.keys(item).every((k) => allowed.includes(k))).toBe(true)
      expect(Object.keys(item.details).every((k) => detailKeys.includes(k))).toBe(true)
      expect(JSON.stringify(item)).not.toContain(f.home)
    }
  })
})

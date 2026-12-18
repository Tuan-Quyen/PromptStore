import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  LIBRARY_MAX_CONFIG_BYTES,
  LIBRARY_MAX_FILE_BYTES,
  LIBRARY_MAX_ITEMS,
  type LibraryScan,
} from '@shared/library'
import { scanLibrary } from './scan'
import { setupFixture, type Fixture } from './testFixture'

const get = setupFixture()

type PluginSpec = {
  commands?: Record<string, string>
  skills?: Record<string, string>
  manifest?: object | string
  mcpJson?: object | string
}

/** Writes a plugin install folder under ~/.claude/plugins/cache and returns its path. */
async function pluginDir(f: Fixture, rel: string, spec: PluginSpec = {}): Promise<string> {
  const dir = f.claude('plugins', 'cache', rel)
  await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), spec.manifest ?? { name: path.basename(rel) })
  if (spec.mcpJson !== undefined) await f.write(path.join(dir, '.mcp.json'), spec.mcpJson)
  for (const [n, body] of Object.entries(spec.commands ?? {})) await f.write(path.join(dir, 'commands', n + '.md'), body)
  for (const [n, body] of Object.entries(spec.skills ?? {})) await f.write(path.join(dir, 'skills', n, 'SKILL.md'), body)
  return dir
}

type Entry = { scope: string; installPath: string; projectPath?: string; lastUpdated?: string }

async function installed(f: Fixture, plugins: Record<string, Entry[]>): Promise<void> {
  await f.write(f.claude('plugins', 'installed_plugins.json'), { version: 2, plugins })
}

const fm = (description: string, name?: string) =>
  '---\n' + (name ? 'name: ' + name + '\n' : '') + 'description: ' + description + '\n---\nbody'
const names = (l: { name: string }[]) => l.map((i) => i.name)
const plugin = (r: LibraryScan, name: string) => r.plugins.find((p) => p.name === name)
const EMPTY = { skills: [], plugins: [], mcpServers: [], claudeAiConnectors: [], skipped: [], truncated: false }

describe('claude dir', () => {
  it('reports found:false when ~/.claude is absent', async () => {
    const f = get()
    expect(await scanLibrary({ claudeHome: f.outside })).toEqual({ found: false })
  })

  it('an empty ~/.claude is an empty, clean scan (absent sources are not skips)', async () => {
    expect(await get().scan()).toEqual(EMPTY)
  })
})

describe('LLOCAL-AC1 user scope only', () => {
  it('user scope only: skills, plugins and MCP server names, never project or local origins', async () => {
    const f = get()
    const api = path.join(f.home, 'work', 'api')
    await mkdir(api, { recursive: true })
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { github: { command: 'npx' }, sentry: { type: 'http', url: 'https://s.example' } },
      projects: { [api]: { mcpServers: { projdb: { command: 'npx' }, 'local-only': { command: 'x' } } } },
    })
    await f.write(path.join(api, '.mcp.json'), { mcpServers: { 'project-file': { command: 'psql' } } })
    const mine = await pluginDir(f, 'mk/mine/1.0.0', {
      manifest: { name: 'mine', description: 'My plugin', mcpServers: { inline: { command: 'a' } } },
      mcpJson: { mcpServers: { filed: { command: 'b' } } },
      commands: { ship: '---\ndescription: Ship it\nargument-hint: <ticket>\n---\nbody' },
      skills: { audit: fm('Audit', 'audit') },
    })
    const loc = await pluginDir(f, 'mk/localplug/1.0.0', { commands: { nope: fm('x') } })
    const proj = await pluginDir(f, 'mk/projplug/1.0.0', { commands: { nope: fm('x') } })
    await installed(f, {
      'mine@mk': [{ scope: 'user', installPath: mine }],
      'localplug@mk': [{ scope: 'local', projectPath: api, installPath: loc }],
      'projplug@mk': [{ scope: 'project', projectPath: api, installPath: proj }],
    })
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), fm('Read PDFs', 'pdf'))

    const r = await f.scan()
    expect(r.skills).toEqual([{ name: 'pdf', description: 'Read PDFs' }])
    expect(r.mcpServers).toEqual([{ name: 'github' }, { name: 'sentry' }])
    expect(r.plugins).toEqual([
      {
        name: 'mine',
        marketplace: 'mk',
        description: 'My plugin',
        disabled: false,
        commands: [{ name: 'ship', description: 'Ship it', argument_hint: '<ticket>' }],
        skills: [{ name: 'audit', description: 'Audit' }],
        mcpServers: [{ name: 'filed' }, { name: 'inline' }],
      },
    ])
    expect(r.skipped).toEqual([])
    const text = JSON.stringify(r)
    for (const w of ['projdb', 'local-only', 'project-file', 'localplug', 'projplug', 'work', 'projectPath', 'origins']) {
      expect(text, w).not.toContain(w)
    }
  })
})

describe('LLOCAL-AC2 an MCP entry is its name only', () => {
  it('an MCP entry carries only its name, never command, args, url, env or headers', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: {
        remote: { type: 'http', url: 'https://mcp.example.com/x?key=URLSECRET', headers: { Authorization: 'Bearer HDRSECRET' } },
        local: { command: 'CMDSECRET', args: ['--token', 'ARGSECRET'], env: { K: 'ENVSECRET' } },
      },
    })
    const dir = await pluginDir(f, 'mk/p/1.0.0', {
      manifest: { name: 'p', mcpServers: { pm: { command: 'PCMD', args: ['PARG'], env: { E: 'PENV' } } } },
      mcpJson: { mcpServers: { pj: { type: 'sse', url: 'https://p.example/PURL', headers: { X: 'PHDR' } } } },
    })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(r.mcpServers).toEqual([{ name: 'local' }, { name: 'remote' }])
    expect(plugin(r, 'p')?.mcpServers).toEqual([{ name: 'pj' }, { name: 'pm' }])
    for (const e of [...r.mcpServers, ...(plugin(r, 'p')?.mcpServers ?? [])]) expect(Object.keys(e)).toEqual(['name'])
    const text = JSON.stringify(r)
    for (const w of ['SECRET', 'example', 'PCMD', 'PARG', 'PENV', 'PURL', 'PHDR', 'Bearer', 'http', 'sse', '"command"', '"args"', '"env"', '"headers"', '"url"']) {
      expect(text, w).not.toContain(w)
    }
  })
})

describe('LLOCAL-AC3 claude.ai connectors', () => {
  it('claude.ai connectors come from claudeAiMcpEverConnected names only, labelled seen before', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      claudeAiMcpEverConnected: ['claude.ai Supabase', 'claude.ai Canva', 'claude.ai Canva'],
      claudeAiMcpEverConnectedDetail: { 'claude.ai Hidden': { token: 'TOKSECRET' } },
      mcpServers: {},
    })
    const r = await f.scan()
    expect(r.claudeAiConnectors).toEqual([{ name: 'claude.ai Canva' }, { name: 'claude.ai Supabase' }])
    expect(r.mcpServers).toEqual([])
    expect(JSON.stringify(r)).not.toContain('TOKSECRET')
    expect(JSON.stringify(r)).not.toContain('Hidden')
    expect(r.skipped).toEqual([])
  })

  it('a non-array value, a non-string or an unprintable entry is ignored or skipped as invalid', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), { claudeAiMcpEverConnected: ['claude.ai Ok', 7, '', 'bad\x00name', 'x'.repeat(200)] })
    const r = await f.scan()
    expect(r.claudeAiConnectors).toEqual([{ name: 'claude.ai Ok' }])
    expect(r.skipped).toEqual(Array.from({ length: 4 }, () => ({ source: 'claude_json', reason: 'invalid' })))
    await f.write(path.join(f.home, '.claude.json'), { claudeAiMcpEverConnected: 'claude.ai Ok' })
    expect((await f.scan()).claudeAiConnectors).toEqual([])
  })
})

describe('~/.claude.json', () => {
  it('an absent file is empty and not a skip; a malformed or oversized one skips claude_json only', async () => {
    const f = get()
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('Alpha'))
    expect(await f.scan()).toMatchObject({ mcpServers: [], skipped: [] })
    await f.write(path.join(f.home, '.claude.json'), '{ nope')
    let r = await f.scan()
    expect(names(r.skills)).toEqual(['a'])
    expect(r.skipped).toEqual([{ source: 'claude_json', reason: 'invalid' }])
    await writeFile(path.join(f.home, '.claude.json'), 'x'.repeat(LIBRARY_MAX_CONFIG_BYTES + 1))
    r = await f.scan()
    expect(r.skipped).toEqual([{ source: 'claude_json', reason: 'too_large' }])
  })

  it('an MCP name that is not a Library name is skipped as invalid; a non-object mcpServers is empty', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { 'bad name': {}, good: {} } })
    const r = await f.scan()
    expect(r.mcpServers).toEqual([{ name: 'good' }])
    expect(r.skipped).toEqual([{ source: 'claude_json', reason: 'invalid' }])
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: ['a', 'b'] })
    expect((await f.scan()).mcpServers).toEqual([])
  })
})

describe('plugins', () => {
  it('a plugin switched off in settings is listed with disabled: true; others stay false', async () => {
    const f = get()
    const off = await pluginDir(f, 'mk/off/1.0.0', { commands: { go: fm('Go') } })
    const on = await pluginDir(f, 'mk/on/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, {
      'off@mk': [{ scope: 'user', installPath: off }],
      'on@mk': [{ scope: 'user', installPath: on }],
    })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'off@mk': false, 'on@mk': true } })
    const r = await f.scan()
    expect(r.plugins.map((p) => p.name + ':' + p.disabled)).toEqual(['off:true', 'on:false'])
  })

  it('an unreadable settings.json skips claude_settings and marks nothing; an absent one is not a skip', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    expect((await f.scan()).skipped).toEqual([])
    await f.write(f.claude('settings.json'), '{ nope')
    const r = await f.scan()
    expect(r.skipped).toEqual([{ source: 'claude_settings', reason: 'invalid' }])
    expect(r.plugins.map((p) => p.disabled)).toEqual([false])
  })

  it('a plugin with a user entry and a project entry is listed from its user entry', async () => {
    const f = get()
    const p = path.join(f.home, 'proj')
    await mkdir(p, { recursive: true })
    const userDir = await pluginDir(f, 'mk/two/1.0.0', { commands: { a: fm('A') } })
    const projDir = await pluginDir(f, 'mk/two/2.0.0', { commands: { b: fm('B') } })
    await installed(f, {
      'two@mk': [
        { scope: 'project', projectPath: p, installPath: projDir, lastUpdated: '2026-02-01T00:00:00Z' },
        { scope: 'user', installPath: userDir, lastUpdated: '2026-01-01T00:00:00Z' },
      ],
    })
    const r = await f.scan()
    expect(names(plugin(r, 'two')?.commands ?? [])).toEqual(['a'])
  })

  it('the same plugin name from two marketplaces is offered once, first key kept', async () => {
    const f = get()
    const a = await pluginDir(f, 'amk/dup/1.0.0', { commands: { run: fm('from a') } })
    const b = await pluginDir(f, 'bmk/dup/1.0.0', { commands: { run: fm('from b') } })
    await installed(f, {
      'dup@bmk': [{ scope: 'user', installPath: b }],
      'dup@amk': [{ scope: 'user', installPath: a }],
    })
    const r = await f.scan()
    expect(r.plugins).toHaveLength(1)
    expect(r.plugins[0]).toMatchObject({ marketplace: 'amk', commands: [{ description: 'from a' }] })
  })

  it('synced plugins and synced skills are not read', async () => {
    const f = get()
    await f.write(f.claude('plugins', 'synced', 'root', 'syn', 'commands', 'nope.md'), fm('x'))
    await f.write(f.claude('skills', 'synced', 'acct', 'SKILL.md'), fm('synced skill', 'acct'))
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), fm('Read PDFs', 'pdf'))
    const r = await f.scan()
    expect(r.plugins).toEqual([])
    expect(r.skills).toEqual([{ name: 'pdf', description: 'Read PDFs' }])
  })

  it('an entry that is not user scope is not a plugin', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, { 'p@mk': [{ scope: 'local', projectPath: f.home, installPath: dir }, { scope: 'managed', installPath: dir }] })
    const r = await f.scan()
    expect(r.plugins).toEqual([])
    expect(r.skipped).toEqual([])
  })

  it('lists commands and skills with descriptions; a skill name falls back to its folder', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', {
      commands: { Run: fm('Run it'), Plain: fm('No hint') },
      skills: { 'by-folder': fm('Folder named'), named: fm('Has a name', 'real-name') },
    })
    await f.write(path.join(dir, 'commands', 'notes.txt'), 'not a command')
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const p = plugin(await f.scan(), 'p')
    expect(names(p?.commands ?? [])).toEqual(['Plain', 'Run'])
    expect(p?.commands[0]?.argument_hint).toBeNull()
    expect(names(p?.skills ?? [])).toEqual(['by-folder', 'real-name'])
  })

  it('a plugin.json that is malformed is skipped as invalid; the plugin stays without a description', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { manifest: '{ nope', commands: { go: fm('Go') } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(plugin(r, 'p')).toMatchObject({ description: null, mcpServers: [] })
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'invalid' }])
  })

  it('a description over 500 characters is cut to 500 ending with an ellipsis', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { long: fm('x'.repeat(600)) } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const d = plugin(await f.scan(), 'p')?.commands[0]?.description
    expect(d).toHaveLength(500)
    expect(d?.endsWith('…')).toBe(true)
  })

  it('a command or skill with broken frontmatter is skipped as invalid; the rest stay', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', {
      commands: { ok: fm('fine'), broken: '---\ndescription: never closed\nbody' },
      skills: { bad: '---\nname: bad\ndescription: "no end quote\n---\nbody' },
    })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(names(plugin(r, 'p')?.commands ?? [])).toEqual(['ok'])
    expect(r.skipped).toEqual([
      { source: 'installed_plugins', reason: 'invalid' },
      { source: 'installed_plugins', reason: 'invalid' },
    ])
  })

  it('an oversized command file is skipped; the rest of the plugin stays', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { ok: fm('fine') } })
    await writeFile(path.join(dir, 'commands', 'big.md'), 'x'.repeat(LIBRARY_MAX_FILE_BYTES + 1))
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(names(plugin(r, 'p')?.commands ?? [])).toEqual(['ok'])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'too_large' }])
  })

  it('an item name that is not a Library name is skipped as invalid', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { 'bad name': fm('x'), good: fm('y') } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(names(plugin(r, 'p')?.commands ?? [])).toEqual(['good'])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'invalid' }])
  })

  it('an installed_plugins.json over the size limit or malformed skips only installed_plugins', async () => {
    const f = get()
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('Alpha'))
    await mkdir(f.claude('plugins'), { recursive: true })
    await writeFile(f.claude('plugins', 'installed_plugins.json'), 'x'.repeat(LIBRARY_MAX_CONFIG_BYTES + 1))
    let r = await f.scan()
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'too_large' }])
    await f.write(f.claude('plugins', 'installed_plugins.json'), '[')
    r = await f.scan()
    expect(names(r.skills)).toEqual(['a'])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'invalid' }])
  })

  it('a plugin with a missing installPath is skipped; the others are listed', async () => {
    const f = get()
    const ok = await pluginDir(f, 'mk/ok/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, {
      'gone@mk': [{ scope: 'user', installPath: f.claude('plugins', 'cache', 'mk', 'gone', '1.0.0') }],
      'ok@mk': [{ scope: 'user', installPath: ok }],
    })
    const r = await f.scan()
    expect(names(r.plugins)).toEqual(['ok'])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'not_found' }])
  })
})

describe('standalone skills', () => {
  it('reads skills/*/SKILL.md, not skills/synced; folder name when no frontmatter name', async () => {
    const f = get()
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('Alpha'))
    await f.write(f.claude('skills', 'synced', 's', 'SKILL.md'), fm('Hidden', 's'))
    expect((await f.scan()).skills).toEqual([{ name: 'a', description: 'Alpha' }])
  })
})

describe('links and junctions are never followed', () => {
  it('an installPath that is a junction is skipped as symlink', async () => {
    const f = get()
    const real = await pluginDir(f, 'mk/real/1.0.0', { commands: { go: fm('Go') } })
    const link = f.claude('plugins', 'cache', 'mk', 'link')
    await f.junction(real, link)
    await installed(f, { 'link@mk': [{ scope: 'user', installPath: link }] })
    const r = await f.scan()
    expect(r.plugins).toEqual([])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'symlink' }])
  })

  it('an installPath outside ~/.claude/plugins is outside_root', async () => {
    const f = get()
    const outside = path.join(f.outside, 'evil')
    await f.write(path.join(outside, 'commands', 'x.md'), fm('x'))
    await installed(f, { 'evil@mk': [{ scope: 'user', installPath: outside }] })
    const r = await f.scan()
    expect(r.plugins).toEqual([])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'outside_root' }])
  })

  it('a plugin skills/ subfolder junction pointing outside is not followed', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0')
    await f.write(path.join(f.outside, 'esc', 'SKILL.md'), fm('escaped'))
    await f.junction(path.join(f.outside, 'esc'), path.join(dir, 'skills', 'esc'))
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(plugin(r, 'p')?.skills).toEqual([])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'symlink' }])
  })

  it('a plugin .mcp.json that is a link is not read', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0')
    await f.write(path.join(f.outside, 'mcp.json'), { mcpServers: { leaked: {} } })
    await f.junction(path.join(f.outside, 'mcp.json'), path.join(dir, '.mcp.json'))
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(plugin(r, 'p')?.mcpServers).toEqual([])
    expect(JSON.stringify(r)).not.toContain('leaked')
  })

  it('a skills/<name> junction is skipped with source user_skills', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'esc', 'SKILL.md'), fm('escaped'))
    await f.junction(path.join(f.outside, 'esc'), f.claude('skills', 'esc'))
    const r = await f.scan()
    expect(r.skills).toEqual([])
    expect(r.skipped).toEqual([{ source: 'user_skills', reason: 'symlink' }])
  })

  it('a skills/ root that is itself a junction is skipped as a whole', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'sk', 'a', 'SKILL.md'), fm('a'))
    await f.junction(path.join(f.outside, 'sk'), f.claude('skills'))
    const r = await f.scan()
    expect(r.skills).toEqual([])
    expect(r.skipped).toEqual([{ source: 'user_skills', reason: 'symlink' }])
  })
})

describe('limits', () => {
  it('stops at 500 entries in all with truncated: true', async () => {
    const f = get()
    for (let i = 0; i < LIBRARY_MAX_ITEMS + 5; i++) await f.write(f.claude('skills', 's' + i, 'SKILL.md'), fm('x'))
    const r = await f.scan()
    expect(r.skills).toHaveLength(LIBRARY_MAX_ITEMS)
    expect(r.truncated).toBe(true)
  })

  it('MCP names count toward the same cap', async () => {
    const f = get()
    const servers = Object.fromEntries(Array.from({ length: LIBRARY_MAX_ITEMS + 5 }, (_, i) => ['m' + i, {}]))
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: servers })
    const r = await f.scan()
    expect(r.mcpServers).toHaveLength(LIBRARY_MAX_ITEMS)
    expect(r.truncated).toBe(true)
  })

  it('stops reading after 2000 files with truncated: true', async () => {
    const f = get()
    for (let i = 0; i < 2010; i++) await f.write(f.claude('skills', 's' + i, 'SKILL.md'), fm('x'))
    const r = await f.scan()
    expect(r.truncated).toBe(true)
    expect(r.skills.length).toBeLessThanOrEqual(2000)
  })

  it('more than 100 skips mark the scan truncated', async () => {
    const f = get()
    for (let i = 0; i < 105; i++) await f.write(f.claude('skills', 'bad name ' + i, 'SKILL.md'), fm('x', 'bad name ' + i))
    const r = await f.scan()
    expect(r.skipped).toHaveLength(100)
    expect(r.truncated).toBe(true)
  })
})

describe('read-only guarantee (ADR-0006)', () => {
  async function snapshot(dir: string): Promise<string[]> {
    const out: string[] = []
    for (const e of await readdir(dir, { withFileTypes: true, recursive: true })) {
      const p = path.join(e.parentPath, e.name)
      out.push(p + ':' + (e.isFile() ? (await stat(p)).size : 'dir'))
    }
    return out.sort()
  }

  it('a full scan changes nothing on disk', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') }, mcpJson: { mcpServers: { a: {} } } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('A'))
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { x: {} }, claudeAiMcpEverConnected: ['claude.ai X'] })
    const before = await snapshot(f.home)
    await f.scan()
    expect(await snapshot(f.home)).toEqual(before)
  })
})

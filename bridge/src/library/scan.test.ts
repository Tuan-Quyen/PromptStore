import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LIBRARY_MAX_CONFIG_BYTES, LIBRARY_MAX_FILE_BYTES, LIBRARY_MAX_ITEMS, type ScanResponse } from '@shared/library'
import { scanLibrary } from './scan'
import { setupFixture, type Fixture } from './testFixture'

const get = setupFixture()

type PluginSpec = {
  commands?: Record<string, string>
  skills?: Record<string, string>
  mcp?: unknown
}

/** Writes a plugin install folder under ~/.claude/plugins/cache and returns its path. */
async function pluginDir(f: Fixture, rel: string, spec: PluginSpec): Promise<string> {
  const dir = f.claude('plugins', 'cache', rel)
  await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), { name: path.basename(rel) })
  for (const [n, body] of Object.entries(spec.commands ?? {})) await f.write(path.join(dir, 'commands', `${n}.md`), body)
  for (const [n, body] of Object.entries(spec.skills ?? {})) await f.write(path.join(dir, 'skills', n, 'SKILL.md'), body)
  if (spec.mcp !== undefined) await f.write(path.join(dir, '.mcp.json'), spec.mcp as object)
  return dir
}

type Entry = { scope: string; installPath: string; projectPath?: string; lastUpdated?: string }

async function installed(f: Fixture, plugins: Record<string, Entry[]>): Promise<void> {
  await f.write(f.claude('plugins', 'installed_plugins.json'), { version: 2, plugins })
}

const fm = (description: string, name?: string) =>
  `---\n${name ? `name: ${name}\n` : ''}description: ${description}\n---\nbody`
const ids = (r: ScanResponse) => r.items.map((i) => `${i.type}:${i.plugin}:${i.name}`).sort()

describe('claude dir', () => {
  it('reports found:false when ~/.claude is absent', async () => {
    const f = get()
    expect(await scanLibrary({ claudeHome: f.outside })).toEqual({ found: false })
  })

  it('an empty ~/.claude is an empty, clean scan (absent sources are not skips)', async () => {
    expect(await get().scan()).toEqual({ items: [], skipped: [], truncated: false })
  })
})

describe('user scope only (AC8, AC14, AC15)', () => {
  it('offers only user-scope items and never env, args, url or headers', async () => {
    const f = get()
    const userDir = await pluginDir(f, 'mk/mine/1.0.0', {
      commands: { run: fm('Run it') },
      skills: { review: fm('Review code', 'review') },
      mcp: { mcpServers: { 'plug-srv': { command: 'node', args: ['--token', 'ARGSECRET'], env: { K: 'ENVSECRET' } } } },
    })
    const projDir = await pluginDir(f, 'mk/proj/1.0.0', { commands: { nope: fm('x') } })
    const localDir = await pluginDir(f, 'mk/loc/1.0.0', { commands: { nope: fm('x') } })
    await installed(f, {
      'mine@mk': [{ scope: 'user', installPath: userDir }],
      'proj@mk': [{ scope: 'project', projectPath: '/some/project', installPath: projDir }],
      'loc@mk': [{ scope: 'local', projectPath: '/some/project', installPath: localDir }],
    })
    // Synced plugins and synced skills are not user scope.
    await f.write(f.claude('plugins', 'synced', 'root', 'manifest.json'), {
      plugins: [{ name: 'syn', marketplaceName: 'm' }],
    })
    await f.write(f.claude('plugins', 'synced', 'root', 'syn', '.claude-plugin', 'plugin.json'), { name: 'syn' })
    await f.write(f.claude('plugins', 'synced', 'root', 'syn', 'commands', 'nope.md'), fm('x'))
    await f.write(f.claude('skills', 'synced', 'acct', 'SKILL.md'), fm('synced skill', 'acct'))
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), fm('Read PDFs', 'pdf'))
    await f.write(f.home + '/.claude.json', {
      mcpServers: {
        remote: { type: 'http', url: 'https://mcp.example.com/p?key=URLSECRET', headers: { Authorization: 'Bearer HDRSECRET' } },
        local: { command: 'npx', args: ['ARGSECRET2'], env: { TOKEN: 'ENVSECRET2' } },
      },
      projects: { '/some/project': { mcpServers: { projonly: { command: 'x' } }, disabledMcpServers: ['remote'] } },
    })

    const r = await f.scan()
    expect(ids(r)).toEqual([
      'command:mine:run',
      'mcp::local',
      'mcp::remote',
      'mcp:mine:plug-srv',
      'skill::pdf',
      'skill:mine:review',
    ])
    expect(r.items.find((i) => i.name === 'remote')).toEqual({
      type: 'mcp',
      plugin: '',
      name: 'remote',
      description: null,
      transport: 'http',
    })
    expect(r.skipped).toEqual([])
    const text = JSON.stringify(r)
    for (const secret of ['SECRET', 'mcp.example.com', 'Bearer', 'node', 'npx', 'Authorization', 'TOKEN']) {
      expect(text).not.toContain(secret)
    }
    for (const item of r.items) expect(Object.keys(item).filter((k) => k !== 'argument_hint').sort()).toEqual(['description', 'name', 'plugin', 'transport', 'type'])
  })

  it('an installed but disabled user plugin is still offered: the user ticks, no enabled filter', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/off/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, { 'off@mk': [{ scope: 'user', installPath: dir }] })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'off@mk': false } })
    await f.write(f.claude('plugins', 'blocklist.json'), { plugins: [{ plugin: 'off@mk' }] })
    expect(ids(await f.scan())).toEqual(['command:off:go'])
  })

  it('a plugin installed at user and project scope is offered once, from its user entry', async () => {
    const f = get()
    const userDir = await pluginDir(f, 'mk/two/1.0.0', { commands: { a: fm('A') } })
    const projDir = await pluginDir(f, 'mk/two/2.0.0', { commands: { b: fm('B') } })
    await installed(f, {
      'two@mk': [
        { scope: 'project', projectPath: '/p', installPath: projDir, lastUpdated: '2026-02-01T00:00:00Z' },
        { scope: 'user', installPath: userDir, lastUpdated: '2026-01-01T00:00:00Z' },
      ],
    })
    expect(ids(await f.scan())).toEqual(['command:two:a'])
  })

  it('the same plugin name from two marketplaces is offered once, first read kept (E5)', async () => {
    const f = get()
    const a = await pluginDir(f, 'amk/dup/1.0.0', { commands: { run: fm('from a') } })
    const b = await pluginDir(f, 'bmk/dup/1.0.0', { commands: { run: fm('from b') } })
    await installed(f, {
      'dup@bmk': [{ scope: 'user', installPath: b }],
      'dup@amk': [{ scope: 'user', installPath: a }],
    })
    const r = await f.scan()
    expect(r.items).toHaveLength(1)
    expect(r.items[0]?.description).toBe('from a')
  })
})

describe('plugin content', () => {
  it('lists commands and skills with descriptions; a skill name falls back to its folder', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', {
      commands: { Run: fm('Run it') },
      skills: { 'by-folder': fm('Folder named'), named: fm('Has a name', 'real-name') },
    })
    await f.write(path.join(dir, 'commands', 'notes.txt'), 'not a command')
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(ids(r)).toEqual(['command:p:Run', 'skill:p:by-folder', 'skill:p:real-name'])
    expect(r.items.find((i) => i.name === 'Run')?.description).toBe('Run it')
  })

  it('GLEAN-AC7: a command with argument-hint frontmatter carries it; one without has null', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', {
      commands: {
        Hinted: '---\ndescription: With hint\nargument-hint: <ticket> [--fast]\n---\nbody',
        Plain: fm('No hint'),
      },
    })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(r.items.find((i) => i.name === 'Hinted')?.argument_hint).toBe('<ticket> [--fast]')
    expect(r.items.find((i) => i.name === 'Plain')?.argument_hint).toBeNull()
  })

  it('reads a top-level server map when .mcp.json has no mcpServers key, with transport inference', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', {
      mcp: {
        a: { type: 'sse', url: 'https://x' },
        b: { command: 'x' },
        c: { url: 'https://y' },
        d: {},
        scripts: { a: 'b' },
      },
    })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(Object.fromEntries(r.items.map((i) => [i.name, i.transport]))).toEqual({ a: 'sse', b: 'stdio', c: 'http' })
  })

  it('a description over 500 characters is cut', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { long: fm('x'.repeat(900)) } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    expect((await f.scan()).items[0]?.description).toHaveLength(500)
  })

  it('a description of 600 characters is cut to exactly 500 ending with an ellipsis', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { long: fm('x'.repeat(600)) } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const d = (await f.scan()).items[0]?.description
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
    expect(ids(r)).toEqual(['command:p:ok'])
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
    expect(ids(r)).toEqual(['command:p:ok'])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'too_large' }])
  })

  it('an item name that is not a Library name is skipped as invalid', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { 'bad name': fm('x'), good: fm('y') } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(ids(r)).toEqual(['command:p:good'])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'invalid' }])
  })
})

describe('standalone skills and ~/.claude.json', () => {
  it('reads skills/*/SKILL.md, not skills/synced; folder name when no frontmatter name', async () => {
    const f = get()
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('Alpha'))
    await f.write(f.claude('skills', 'synced', 's', 'SKILL.md'), fm('Hidden', 's'))
    const r = await f.scan()
    expect(r.items).toEqual([{ type: 'skill', plugin: '', name: 'a', description: 'Alpha', argument_hint: null, transport: null }])
  })

  it('a malformed ~/.claude.json skips only claude_json; plugins and skills still come', async () => {
    const f = get()
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('Alpha'))
    await f.write(f.home + '/.claude.json', '{ nope')
    const r = await f.scan()
    expect(ids(r)).toEqual(['skill::a'])
    expect(r.skipped).toEqual([{ source: 'claude_json', reason: 'invalid' }])
  })

  it('a ~/.claude.json over the size limit is skipped as too_large; skills still come', async () => {
    const f = get()
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('Alpha'))
    await writeFile(f.home + '/.claude.json', 'x'.repeat(LIBRARY_MAX_CONFIG_BYTES + 1))
    const r = await f.scan()
    expect(ids(r)).toEqual(['skill::a'])
    expect(r.skipped).toEqual([{ source: 'claude_json', reason: 'too_large' }])
  })

  it('an installed_plugins.json over the size limit is skipped as too_large', async () => {
    const f = get()
    await mkdir(f.claude('plugins'), { recursive: true })
    await writeFile(f.claude('plugins', 'installed_plugins.json'), 'x'.repeat(LIBRARY_MAX_CONFIG_BYTES + 1))
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'too_large' }])
  })

  it('an invalid server name is skipped; the others stay', async () => {
    const f = get()
    await f.write(f.home + '/.claude.json', { mcpServers: { ok: { command: 'x' }, '../bad': { command: 'x' } } })
    const r = await f.scan()
    expect(ids(r)).toEqual(['mcp::ok'])
    expect(r.skipped).toEqual([{ source: 'claude_json', reason: 'invalid' }])
  })

  it('a malformed installed_plugins.json skips only installed_plugins', async () => {
    const f = get()
    await f.write(f.claude('plugins', 'installed_plugins.json'), '[')
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('Alpha'))
    const r = await f.scan()
    expect(ids(r)).toEqual(['skill::a'])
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
    expect(ids(r)).toEqual(['command:ok:go'])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'not_found' }])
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
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'symlink' }])
  })

  it('an installPath outside ~/.claude/plugins is outside_root', async () => {
    const f = get()
    const outside = path.join(f.outside, 'evil')
    await f.write(path.join(outside, 'commands', 'x.md'), fm('x'))
    await installed(f, { 'evil@mk': [{ scope: 'user', installPath: outside }] })
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'outside_root' }])
  })

  it('a plugin skills/ subfolder junction pointing outside is not followed', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', {})
    await f.write(path.join(f.outside, 'esc', 'SKILL.md'), fm('escaped'))
    await f.junction(path.join(f.outside, 'esc'), path.join(dir, 'skills', 'esc'))
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'symlink' }])
  })

  it('a skills/<name> junction is skipped with source user_skills', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'esc', 'SKILL.md'), fm('escaped'))
    await f.junction(path.join(f.outside, 'esc'), f.claude('skills', 'esc'))
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ source: 'user_skills', reason: 'symlink' }])
  })

  it('a skills/ root that is itself a junction is skipped as a whole', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'sk', 'a', 'SKILL.md'), fm('a'))
    await f.junction(path.join(f.outside, 'sk'), f.claude('skills'))
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ source: 'user_skills', reason: 'symlink' }])
  })
})

describe('limits', () => {
  it('stops at 500 items with truncated: true', async () => {
    const f = get()
    const servers = Object.fromEntries(Array.from({ length: LIBRARY_MAX_ITEMS + 5 }, (_, i) => [`s${i}`, { command: 'x' }]))
    await f.write(f.home + '/.claude.json', { mcpServers: servers })
    const r = await f.scan()
    expect(r.items).toHaveLength(LIBRARY_MAX_ITEMS)
    expect(r.truncated).toBe(true)
  })

  it('stops reading after 2000 files with truncated: true', async () => {
    const f = get()
    for (let i = 0; i < 2010; i++) await f.write(f.claude('skills', `s${i}`, 'SKILL.md'), fm('x'))
    const r = await f.scan()
    expect(r.truncated).toBe(true)
    expect(r.items.length).toBeLessThanOrEqual(2000)
  })

  it('more than 100 skips mark the scan truncated', async () => {
    const f = get()
    for (let i = 0; i < 105; i++) await f.write(f.claude('skills', `bad name ${i}`, 'SKILL.md'), fm('x', `bad name ${i}`))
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
      out.push(`${p}:${e.isFile() ? (await stat(p)).size : 'dir'}`)
    }
    return out.sort()
  }

  it('a full scan changes nothing on disk', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') }, mcp: { mcpServers: { s: { command: 'x' } } } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('A'))
    await mkdir(f.claude('empty'), { recursive: true })
    const before = await snapshot(f.home)
    await f.scan()
    expect(await snapshot(f.home)).toEqual(before)
  })
})

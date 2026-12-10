import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  LIBRARY_MAX_CONFIG_BYTES,
  LIBRARY_MAX_FILE_BYTES,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_ORIGINS,
  type ScanOrigin,
  type ScanResponse,
} from '@shared/library'
import { scanLibrary } from './scan'
import { setupFixture, type Fixture } from './testFixture'

const get = setupFixture()

type PluginSpec = {
  commands?: Record<string, string>
  skills?: Record<string, string>
}

/** Writes a plugin install folder under ~/.claude/plugins/cache and returns its path. */
async function pluginDir(f: Fixture, rel: string, spec: PluginSpec): Promise<string> {
  const dir = f.claude('plugins', 'cache', rel)
  await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), { name: path.basename(rel) })
  for (const [n, body] of Object.entries(spec.commands ?? {})) await f.write(path.join(dir, 'commands', `${n}.md`), body)
  for (const [n, body] of Object.entries(spec.skills ?? {})) await f.write(path.join(dir, 'skills', n, 'SKILL.md'), body)
  return dir
}

type Entry = { scope: string; installPath: string; projectPath?: string; lastUpdated?: string }

async function installed(f: Fixture, plugins: Record<string, Entry[]>): Promise<void> {
  await f.write(f.claude('plugins', 'installed_plugins.json'), { version: 2, plugins })
}

const fm = (description: string, name?: string) =>
  `---\n${name ? `name: ${name}\n` : ''}description: ${description}\n---\nbody`
const ids = (r: ScanResponse) => r.items.map((i) => `${i.type}:${i.plugin}:${i.name}`).sort()
const userO: ScanOrigin = { scope: 'user', path: null, missing: false }
const localO = (p: string, missing = false): ScanOrigin => ({ scope: 'local', path: p, missing })
const projectO = (p: string, missing = false): ScanOrigin => ({ scope: 'project', path: p, missing })
const find = (r: ScanResponse, name: string, plugin = '') => r.items.find((i) => i.name === name && i.plugin === plugin)

describe('claude dir', () => {
  it('reports found:false when ~/.claude is absent', async () => {
    const f = get()
    expect(await scanLibrary({ claudeHome: f.outside })).toEqual({ found: false })
  })

  it('an empty ~/.claude is an empty, clean scan (absent sources are not skips)', async () => {
    expect(await get().scan()).toEqual({ items: [], skipped: [], truncated: false })
  })
})

describe('no MCP anywhere (ADR-0019)', () => {
  it('scan returns no mcp items from any scope', async () => {
    const f = get()
    const api = path.join(f.home, 'work', 'api')
    await mkdir(api, { recursive: true })
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { github: { command: 'npx', args: ['ARGSECRET'], env: { K: 'ENVSECRET' } } },
      projects: { [api]: { mcpServers: { sentry: { type: 'http', url: 'https://s.example/?k=URLSECRET' } } } },
      claudeAiMcpEverConnected: ['claude.ai Linear', 'claude.ai Notion'],
    })
    await f.write(path.join(api, '.mcp.json'), { mcpServers: { db: { command: 'psql' } } })
    const acme = await pluginDir(f, 'market/acme/1.0.0', { commands: { ship: fm('Ship it') }, skills: { audit: fm('Audit', 'audit') } })
    await f.write(path.join(acme, '.mcp.json'), { mcpServers: { 'acme-db': { command: 'node', env: { T: 'ENVSECRET2' } } } })
    await f.write(path.join(acme, '.claude-plugin', 'plugin.json'), {
      name: 'acme',
      mcpServers: { inline: { type: 'http', url: 'https://d.example' } },
    })
    await installed(f, { 'acme@market': [{ scope: 'local', projectPath: api, installPath: acme }] })
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), fm('Read PDFs', 'pdf'))

    const r = await f.scan()
    expect(ids(r)).toEqual(['command:acme:ship', 'skill::pdf', 'skill:acme:audit'])
    expect(r.items.some((i) => (i.type as string) === 'mcp')).toBe(false)
    // Nothing from ~/.claude.json, .mcp.json or plugin.json is read: no skip either.
    expect(r.skipped).toEqual([])
    expect(r.truncated).toBe(false)
    const text = JSON.stringify(r)
    for (const word of ['SECRET', 'example', 'psql', 'npx', 'node', 'github', 'sentry', 'Linear', 'Notion', 'acme-db', 'inline', 'claude.ai', 'transport']) {
      expect(text, word).not.toContain(word)
    }
  })

  it('a malformed or oversized ~/.claude.json, .mcp.json or plugin.json is never read: no skip', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') } })
    await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), '{ nope')
    await f.write(path.join(dir, '.mcp.json'), '{ nope')
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    await writeFile(f.home + '/.claude.json', 'x'.repeat(LIBRARY_MAX_CONFIG_BYTES + 1))
    const r = await f.scan()
    expect(ids(r)).toEqual(['command:p:go'])
    expect(r.skipped).toEqual([])
  })
})

describe('plugins of every scope and standalone skills (LCOL-AC11..AC17)', () => {
  it('lists a local-scope plugin with a Local origin, a user plugin disabled, and every item once', async () => {
    const f = get()
    const api = path.join(f.home, 'work', 'api')
    await mkdir(api, { recursive: true })
    const acme = await pluginDir(f, 'market/acme/1.0.0', { commands: { ship: fm('Ship it') } })
    const docs = await pluginDir(f, 'market/docs-kit/1.0.0', { skills: { write: fm('Write', 'write') } })
    await installed(f, {
      'acme@market': [{ scope: 'local', projectPath: api, installPath: acme }],
      'docs-kit@market': [{ scope: 'user', installPath: docs }],
    })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'docs-kit@market': false, 'acme@market': true } })
    const r = await f.scan()
    expect(ids(r)).toEqual(['command:acme:ship', 'skill:docs-kit:write'])
    expect(find(r, 'ship', 'acme')).toEqual({
      type: 'command', plugin: 'acme', name: 'ship', description: 'Ship it', argument_hint: null,
      origins: [localO('~/work/api')], disabled: false,
    })
    expect(find(r, 'write', 'docs-kit')).toMatchObject({ origins: [userO], disabled: true })
    for (const i of r.items) expect(Object.keys(i).sort()).toEqual(['argument_hint', 'description', 'disabled', 'name', 'origins', 'plugin', 'type'])
  })

  it('a project folder that is gone is a missing origin; one outside the home is shown in full', async () => {
    const f = get()
    const gone = path.join(f.home, 'work', 'gone')
    const away = path.join(f.outside, 'away')
    await mkdir(away, { recursive: true })
    const a = await pluginDir(f, 'mk/a/1.0.0', { commands: { go: fm('Go') } })
    const b = await pluginDir(f, 'mk/b/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, {
      'a@mk': [{ scope: 'local', projectPath: gone, installPath: a }],
      'b@mk': [{ scope: 'project', projectPath: away, installPath: b }],
    })
    const r = await f.scan()
    expect(find(r, 'go', 'a')?.origins).toEqual([localO('~/work/gone', true)])
    expect(find(r, 'go', 'b')?.origins).toEqual([projectO(away)])
    expect(r.skipped).toEqual([])
  })

  it('a row with more than 20 origins keeps the first 20 in order and marks the scan truncated', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') } })
    const entries: Entry[] = [{ scope: 'user', installPath: dir }]
    for (let i = 0; i < LIBRARY_MAX_ORIGINS + 3; i++) {
      const d = path.join(f.home, `q${String(i).padStart(2, '0')}`)
      await mkdir(d, { recursive: true })
      entries.push({ scope: 'local', projectPath: d, installPath: dir })
    }
    await installed(f, { 'p@mk': entries })
    const r = await f.scan()
    const origins = r.items[0]?.origins ?? []
    expect(origins).toHaveLength(LIBRARY_MAX_ORIGINS)
    expect(origins[0]).toEqual(userO)
    expect(origins[1]).toEqual(localO('~/q00'))
    expect(r.truncated).toBe(true)
  })

  it('synced plugins and synced skills are not read; standalone skills have only a user origin', async () => {
    const f = get()
    await f.write(f.claude('plugins', 'synced', 'root', 'manifest.json'), { plugins: [{ name: 'syn', marketplaceName: 'm' }] })
    await f.write(f.claude('plugins', 'synced', 'root', 'syn', 'commands', 'nope.md'), fm('x'))
    await f.write(f.claude('skills', 'synced', 'acct', 'SKILL.md'), fm('synced skill', 'acct'))
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), fm('Read PDFs', 'pdf'))
    const r = await f.scan()
    expect(r.items).toEqual([
      { type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs', argument_hint: null, origins: [userO], disabled: false },
    ])
  })

  it('a plugin that is false in enabledPlugins is listed with disabled: true on every item; others stay false (AC17, E9)', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/off/1.0.0', { commands: { go: fm('Go') }, skills: { s: fm('S', 's') } })
    const on = await pluginDir(f, 'mk/on/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, {
      'off@mk': [{ scope: 'user', installPath: dir }],
      'on@mk': [{ scope: 'user', installPath: on }],
    })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'off@mk': false } })
    await f.write(f.claude('plugins', 'blocklist.json'), { plugins: [{ plugin: 'off@mk' }] })
    const r = await f.scan()
    expect(r.items.map((i) => `${i.plugin}:${i.name}:${i.disabled}`).sort()).toEqual(['off:go:true', 'off:s:true', 'on:go:false'])
  })

  it('an unreadable settings.json skips claude_settings and marks nothing; an absent one is not a skip', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    expect((await f.scan()).skipped).toEqual([])
    await f.write(f.claude('settings.json'), '{ nope')
    const r = await f.scan()
    expect(r.skipped).toEqual([{ source: 'claude_settings', reason: 'invalid' }])
    expect(r.items.map((i) => i.disabled)).toEqual([false])
  })

  it('a plugin installed at user and local scope is one set of rows: content from the newest entry, both origins', async () => {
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
    expect(ids(r)).toEqual(['command:two:b'])
    expect(r.items[0]?.origins).toEqual([userO, projectO('~/proj')])
  })

  it('a local-scope plugin entry without a usable projectPath is skipped as invalid; the others stay', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, {
      'p@mk': [
        { scope: 'user', installPath: dir },
        { scope: 'local', installPath: dir },
        { scope: 'local', projectPath: 'relative/dir', installPath: dir },
        { scope: 'project', projectPath: `${f.home}/\u202Eevil`, installPath: dir },
      ],
    })
    const r = await f.scan()
    expect(r.items.map((i) => i.origins)).toEqual([[userO]])
    expect(r.skipped).toEqual([
      { source: 'installed_plugins', reason: 'invalid' },
      { source: 'installed_plugins', reason: 'invalid' },
      { source: 'installed_plugins', reason: 'invalid' },
    ])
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

describe('standalone skills and installed_plugins.json', () => {
  it('reads skills/*/SKILL.md, not skills/synced; folder name when no frontmatter name', async () => {
    const f = get()
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('Alpha'))
    await f.write(f.claude('skills', 'synced', 's', 'SKILL.md'), fm('Hidden', 's'))
    const r = await f.scan()
    expect(r.items).toEqual([
      { type: 'skill', plugin: '', name: 'a', description: 'Alpha', argument_hint: null, origins: [userO], disabled: false },
    ])
  })

  it('an installed_plugins.json over the size limit is skipped as too_large', async () => {
    const f = get()
    await mkdir(f.claude('plugins'), { recursive: true })
    await writeFile(f.claude('plugins', 'installed_plugins.json'), 'x'.repeat(LIBRARY_MAX_CONFIG_BYTES + 1))
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ source: 'installed_plugins', reason: 'too_large' }])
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
    for (let i = 0; i < LIBRARY_MAX_ITEMS + 5; i++) await f.write(f.claude('skills', `s${i}`, 'SKILL.md'), fm('x'))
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
    const dir = await pluginDir(f, 'mk/p/1.0.0', { commands: { go: fm('Go') } })
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    await f.write(f.claude('skills', 'a', 'SKILL.md'), fm('A'))
    await mkdir(f.claude('empty'), { recursive: true })
    const before = await snapshot(f.home)
    await f.scan()
    expect(await snapshot(f.home)).toEqual(before)
  })
})

import { mkdir, readdir, stat, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  LIBRARY_MAX_CONFIG_BYTES,
  LIBRARY_MAX_FILE_BYTES,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_ORIGINS,
  LIBRARY_MAX_PROJECTS,
  type ScanOrigin,
  type ScanResponse,
} from '@shared/library'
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
const userO: ScanOrigin = { scope: 'user', path: null, missing: false }
const localO = (p: string, missing = false): ScanOrigin => ({ scope: 'local', path: p, missing })
const projectO = (p: string, missing = false): ScanOrigin => ({ scope: 'project', path: p, missing })
const aiO: ScanOrigin = { scope: 'claude.ai', path: null, missing: false }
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

describe('every scope the CLI shows (LCOL-AC11..AC17, AC20)', () => {
  it('lists user, local, project, plugin and claude.ai MCP servers once each with all origins', async () => {
    const f = get()
    const api = path.join(f.home, 'work', 'api')
    const web = path.join(f.home, 'work', 'web')
    await mkdir(api, { recursive: true })
    await mkdir(web, { recursive: true })
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { github: { command: 'npx', args: ['ARGSECRET'], env: { K: 'ENVSECRET' } } },
      projects: {
        [api]: { mcpServers: { github: { type: 'http', url: 'https://u.example/?k=URLSECRET' }, sentry: { type: 'http', url: 'https://s.example' } } },
        [web]: { allowedTools: [], disabledMcpServers: ['x'] },
      },
      claudeAiMcpEverConnected: ['claude.ai Linear', 'claude.ai Notion'],
    })
    await f.write(path.join(api, '.mcp.json'), { mcpServers: { db: { command: 'psql' }, github: { command: 'x' } } })
    await f.write(path.join(web, '.mcp.json'), { mcpServers: { github: { type: 'sse', url: 'https://w.example' } } })
    const acme = await pluginDir(f, 'market/acme/1.0.0', {
      commands: { ship: fm('Ship it') },
      mcp: { mcpServers: { 'acme-db': { command: 'node', env: { T: 'ENVSECRET2' } } } },
    })
    const docs = await pluginDir(f, 'market/docs-kit/1.0.0', { mcp: { mcpServers: { docs: { type: 'http', url: 'https://d.example' } } } })
    await f.write(path.join(docs, '.claude-plugin', 'plugin.json'), {
      name: 'docs-kit',
      mcpServers: { docs: { type: 'http', url: 'https://d.example' }, 'docs-2': { type: 'sse', url: 'https://d2.example' } },
    })
    await installed(f, {
      'acme@market': [{ scope: 'local', projectPath: api, installPath: acme }],
      'docs-kit@market': [{ scope: 'user', installPath: docs }],
    })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'docs-kit@market': false, 'acme@market': true } })

    const r = await f.scan()
    expect(ids(r)).toEqual([
      'command:acme:ship',
      'mcp::Linear',
      'mcp::Notion',
      'mcp::db',
      'mcp::github',
      'mcp::sentry',
      'mcp:acme:acme-db',
      'mcp:docs-kit:docs',
      'mcp:docs-kit:docs-2',
    ])
    expect(r.skipped).toEqual([])
    expect(r.truncated).toBe(false)
    const apiShown = '~/work/api'
    const webShown = '~/work/web'
    // One row for github; fields from the first origin (user), origins User -> Local -> Project.
    expect(find(r, 'github')).toEqual({
      type: 'mcp', plugin: '', name: 'github', description: null, transport: 'stdio',
      origins: [userO, localO(apiShown), projectO(apiShown), projectO(webShown)],
      disabled: false,
    })
    expect(find(r, 'sentry')?.origins).toEqual([localO(apiShown)])
    expect(find(r, 'sentry')?.transport).toBe('http')
    expect(find(r, 'db')?.origins).toEqual([projectO(apiShown)])
    expect(find(r, 'db')?.transport).toBe('stdio')
    // claude.ai: name only (AC14).
    expect(find(r, 'Linear')).toEqual({
      type: 'mcp', plugin: '', name: 'Linear', description: null, transport: null, origins: [aiO], disabled: false,
    })
    // A local-scope plugin: group origin Local, not User (AC15); both its items.
    expect(find(r, 'ship', 'acme')?.origins).toEqual([localO(apiShown)])
    expect(find(r, 'acme-db', 'acme')?.origins).toEqual([localO(apiShown)])
    expect(find(r, 'acme-db', 'acme')?.disabled).toBe(false)
    // plugin.json servers (AC16), the shared name once, plugin disabled (AC17).
    expect(find(r, 'docs', 'docs-kit')).toMatchObject({ transport: 'http', origins: [userO], disabled: true })
    expect(find(r, 'docs-2', 'docs-kit')).toMatchObject({ transport: 'sse', origins: [userO], disabled: true })
    // AC20: no value of any config reaches the response.
    const text = JSON.stringify(r)
    for (const secret of ['SECRET', 'example.com', '.example', 'psql', 'npx', 'node', 'Bearer', 'allowedTools', 'disabledMcpServers']) {
      expect(text, secret).not.toContain(secret)
    }
    for (const i of r.items) expect(Object.keys(i).filter((k) => k !== 'argument_hint').sort()).toEqual(['description', 'disabled', 'name', 'origins', 'plugin', 'transport', 'type'])
  })

  it('does not read disabledMcpServers, enabledMcpjsonServers or other project keys to hide or mark servers', async () => {
    const f = get()
    const p = path.join(f.home, 'p')
    await mkdir(p, { recursive: true })
    await f.write(path.join(f.home, '.claude.json'), {
      projects: { [p]: { mcpServers: { a: { command: 'x' } }, disabledMcpServers: ['a'], enabledMcpjsonServers: [], hasTrustDialogAccepted: true } },
    })
    const r = await f.scan()
    expect(r.items).toEqual([
      { type: 'mcp', plugin: '', name: 'a', description: null, transport: 'stdio', origins: [localO('~/p')], disabled: false },
    ])
  })

  it('synced plugins and synced skills are not read; standalone skills have only a user origin', async () => {
    const f = get()
    await f.write(f.claude('plugins', 'synced', 'root', 'manifest.json'), { plugins: [{ name: 'syn', marketplaceName: 'm' }] })
    await f.write(f.claude('plugins', 'synced', 'root', 'syn', 'commands', 'nope.md'), fm('x'))
    await f.write(f.claude('skills', 'synced', 'acct', 'SKILL.md'), fm('synced skill', 'acct'))
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), fm('Read PDFs', 'pdf'))
    const r = await f.scan()
    expect(r.items).toEqual([
      { type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs', argument_hint: null, transport: null, origins: [userO], disabled: false },
    ])
  })

  it('a user server keeps only name and transport: remote and local config values never appear', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: {
        remote: { type: 'http', url: 'https://mcp.example.com/p?key=URLSECRET', headers: { Authorization: 'Bearer HDRSECRET' } },
        local: { command: 'npx', args: ['ARGSECRET2'], env: { TOKEN: 'ENVSECRET2' } },
      },
    })
    const r = await f.scan()
    expect(find(r, 'remote')).toMatchObject({ transport: 'http', origins: [userO] })
    const text = JSON.stringify(r)
    for (const secret of ['SECRET', 'mcp.example.com', 'Bearer', 'npx', 'Authorization', 'TOKEN']) expect(text).not.toContain(secret)
  })

  it('a plugin that is false in enabledPlugins is listed with disabled: true on every item; others stay false (AC17, E9)', async () => {
    const f = get()
    const dir = await pluginDir(f, 'mk/off/1.0.0', { commands: { go: fm('Go') }, mcp: { mcpServers: { s: { command: 'x' } } } })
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
      ],
    })
    const r = await f.scan()
    expect(r.items.map((i) => i.origins)).toEqual([[userO]])
    expect(r.skipped).toEqual([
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
    expect(r.items).toEqual([
      { type: 'skill', plugin: '', name: 'a', description: 'Alpha', argument_hint: null, transport: null, origins: [userO], disabled: false },
    ])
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

describe('plugin.json mcpServers (LCOL-AC16)', () => {
  async function withPluginJson(f: Fixture, plugin: unknown, files: Record<string, unknown> = {}) {
    const dir = await pluginDir(f, 'mk/p/1.0.0', {})
    await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), plugin as object)
    for (const [rel, body] of Object.entries(files)) await f.write(path.join(dir, rel), body as object)
    await installed(f, { 'p@mk': [{ scope: 'user', installPath: dir }] })
    return dir
  }
  const servers = (r: ScanResponse) => Object.fromEntries(r.items.map((i) => [i.name, i.transport]))

  it('an inline object, a relative path string and an array of paths are all read', async () => {
    const f = get()
    await withPluginJson(f, { name: 'p', mcpServers: { inline: { type: 'http', url: 'https://x' } } })
    expect(servers(await f.scan())).toEqual({ inline: 'http' })
    await withPluginJson(f, { name: 'p', mcpServers: './servers.json' }, { 'servers.json': { mcpServers: { byfile: { command: 'x' } } } })
    expect(servers(await f.scan())).toEqual({ byfile: 'stdio' })
    await withPluginJson(
      f,
      { name: 'p', mcpServers: ['./a.json', 'conf/b.json'] },
      { 'a.json': { mcpServers: { one: { command: 'x' } } }, 'conf/b.json': { two: { type: 'sse', url: 'https://y' } } },
    )
    expect(servers(await f.scan())).toEqual({ one: 'stdio', two: 'sse' })
  })

  it('the same server in plugin.json and .mcp.json shows once', async () => {
    const f = get()
    await withPluginJson(
      f,
      { name: 'p', mcpServers: { docs: { type: 'http', url: 'https://x' } } },
      { '.mcp.json': { mcpServers: { docs: { type: 'http', url: 'https://x' }, extra: { command: 'x' } } } },
    )
    const r = await f.scan()
    expect(ids(r)).toEqual(['mcp:p:docs', 'mcp:p:extra'])
  })

  it('a bad plugin.json, a missing, linked, outside or oversized mcpServers file is a plugin_json skip; the rest stays', async () => {
    const f = get()
    const dir = await withPluginJson(f, { name: 'p', mcpServers: ['./ok.json', './gone.json', './link.json', '../escape.json', '/abs.json', './big.json', 7] }, {
      'ok.json': { mcpServers: { fine: { command: 'x' } } },
    })
    await f.write(path.join(f.outside, 'target.json'), { mcpServers: { leaked: { command: 'x' } } })
    await symlink(path.join(f.outside, 'target.json'), path.join(dir, 'link.json'))
    await f.write(path.join(dir, 'escape.json'), '{}')
    await writeFile(path.join(dir, 'big.json'), 'x'.repeat(LIBRARY_MAX_FILE_BYTES + 1))
    const r = await f.scan()
    expect(ids(r)).toEqual(['mcp:p:fine'])
    expect(r.skipped.map((s) => s.source)).toEqual(Array(6).fill('plugin_json'))
    expect(r.skipped.map((s) => s.reason).sort()).toEqual(['invalid', 'invalid', 'invalid', 'not_found', 'symlink', 'too_large'])
    expect(JSON.stringify(r)).not.toContain('leaked')
  })

  it('an unparseable plugin.json is skipped; its commands and .mcp.json still come', async () => {
    const f = get()
    await withPluginJson(f, '{ nope', { '.mcp.json': { mcpServers: { s: { command: 'x' } } } })
    const r = await f.scan()
    expect(ids(r)).toEqual(['mcp:p:s'])
    expect(r.skipped).toEqual([{ source: 'plugin_json', reason: 'invalid' }])
  })
})

describe('claude.ai connectors (LCOL-AC14, E4)', () => {
  it('names come from claudeAiMcpEverConnected: prefix dropped, spaces to hyphens, no transport or description', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      claudeAiMcpEverConnected: ['claude.ai Mermaid Chart', 'Claude.AI Three.js 3D Viewer', 'claude.ai   Supabase', 'Plain'],
    })
    const r = await f.scan()
    expect(r.items.map((i) => i.name).sort()).toEqual(['Mermaid-Chart', 'Plain', 'Supabase', 'Three.js-3D-Viewer'])
    for (const i of r.items) expect(i).toMatchObject({ type: 'mcp', plugin: '', transport: null, description: null, origins: [aiO], disabled: false })
    expect(r.skipped).toEqual([])
  })

  it('an entry that is not a Library name or not a string is skipped as invalid; a non-array skips claude_json', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), { claudeAiMcpEverConnected: ['claude.ai Good', 'claude.ai ../bad', 'claude.ai ', 5] })
    let r = await f.scan()
    expect(ids(r)).toEqual(['mcp::Good'])
    expect(r.skipped).toEqual(Array(3).fill({ source: 'claude_json', reason: 'invalid' }))
    await f.write(path.join(f.home, '.claude.json'), { claudeAiMcpEverConnected: { a: 1 } })
    r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ source: 'claude_json', reason: 'invalid' }])
  })

  it('a connector with the name of a configured server joins that row; its fields stay the server\'s', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { Linear: { type: 'http', url: 'https://x' }, same: {} },
      claudeAiMcpEverConnected: ['claude.ai Linear', 'claude.ai same'],
    })
    const r = await f.scan()
    expect(r.skipped).toEqual([])
    // claude.ai rows have no transport (shared refine): a server with one keeps its own origins only.
    expect(find(r, 'Linear')).toMatchObject({ transport: 'http', origins: [userO] })
    expect(find(r, 'same')).toMatchObject({ transport: null, origins: [userO, aiO] })
  })
})

describe('project folders (LCOL-AC12, AC13, E3, E7, E8)', () => {
  it('a folder that is gone is listed as missing with its ~/.claude.json servers; its .mcp.json is not looked for', async () => {
    const f = get()
    const gone = path.join(f.home, 'work', 'gone')
    await f.write(path.join(f.home, '.claude.json'), { projects: { [gone]: { mcpServers: { s: { command: 'x' } } } } })
    const r = await f.scan()
    expect(r.items.map((i) => i.origins)).toEqual([[localO('~/work/gone', true)]])
    expect(r.skipped).toEqual([])
  })

  it('a project path outside the home is shown in full; a key that is not a path is skipped as invalid', async () => {
    const f = get()
    const away = path.join(f.outside, 'away')
    await mkdir(away, { recursive: true })
    await f.write(path.join(f.home, '.claude.json'), {
      projects: {
        [away]: { mcpServers: { s: { command: 'x' } } },
        'relative/dir': { mcpServers: { t: { command: 'x' } } },
        [`/bad\nname`]: { mcpServers: { u: { command: 'x' } } },
        [`/${'x'.repeat(2000)}`]: { mcpServers: { v: { command: 'x' } } },
      },
    })
    const r = await f.scan()
    expect(ids(r)).toEqual(['mcp::s'])
    expect(r.items[0]?.origins).toEqual([localO(away)])
    expect(r.skipped).toEqual(Array(3).fill({ source: 'projects', reason: 'invalid' }))
  })

  it('a project whose .mcp.json is invalid or too large is skipped with source projects; other projects and local servers stay', async () => {
    const f = get()
    const [bad, big, ok] = ['bad', 'big', 'ok'].map((n) => path.join(f.home, n))
    for (const d of [bad, big, ok]) await mkdir(d, { recursive: true })
    await writeFile(path.join(bad, '.mcp.json'), '{ nope')
    await writeFile(path.join(big, '.mcp.json'), 'x'.repeat(LIBRARY_MAX_FILE_BYTES + 1))
    await f.write(path.join(ok, '.mcp.json'), { mcpServers: { fine: { command: 'x' } } })
    await f.write(path.join(f.home, '.claude.json'), {
      projects: { [bad]: { mcpServers: { kept: { command: 'x' } } }, [big]: {}, [ok]: {} },
    })
    const r = await f.scan()
    expect(ids(r)).toEqual(['mcp::fine', 'mcp::kept'])
    expect(r.skipped).toEqual([
      { source: 'projects', reason: 'invalid' },
      { source: 'projects', reason: 'too_large' },
    ])
  })

  it('projects without servers and without .mcp.json yield nothing and no skip (E8)', async () => {
    const f = get()
    const projects: Record<string, object> = {}
    for (let i = 0; i < 40; i++) {
      const d = path.join(f.home, `p${i}`)
      await mkdir(d, { recursive: true })
      projects[d] = { allowedTools: [] }
    }
    await f.write(path.join(f.home, '.claude.json'), { projects })
    expect(await f.scan()).toEqual({ items: [], skipped: [], truncated: false })
  })

  it('a project folder that is a link is resolved once: its .mcp.json servers are listed; a linked .mcp.json is refused with one skip', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'real', '.mcp.json'), { mcpServers: { viaLink: { command: 'x' } } })
    const linked = path.join(f.home, 'linked')
    await f.junction(path.join(f.outside, 'real'), linked)
    const own = path.join(f.home, 'own')
    const own2 = path.join(f.home, 'own2')
    await mkdir(own, { recursive: true })
    await mkdir(own2, { recursive: true })
    await f.write(path.join(f.outside, 'target.json'), { mcpServers: { viaFile: { command: 'x' } } })
    await symlink(path.join(f.outside, 'target.json'), path.join(own, '.mcp.json'))
    await symlink(path.join(f.outside, 'target.json'), path.join(own2, '.mcp.json'))
    await f.write(path.join(f.home, '.claude.json'), {
      projects: { [linked]: { mcpServers: { here: { command: 'x' } } }, [own]: {}, [own2]: {} },
    })
    const r = await f.scan()
    expect(ids(r)).toEqual(['mcp::here', 'mcp::viaLink'])
    expect(find(r, 'viaLink')?.origins).toEqual([projectO('~/linked')])
    expect(r.skipped).toEqual([{ source: 'projects', reason: 'symlink' }])
    expect(JSON.stringify(r)).not.toContain('viaFile')
  })

  it('projects without servers do not use the 100-project cap: a server in the last of 101 keys is listed', async () => {
    const f = get()
    const projects: Record<string, object> = {}
    for (let i = 0; i < LIBRARY_MAX_PROJECTS; i++) projects[path.join(f.home, 'proj', `p${String(i).padStart(3, '0')}`)] = { allowedTools: [] }
    const last = path.join(f.home, 'proj', 'p999')
    await mkdir(last, { recursive: true })
    projects[last] = { mcpServers: { late: { command: 'x' } } }
    await f.write(path.join(f.home, '.claude.json'), { projects })
    const r = await f.scan()
    expect(ids(r)).toEqual(['mcp::late'])
    expect(r.truncated).toBe(false)
  })

  it('a project path with a bidi or zero-width format character is skipped as invalid', async () => {
    const f = get()
    const evil = `${f.home}/\u202Eevil`
    const zw = `${f.home}/a\u200Bb`
    await f.write(path.join(f.home, '.claude.json'), {
      projects: { [evil]: { mcpServers: { s: { command: 'x' } } }, [zw]: { mcpServers: { t: { command: 'x' } } } },
    })
    const r = await f.scan()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual(Array(2).fill({ source: 'projects', reason: 'invalid' }))
  })

  it('only the first 100 project folders (sorted) are used; the rest are ignored and the scan is truncated', async () => {
    const f = get()
    const projects: Record<string, object> = {}
    const n = LIBRARY_MAX_PROJECTS + 5
    for (let i = 0; i < n; i++) {
      const d = path.join(f.home, 'proj', `p${String(i).padStart(3, '0')}`)
      await mkdir(d, { recursive: true })
      projects[d] = { mcpServers: { [`s${String(i).padStart(3, '0')}`]: { command: 'x' } } }
    }
    await f.write(path.join(f.home, '.claude.json'), { projects })
    const r = await f.scan()
    expect(r.items).toHaveLength(LIBRARY_MAX_PROJECTS)
    expect(r.items.some((i) => i.name === 's100')).toBe(false)
    expect(r.truncated).toBe(true)
  })

  it('a row with more than 20 origins keeps the first 20 in order and marks the scan truncated', async () => {
    const f = get()
    const projects: Record<string, object> = {}
    for (let i = 0; i < LIBRARY_MAX_ORIGINS + 3; i++) {
      const d = path.join(f.home, `q${String(i).padStart(2, '0')}`)
      await mkdir(d, { recursive: true })
      projects[d] = { mcpServers: { shared: { command: 'x' } } }
    }
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { shared: { command: 'x' } }, projects })
    const r = await f.scan()
    const origins = r.items[0]?.origins ?? []
    expect(origins).toHaveLength(LIBRARY_MAX_ORIGINS)
    expect(origins[0]).toEqual(userO)
    expect(origins[1]).toEqual(localO('~/q00'))
    expect(r.truncated).toBe(true)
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

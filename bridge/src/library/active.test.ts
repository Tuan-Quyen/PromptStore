import { mkdir, symlink } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ScanResponse } from '@shared/library'
import { setupFixture, type Fixture } from './testFixture'

// Every test scans with `scanRaw`: exactly what is on disk, no auto-enabled plugins (LACT).
const get = setupFixture()

type Entry = { scope: 'user' | 'project' | 'local'; projectPath?: string }

/** Writes a plugin folder with one command, some skills and one MCP server, and returns its path. */
async function plugin(f: Fixture, name: string, skills: string[]): Promise<string> {
  const dir = f.claude('plugins', 'cache', name)
  await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), { name })
  await f.write(path.join(dir, 'commands', 'run.md'), '---\ndescription: run\n---\n')
  for (const s of skills) await f.write(path.join(dir, 'skills', s, 'SKILL.md'), `---\ndescription: ${s}\n---\n`)
  await f.write(path.join(dir, '.mcp.json'), { mcpServers: { srv: { command: 'x' } } })
  return dir
}

/** Installs `name@m` plugins (each with its entries) in installed_plugins.json. */
async function install(f: Fixture, specs: Record<string, Entry[]>, skills: string[] = ['review']): Promise<void> {
  const plugins: Record<string, unknown[]> = {}
  for (const [name, entries] of Object.entries(specs)) {
    const installPath = await plugin(f, name, skills)
    plugins[`${name}@m`] = entries.map((e) => ({ ...e, installPath }))
  }
  await f.write(f.claude('plugins', 'installed_plugins.json'), { version: 2, plugins })
}

const user = (f: Fixture, enabledPlugins: Record<string, boolean>, extra: object = {}) =>
  f.write(f.claude('settings.json'), { enabledPlugins, ...extra })

const projectFile = (f: Fixture, p: string, file: 'settings.json' | 'settings.local.json', body: object | string) =>
  f.write(path.join(p, '.claude', file), body)

const plugins = (r: ScanResponse) => r.items.filter((i) => i.type === 'plugin').map((i) => i.name).sort()
const names = (r: ScanResponse, type: string) =>
  r.items.filter((i) => i.type === type).map((i) => `${i.plugin}/${i.name}`).sort()

describe('enabled plugins (LACT-AC1)', () => {
  it('lists enabled plugins and their children; false and no key are excluded', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }], b: [{ scope: 'user' }], c: [{ scope: 'user' }] })
    await user(f, { 'a@m': true, 'b@m': false })
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['a'])
    expect(names(r, 'command')).toEqual(['a/run'])
    expect(names(r, 'skill')).toEqual(['a/review'])
    expect(names(r, 'mcp')).toEqual(['a/srv'])
    expect(r.skipped).toEqual([])
  })

  it('no settings.json at all means no plugin is enabled, and that is not a skip', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }] })
    expect(await f.scanRaw()).toEqual({ items: [], skipped: [], truncated: false })
  })

  it('settings.local.json overrides settings.json at user scope', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }], b: [{ scope: 'user' }] })
    await user(f, { 'a@m': true, 'b@m': false })
    await f.write(f.claude('settings.local.json'), { enabledPlugins: { 'a@m': false, 'b@m': true } })
    expect(plugins(await f.scanRaw())).toEqual(['b'])
  })

  it('project-scoped plugins follow their own projectPath settings; local overrides; missing or relative project is not enabled', async () => {
    const f = get()
    const P = path.join(f.outside, 'proj')
    await install(f, {
      a: [{ scope: 'user' }],
      d: [{ scope: 'project', projectPath: P }],
      e: [{ scope: 'project', projectPath: P }],
      g: [{ scope: 'local', projectPath: P }],
      h: [{ scope: 'project', projectPath: P }],
      i: [{ scope: 'project', projectPath: path.join(f.outside, 'gone') }],
      j: [{ scope: 'project', projectPath: 'relative/proj' }],
    })
    await user(f, { 'a@m': true })
    await projectFile(f, P, 'settings.json', { enabledPlugins: { 'd@m': true, 'g@m': false, 'h@m': true } })
    await projectFile(f, P, 'settings.local.json', { enabledPlugins: { 'g@m': true, 'h@m': false } })
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['a', 'd', 'g'])
    expect(names(r, 'command')).toEqual(['a/run', 'd/run', 'g/run'])
    expect(names(r, 'mcp')).toEqual(['a/srv', 'd/srv', 'g/srv'])
    expect(r.skipped).toEqual([])
  })

  it('a project folder without .claude, or without settings files, enables nothing', async () => {
    const f = get()
    const bare = path.join(f.outside, 'bare')
    const empty = path.join(f.outside, 'empty')
    await mkdir(bare, { recursive: true })
    await mkdir(path.join(empty, '.claude'), { recursive: true })
    await install(f, { d: [{ scope: 'project', projectPath: bare }], e: [{ scope: 'project', projectPath: empty }] })
    await user(f, {})
    const r = await f.scanRaw()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([])
  })

  it('a plugin enabled at user scope is listed even when its project entry is not enabled', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }, { scope: 'project', projectPath: path.join(f.outside, 'nowhere') }] })
    await user(f, { 'a@m': true })
    expect(plugins(await f.scanRaw())).toEqual(['a'])
  })

  it('user-scope true wins even when the plugin project settings say false (OR rule)', async () => {
    const f = get()
    const P = path.join(f.outside, 'proj')
    await install(f, { a: [{ scope: 'user' }, { scope: 'project', projectPath: P }] })
    await user(f, { 'a@m': true })
    await projectFile(f, P, 'settings.json', { enabledPlugins: { 'a@m': false } })
    expect(plugins(await f.scanRaw())).toEqual(['a'])
  })

  it('an extra-dir copy stays listed when its installed twin is disabled (Fact A)', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }] })
    await user(f, {})
    await f.write(path.join(f.outside, 'extras', 'a', '.claude-plugin', 'plugin.json'), { name: 'a' })
    expect(plugins(await f.scanRaw([path.join(f.outside, 'extras')]))).toEqual(['a'])
  })

  it('a blocked installed twin still excludes the merged plugin, extra-dir copy included', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }] })
    await user(f, { 'a@m': true })
    await f.write(f.claude('plugins', 'blocklist.json'), { plugins: [{ plugin: 'a@m' }] })
    await f.write(path.join(f.outside, 'extras', 'a', '.claude-plugin', 'plugin.json'), { name: 'a' })
    expect(plugins(await f.scanRaw([path.join(f.outside, 'extras')]))).toEqual([])
  })

  it('a project folder that is itself a junction is not followed: plugin kept, symlink skip', async () => {
    const f = get()
    const real = path.join(f.outside, 'real')
    const P = path.join(f.outside, 'proj')
    await projectFile(f, real, 'settings.json', { enabledPlugins: { 'd@m': false } })
    await f.junction(real, P)
    await install(f, { d: [{ scope: 'project', projectPath: P }] })
    await user(f, {})
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['d'])
    expect(r.skipped).toMatchObject([{ reason: 'symlink', scope: { kind: 'none' } }])
  })

  it('a project settings.json that is a symlink is not read: unknown, plugin kept, symlink skip', async (t) => {
    const f = get()
    const P = path.join(f.outside, 'proj')
    const target = await f.write(path.join(f.outside, 'target.json'), { enabledPlugins: { 'd@m': false } })
    await mkdir(path.join(P, '.claude'), { recursive: true })
    try {
      await symlink(target, path.join(P, '.claude', 'settings.json'), 'file')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EPERM') return t.skip() // no symlink right on this Windows box
      throw e
    }
    await install(f, { d: [{ scope: 'project', projectPath: P }] })
    await user(f, {})
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['d'])
    expect(r.skipped).toMatchObject([{ reason: 'symlink', scope: { kind: 'none' } }])
  })

  it('secrets in project-level settings never reach the response', async () => {
    const f = get()
    const P = path.join(f.outside, 'proj')
    await install(f, { d: [{ scope: 'project', projectPath: P }] })
    await user(f, {})
    await projectFile(f, P, 'settings.json', {
      enabledPlugins: { 'd@m': true },
      env: { TOKEN: 'sekret-1' },
      apiKeyHelper: 'sekret-2',
      hooks: { x: 'sekret-3' },
    })
    const text = JSON.stringify(await f.scanRaw())
    expect(text).toContain('"d"')
    for (const s of ['sekret', 'TOKEN', 'apiKeyHelper', 'hooks']) expect(text).not.toContain(s)
  })

  it('malformed project settings are unknown: the plugin is kept, one skip with scope none (E22)', async () => {
    const f = get()
    const P = path.join(f.outside, 'proj')
    await install(f, { d: [{ scope: 'project', projectPath: P }], e: [{ scope: 'project', projectPath: P }] })
    await user(f, {})
    await projectFile(f, P, 'settings.json', '{oops')
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['d', 'e'])
    expect(r.skipped).toHaveLength(1)
    expect(r.skipped[0]).toMatchObject({ reason: 'invalid', scope: { kind: 'none' } })
  })

  it('a known value in settings.local.json decides even when settings.json is malformed; a malformed local file is unknown', async () => {
    const f = get()
    const P = path.join(f.outside, 'proj')
    await install(f, { d: [{ scope: 'project', projectPath: P }] })
    await user(f, {})
    await projectFile(f, P, 'settings.json', '[]')
    await projectFile(f, P, 'settings.local.json', { enabledPlugins: { 'd@m': false } })
    expect(plugins(await f.scanRaw())).toEqual([])
    await projectFile(f, P, 'settings.local.json', 'nope')
    expect(plugins(await f.scanRaw())).toEqual(['d'])
  })

  it('a .claude folder that is a junction is not followed: plugin kept, symlink skip', async () => {
    const f = get()
    const real = path.join(f.outside, 'real')
    const P = path.join(f.outside, 'proj')
    await projectFile(f, real, 'settings.json', { enabledPlugins: { 'd@m': false } })
    await mkdir(P, { recursive: true })
    await f.junction(path.join(real, '.claude'), path.join(P, '.claude'))
    await install(f, { d: [{ scope: 'project', projectPath: P }] })
    await user(f, {})
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['d']) // the junction target says false, but it was never read
    expect(r.skipped).toMatchObject([{ reason: 'symlink', scope: { kind: 'none' } }])
  })

  it('settings secrets never reach the response', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }] })
    await user(f, { 'a@m': true }, { env: { TOKEN: 'sekret-1' }, apiKeyHelper: 'sekret-2', hooks: { x: 'sekret-3' } })
    const text = JSON.stringify(await f.scanRaw())
    for (const s of ['sekret', 'TOKEN', 'apiKeyHelper', 'hooks']) expect(text).not.toContain(s)
  })

  it('extra-dir plugins have no flag and stay listed', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'extras', 'xp', '.claude-plugin', 'plugin.json'), { name: 'xp' })
    await user(f, {})
    expect(plugins(await f.scanRaw([path.join(f.outside, 'extras')]))).toEqual(['xp'])
  })
})

describe('blocklist (LACT-AC2)', () => {
  it('a blocked plugin is excluded even when enabled; an unreadable blocklist excludes nothing', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }], b: [{ scope: 'user' }] })
    await user(f, { 'a@m': true, 'b@m': true })
    await f.write(f.claude('plugins', 'blocklist.json'), {
      fetchedAt: 'x',
      plugins: [{ plugin: 'a@m', reason: 'security', text: 'bad' }, 'zzz@m'],
    })
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['b'])
    expect(JSON.stringify(r)).not.toContain('security')
    await f.write(f.claude('plugins', 'blocklist.json'), '{oops')
    const bad = await f.scanRaw()
    expect(plugins(bad)).toEqual(['a', 'b'])
    expect(bad.skipped).toEqual([{ name: 'blocklist.json', reason: 'invalid', scope: { kind: 'none' } }])
  })
})

describe('skillOverrides (LACT-AC3)', () => {
  it('"off" hides standalone, synced, plugin and extra-dir skills; anything else stays', async () => {
    const f = get()
    await install(f, { tt: [{ scope: 'user' }] }, ['review', 'plan', 'idle'])
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), '---\ndescription: pdf\n---\n')
    await f.write(f.claude('skills', 'docx', 'SKILL.md'), '---\ndescription: docx\n---\n')
    await f.write(f.claude('skills', 'synced', 'a', 'b', 'SKILL.md'), '---\nname: syn\ndescription: s\n---\n')
    await f.write(path.join(f.outside, 'extras', 'xp', '.claude-plugin', 'plugin.json'), { name: 'xp' })
    await f.write(path.join(f.outside, 'extras', 'xp', 'skills', 'q', 'SKILL.md'), '---\ndescription: q\n---\n')
    await user(f, { 'tt@m': true }, {
      skillOverrides: { pdf: 'off', 'tt:review': 'off', 'tt:plan': 'on', 'tt:idle': 'name-only', syn: 'off', 'xp:q': 'off', docx: 7 },
    })
    const r = await f.scanRaw([path.join(f.outside, 'extras')])
    expect(names(r, 'skill')).toEqual(['/docx', 'tt/idle', 'tt/plan'])
    expect(plugins(r)).toEqual(['tt', 'xp'])
  })

  it('settings.local.json overrides settings.json; an unreadable override file never hides a skill (LACT-AC5)', async () => {
    const f = get()
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), '---\ndescription: pdf\n---\n')
    await user(f, {}, { skillOverrides: { pdf: 'off' } })
    expect(names(await f.scanRaw(), 'skill')).toEqual([])
    await f.write(f.claude('settings.local.json'), { skillOverrides: { pdf: 'on' } })
    expect(names(await f.scanRaw(), 'skill')).toEqual(['/pdf'])
    await f.write(f.claude('settings.local.json'), '{oops')
    expect(names(await f.scanRaw(), 'skill')).toEqual(['/pdf'])
  })
})

describe('disabledMcpServers (LACT-AC4)', () => {
  it('x disabled in P1 only is listed, y disabled in both scanned projects is excluded', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { x: { command: 'a' }, y: { command: 'b' } },
      projects: { 'D:/p1': { disabledMcpServers: ['x', 'y'] }, 'D:/p2': { disabledMcpServers: ['y'] } },
    })
    expect(names(await f.scanRaw(), 'mcp')).toEqual(['/x'])
  })

  it('case and slash variants of a project path are one project; non-string entries are ignored', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { y: { command: 'b' } },
      projects: { 'D:/p1': { disabledMcpServers: ['y'] }, 'd:\\P1': { disabledMcpServers: [7, null] } },
    })
    expect(names(await f.scanRaw(), 'mcp')).toEqual([])
  })

  it('a project-level server disabled in its own project is excluded; a top-level disabled list is not a project', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { u: { command: 'u' } },
      disabledMcpServers: ['u'],
      projects: { 'D:/p1': { mcpServers: { only: { command: 'o' } }, disabledMcpServers: ['only'] } },
    })
    // u is user-level and P1 does not disable it.
    expect(names(await f.scanRaw(), 'mcp')).toEqual(['/u'])
  })

  it('a plugin server follows its plugin', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }], b: [{ scope: 'user' }] })
    await user(f, { 'a@m': true })
    expect(names(await f.scanRaw(), 'mcp')).toEqual(['a/srv'])
  })
})

describe('unreadable settings (LACT-AC5, LIB-E22)', () => {
  it('malformed settings.json excludes nothing and is reported with scope none', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }], b: [{ scope: 'user' }] })
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), '---\ndescription: pdf\n---\n')
    await f.write(f.claude('settings.json'), '{oops')
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['a', 'b'])
    expect(names(r, 'skill')).toContain('/pdf')
    expect(r.skipped).toEqual([{ name: 'settings.json', reason: 'invalid', scope: { kind: 'none' } }])
  })

  it('a wrong-shaped enabledPlugins is malformed; an oversized file is too_large', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }] })
    await f.write(f.claude('settings.json'), { enabledPlugins: ['a@m'] })
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['a'])
    expect(r.skipped).toMatchObject([{ reason: 'invalid' }])
    await f.write(f.claude('settings.json'), ' '.repeat(5 * 1024 * 1024 + 1))
    const big = await f.scanRaw()
    expect(plugins(big)).toEqual(['a'])
    expect(big.skipped).toMatchObject([{ reason: 'too_large', scope: { kind: 'none' } }])
  })

  it('a settings.json that is a directory is unreadable, not a crash', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }] })
    await mkdir(f.claude('settings.json'), { recursive: true })
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['a'])
    expect(r.skipped).toMatchObject([{ reason: 'unreadable' }])
  })
})

describe('re-enable (LACT-E1)', () => {
  it('a plugin disabled and enabled again returns once, with its children', async () => {
    const f = get()
    await install(f, { a: [{ scope: 'user' }] })
    await user(f, { 'a@m': false })
    expect((await f.scanRaw()).items).toEqual([])
    await user(f, { 'a@m': true })
    const r = await f.scanRaw()
    expect(plugins(r)).toEqual(['a'])
    expect(r.items.filter((i) => i.type === 'command')).toHaveLength(1)
    expect(new Set(r.items.map((i) => `${i.type}|${i.plugin}|${i.name}`)).size).toBe(r.items.length)
  })
})

import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { ScanResponse } from '@shared/library'
import { createApp } from '../app'
import { scanLibrary } from './scan'
import { setupFixture, type Fixture } from './testFixture'

// QA of library-active-only (LACT) at route level: GET /api/library/scan through createApp on a temp home that
// mirrors the shape of the admin's machine (13 installed plugins, 1 enabled at user scope, 1 enabled only in its
// project, 11 project-scoped with no key, some skills off, MCP servers disabled per project).
const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const headers = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}` }
const get = setupFixture()

type Entry = { scope: 'user' | 'project' | 'local'; projectPath?: string }

async function install(f: Fixture, specs: Record<string, Entry[]>, skills: string[] = ['review']) {
  const plugins: Record<string, unknown[]> = {}
  for (const [name, entries] of Object.entries(specs)) {
    const dir = f.claude('plugins', 'cache', 'mk', name, '1.0.0')
    await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), { name, version: '1.0.0' })
    await f.write(path.join(dir, 'commands', 'run.md'), '---\ndescription: run\n---\n')
    for (const s of skills) await f.write(path.join(dir, 'skills', s, 'SKILL.md'), `---\ndescription: ${s}\n---\n`)
    await f.write(path.join(dir, '.mcp.json'), { mcpServers: { [`${name}-srv`]: { command: 'x' } } })
    plugins[`${name}@mk`] = entries.map((e) => ({ ...e, installPath: dir }))
  }
  await f.write(f.claude('plugins', 'installed_plugins.json'), { version: 2, plugins })
}

async function viaRoute(f: Fixture, extra: readonly string[] = []) {
  const app = createApp({
    token: TOKEN,
    allowed,
    port: BRIDGE_PORT,
    libraryScan: () => scanLibrary({ claudeHome: f.home, extraPluginDirs: extra }),
  })
  const res = await app.request('/api/library/scan', { headers })
  expect(res.status).toBe(200)
  return ScanResponse.parse(await res.json())
}

const of = (r: ScanResponse, type: string) => r.items.filter((i) => i.type === type)
const pluginNames = (r: ScanResponse) => of(r, 'plugin').map((i) => i.name).sort()

describe('LACT route level: this machine shape', () => {
  async function machine(f: Fixture) {
    const P = path.join(f.outside, 'proj-fd')
    const Q = path.join(f.outside, 'proj-other')
    const specs: Record<string, Entry[]> = {
      context7: [{ scope: 'user' }],
      'frontend-design': [{ scope: 'project', projectPath: P }],
    }
    for (let i = 1; i <= 11; i++) specs[`ps${i}`] = [{ scope: 'project', projectPath: i % 2 ? P : Q }]
    await install(f, specs, ['review', 'plan'])
    await f.write(f.claude('settings.json'), {
      enabledPlugins: { 'context7@mk': true },
      skillOverrides: { pdf: 'off', 'context7:review': 'off' },
      env: { SECRET: 'sekret-env' },
    })
    await f.write(path.join(P, '.claude', 'settings.json'), { enabledPlugins: { 'frontend-design@mk': true }, apiKeyHelper: 'sekret-key' })
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), '---\ndescription: pdf\n---\n')
    await f.write(f.claude('skills', 'docx', 'SKILL.md'), '---\ndescription: docx\n---\n')
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: { x: { command: 'a' }, y: { command: 'b' } },
      projects: {
        [P.replace(/\\/g, '/')]: { disabledMcpServers: ['x', 'y'] },
        [Q.replace(/\\/g, '/')]: { disabledMcpServers: ['y'] },
      },
    })
  }

  it('lists only context7 and frontend-design, with their children; no project plugin, no off skill, no all-project-disabled MCP', async () => {
    const f = get()
    await machine(f)
    const r = await viaRoute(f)
    expect(pluginNames(r)).toEqual(['context7', 'frontend-design'])
    expect(of(r, 'command').map((i) => i.plugin).sort()).toEqual(['context7', 'frontend-design'])
    expect(of(r, 'skill').map((i) => `${i.plugin}/${i.name}`).sort()).toEqual(['/docx', 'context7/plan', 'frontend-design/plan', 'frontend-design/review'])
    expect(of(r, 'mcp').map((i) => `${i.plugin}/${i.name}`).sort()).toEqual(['/x', 'context7/context7-srv', 'frontend-design/frontend-design-srv'])
    expect(r.skipped).toEqual([])
    expect(r.truncated).toBe(false)
    const text = JSON.stringify(r)
    for (const s of ['sekret', 'SECRET', 'apiKeyHelper']) expect(text).not.toContain(s)
  })

  it('re-enabling a project plugin and scanning again returns it once (LACT-E1) and a rescan is stable', async () => {
    const f = get()
    await machine(f)
    expect(pluginNames(await viaRoute(f))).not.toContain('ps1')
    await f.write(path.join(f.outside, 'proj-fd', '.claude', 'settings.local.json'), { enabledPlugins: { 'ps1@mk': true } })
    const r = await viaRoute(f)
    expect(pluginNames(r)).toEqual(['context7', 'frontend-design', 'ps1'])
    expect(of(r, 'command').filter((i) => i.plugin === 'ps1')).toHaveLength(1)
    expect(await viaRoute(f)).toEqual(r)
  })

  it('a broken project settings keeps only that project plugins (unknown), the others stay excluded (LACT-AC1/AC5)', async () => {
    const f = get()
    await machine(f)
    await f.write(path.join(f.outside, 'proj-other', '.claude', 'settings.json'), '{oops')
    const r = await viaRoute(f)
    // even-numbered ps* live in proj-other: kept because unknown; odd ones live in proj-fd (readable, no key): excluded
    expect(pluginNames(r)).toEqual(['context7', 'frontend-design', 'ps10', 'ps2', 'ps4', 'ps6', 'ps8'])
    expect(r.skipped).toHaveLength(1)
    expect(r.skipped[0]).toMatchObject({ reason: 'invalid', scope: { kind: 'none' } })
  })

  it('a blocked enabled plugin is gone from the route response (LACT-AC2)', async () => {
    const f = get()
    await machine(f)
    await f.write(f.claude('plugins', 'blocklist.json'), { plugins: [{ plugin: 'context7@mk' }] })
    const r = await viaRoute(f)
    expect(pluginNames(r)).toEqual(['frontend-design'])
    expect(of(r, 'skill').some((i) => i.plugin === 'context7')).toBe(false)
  })

  it('an extra-dir plugin with no flag is kept next to the active ones', async () => {
    const f = get()
    await machine(f)
    await f.write(path.join(f.outside, 'extras', 'desk', '.claude-plugin', 'plugin.json'), { name: 'desk' })
    expect(pluginNames(await viaRoute(f, [path.join(f.outside, 'extras')]))).toEqual(['context7', 'desk', 'frontend-design'])
  })
})

import { rm } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { ScanResponse } from '@shared/library'
import { createApp } from '../app'
import { scanLibrary } from './scan'
import { setupFixture, type Fixture } from './testFixture'

// QA of library-synced-plugins (LSYN) at route level: GET /api/library/scan through createApp on a temp home shaped
// like the admin's machine (installed context7 + frontend-design, a synced root with capcut-editor and technical-team).
const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const headers = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}` }
const get = setupFixture()

const ROOT = 'acct1_org1'
const synced = (f: Fixture, ...parts: string[]) => f.claude('plugins', 'synced', ROOT, ...parts)

async function pluginDir(f: Fixture, dir: string, name: string, version: string, cmd: string) {
  await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), { name, version })
  await f.write(path.join(dir, 'commands', `${cmd}.md`), `---\ndescription: ${cmd}\n---\n`)
  await f.write(path.join(dir, 'skills', 'review', 'SKILL.md'), '---\ndescription: review\n---\n')
}

async function machine(f: Fixture) {
  // installed plugins (LACT shape): context7 at user scope enabled, frontend-design enabled in its project
  const proj = path.join(f.outside, 'proj')
  const inst: Record<string, unknown[]> = {}
  for (const [name, scope] of [['context7', 'user'], ['frontend-design', 'project']] as const) {
    const dir = f.claude('plugins', 'cache', 'official', name, '1.0.0')
    await pluginDir(f, dir, name, '1.0.0', 'run')
    inst[`${name}@official`] = [{ scope, installPath: dir, ...(scope === 'project' ? { projectPath: proj } : {}) }]
  }
  await f.write(f.claude('plugins', 'installed_plugins.json'), { version: 2, plugins: inst })
  await f.write(f.claude('settings.json'), { enabledPlugins: { 'context7@official': true } })
  await f.write(path.join(proj, '.claude', 'settings.json'), { enabledPlugins: { 'frontend-design@official': true } })
  // synced root
  await pluginDir(f, synced(f, 'capcut-editor'), 'capcut-editor', '0001', 'cut')
  await pluginDir(f, synced(f, 'technical-team'), 'technical-team', '0.36.0', 'old-cmd')
  await pluginDir(f, synced(f, 'technical-team~g2'), 'technical-team', '0.41.0', 'feature')
  await pluginDir(f, synced(f, 'technical-team~g3'), 'technical-team', '0.99.0', 'stale-cmd')
  await pluginDir(f, synced(f, '.bucket-abc', 'inner'), 'inner', '1.0.0', 'bucket-cmd')
  await f.write(synced(f, 'manifest.json'), {
    lastUpdated: 1,
    staleDirs: [],
    plugins: [
      { name: 'capcut-editor', marketplaceName: 'My Uploads', version: '0001', updatedAt: '2026-12-02T03:23:01.927774Z' },
      { name: 'technical-team', marketplaceName: 'technical-teams', generation: 2, updatedAt: '2026-12-01T10:17:18.725269Z' },
    ],
  })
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
const pluginKeys = (r: ScanResponse) => of(r, 'plugin').map((i) => `${i.name}@${i.marketplace}`).sort()

describe('LSYN route level: this machine shape', () => {
  it('AC1: lists technical-team 0.41.0 and capcut-editor beside the installed ones; stale copies and .bucket-* ignored', async () => {
    const f = get()
    await machine(f)
    const r = await viaRoute(f)
    expect(pluginKeys(r)).toEqual([
      'capcut-editor@My-Uploads',
      'context7@official',
      'frontend-design@official',
      'technical-team@technical-teams',
    ])
    const tt = of(r, 'plugin').find((i) => i.name === 'technical-team')
    expect(tt?.marketplace).toBe('technical-teams')
    expect(tt?.details).toMatchObject({ source: 'synced', version: '0.41.0', origin: '~/.claude/plugins/synced' })
    const cc = of(r, 'plugin').find((i) => i.name === 'capcut-editor')
    expect(cc?.details).toMatchObject({ source: 'synced', version: '0001' })
    expect(of(r, 'command').filter((i) => i.plugin === 'technical-team').map((i) => i.name)).toEqual(['feature'])
    expect(of(r, 'command').filter((i) => i.plugin === 'capcut-editor').map((i) => i.name)).toEqual(['cut'])
    expect(of(r, 'skill').filter((i) => i.plugin === 'technical-team' || i.plugin === 'capcut-editor')).toHaveLength(2)
    const text = JSON.stringify(r)
    for (const gone of ['old-cmd', 'stale-cmd', 'bucket-cmd', '0.36.0', '0.99.0', ROOT]) expect(text).not.toContain(gone)
    expect(r.skipped).toEqual([])
    expect(r.truncated).toBe(false)
  })

  it('AC3: explicit enabledPlugins false hides technical-team and its children, others stay; no key keeps it', async () => {
    const f = get()
    await machine(f)
    await f.write(f.claude('settings.json'), {
      enabledPlugins: { 'context7@official': true, 'technical-team@technical-teams': false },
    })
    const r = await viaRoute(f)
    expect(pluginKeys(r)).toEqual(['capcut-editor@My-Uploads', 'context7@official', 'frontend-design@official'])
    expect(r.items.some((i) => i.plugin === 'technical-team')).toBe(false)
    // settings.local.json overrides settings.json
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'context7@official': true, 'technical-team@technical-teams': true } })
    await f.write(f.claude('settings.local.json'), { enabledPlugins: { 'technical-team@technical-teams': false } })
    expect(pluginKeys(await viaRoute(f))).not.toContain('technical-team@technical-teams')
  })

  it('AC3: blocklisted synced plugin and an off synced skill are excluded', async () => {
    const f = get()
    await machine(f)
    await f.write(f.claude('plugins', 'blocklist.json'), { plugins: [{ plugin: 'capcut-editor@My Uploads' }] })
    await f.write(f.claude('settings.json'), {
      enabledPlugins: { 'context7@official': true },
      skillOverrides: { 'technical-team:review': 'off' },
    })
    const r = await viaRoute(f)
    expect(pluginKeys(r)).not.toContain('capcut-editor@My-Uploads')
    expect(of(r, 'skill').some((i) => i.plugin === 'technical-team')).toBe(false)
    expect(pluginKeys(r)).toContain('technical-team@technical-teams')
  })

  it('E1/AC2: an extra-dir copy of technical-team collapses with the synced one', async () => {
    const f = get()
    await machine(f)
    const extra = path.join(f.outside, 'extras')
    await pluginDir(f, path.join(extra, 'technical-team'), 'technical-team', '0.50.0', 'from-extra')
    const r = await viaRoute(f, [extra])
    expect(pluginKeys(r).filter((k) => k.startsWith('technical-team'))).toEqual(['technical-team@technical-teams'])
    expect(of(r, 'plugin').find((i) => i.name === 'technical-team')?.details).toMatchObject({ source: 'extra_dir', version: '0.50.0' })
  })

  it('AC4: no synced dir lists only the installed plugins, no skip; a broken manifest is skipped, installed stay', async () => {
    const f = get()
    await machine(f)
    await f.write(synced(f, 'manifest.json'), '{broken')
    const r = await viaRoute(f)
    expect(pluginKeys(r)).toEqual(['context7@official', 'frontend-design@official'])
    expect(r.skipped).toEqual([{ name: 'synced/manifest.json', reason: 'invalid', scope: { kind: 'synced_plugins' } }])
    await rm(f.claude('plugins', 'synced'), { recursive: true, force: true })
    const absent = await viaRoute(f)
    expect(pluginKeys(absent)).toEqual(['context7@official', 'frontend-design@official'])
    expect(absent.skipped).toEqual([])
  })

  it('AC5: a traversal entry is skipped invalid and a rescan is stable and read-only', async () => {
    const f = get()
    await machine(f)
    await pluginDir(f, f.claude('plugins', 'victim'), 'victim', '1.0.0', 'stolen')
    await f.write(synced(f, 'manifest.json'), {
      plugins: [
        { name: '../../victim', marketplaceName: 'm' },
        { name: 'technical-team', marketplaceName: 'technical-teams', generation: 2 },
      ],
    })
    const r = await viaRoute(f)
    expect(JSON.stringify(r)).not.toContain('stolen')
    expect(r.skipped).toEqual([{ name: 'synced/../../victim', reason: 'invalid', scope: { kind: 'synced_plugins' } }])
    expect(await viaRoute(f)).toEqual(r)
  })
})

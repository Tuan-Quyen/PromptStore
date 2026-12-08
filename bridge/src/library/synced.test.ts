import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LIBRARY_MAX_CONFIG_BYTES, LIBRARY_MAX_ITEMS, type ScanResponse } from '@shared/library'
import { setupFixture, type Fixture } from './testFixture'

// LSYN: plugins synced from the claude.ai account. Every test runs on a temp home (never the real ~/.claude)
// and scans with `scanRaw`: exactly what is on disk, no auto-enabled installed plugins.
const get = setupFixture()

const ORIGIN = '~/.claude/plugins/synced'
const synced = (f: Fixture, ...parts: string[]) => f.claude('plugins', 'synced', ...parts)

type Spec = { version?: string; commands?: string[]; skills?: Record<string, string>; mcp?: unknown }

/** Writes one plugin folder (plugin.json, commands, skills, .mcp.json). */
async function folder(f: Fixture, dir: string, name: string, spec: Spec = {}): Promise<string> {
  await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), {
    name,
    ...(spec.version ? { version: spec.version } : {}),
    description: `${name} ${spec.version ?? ''}`.trim(),
  })
  for (const c of spec.commands ?? []) await f.write(path.join(dir, 'commands', `${c}.md`), `---\ndescription: ${c}\n---\n`)
  for (const [s, body] of Object.entries(spec.skills ?? {})) await f.write(path.join(dir, 'skills', s, 'SKILL.md'), body)
  if (spec.mcp !== undefined) await f.write(path.join(dir, '.mcp.json'), spec.mcp as object)
  return dir
}

type MEntry = { name: unknown; marketplaceName?: unknown; generation?: unknown; updatedAt?: unknown }
const manifest = (f: Fixture, root: string, plugins: unknown[]) =>
  f.write(synced(f, root, 'manifest.json'), { lastUpdated: 1, plugins, staleDirs: [] })

const plugins = (r: ScanResponse) => r.items.filter((i) => i.type === 'plugin')
const find = (r: ScanResponse, type: string, name: string, plugin = '') =>
  r.items.find((i) => i.type === type && i.name === name && i.plugin === plugin)

describe('synced plugins (LSYN-AC1)', () => {
  it('lists each manifest plugin from its active folder; stale copies, .bucket-* and unlisted folders are ignored', async () => {
    const f = get()
    const root = 'acct_org'
    await folder(f, synced(f, root, 'capcut-editor'), 'capcut-editor', { version: '0001', commands: ['cut'] })
    await folder(f, synced(f, root, 'technical-team'), 'technical-team', { version: '0.36.0', commands: ['old-cmd'] })
    await folder(f, synced(f, root, 'technical-team~g2'), 'technical-team', {
      version: '0.41.0',
      commands: ['feature'],
      skills: { review: '---\ndescription: Review it\n---\n' },
      mcp: { mcpServers: { srv: { command: 'node', args: ['x'], env: { TOKEN: 'secret-token' } } } },
    })
    await folder(f, synced(f, root, 'technical-team~g3'), 'technical-team', { version: '0.99.0', commands: ['stale-cmd'] })
    await folder(f, synced(f, root, '.bucket-x', 'inner'), 'inner', { commands: ['bucket-cmd'] })
    await folder(f, synced(f, root, 'unlisted'), 'unlisted', { commands: ['unlisted-cmd'] })
    await manifest(f, root, [
      { name: 'capcut-editor', marketplaceName: 'My Uploads', version: '0001', updatedAt: '2026-12-02T03:23:01.927774Z' },
      { name: 'technical-team', marketplaceName: 'technical-teams', generation: 2, updatedAt: '2026-12-01T10:17:18.725269Z' },
    ])

    const r = await f.scanRaw()
    expect(r.skipped).toEqual([])
    expect(plugins(r).map((p) => `${p.name}@${p.marketplace}`)).toEqual(['capcut-editor@My-Uploads', 'technical-team@technical-teams'])
    expect(find(r, 'plugin', 'technical-team', 'technical-team')).toMatchObject({
      marketplace: 'technical-teams',
      details: { source: 'synced', origin: ORIGIN, version: '0.41.0', lastUpdated: '2026-12-01T10:17:18.725269Z', scopes: [] },
    })
    expect(find(r, 'plugin', 'capcut-editor', 'capcut-editor')?.details).toMatchObject({ origin: ORIGIN, version: '0001' })
    const names = r.items.map((i) => `${i.type}:${i.plugin}/${i.name}`)
    expect(names).toContain('command:technical-team/feature')
    expect(names).toContain('skill:technical-team/review')
    expect(names).toContain('mcp:technical-team/srv')
    expect(names).toContain('command:capcut-editor/cut')
    for (const gone of ['old-cmd', 'stale-cmd', 'bucket-cmd', 'unlisted-cmd']) expect(JSON.stringify(r)).not.toContain(gone)
    expect(find(r, 'command', 'feature', 'technical-team')?.details).toEqual({ origin: ORIGIN })
    expect(JSON.stringify(r)).not.toMatch(/secret-token|acct_org/)
  })

  it('needs no enabledPlugins key and no installed_plugins.json', async () => {
    const f = get()
    await folder(f, synced(f, 'r', 'p'), 'p')
    await manifest(f, 'r', [{ name: 'p', marketplaceName: 'm' }])
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['p'])
  })

  it('a plugin folder without plugin.json is still listed from the manifest entry', async () => {
    const f = get()
    await mkdir(synced(f, 'r', 'p'), { recursive: true })
    await manifest(f, 'r', [{ name: 'p', marketplaceName: 'm', version: '3', description: 'from manifest' }])
    expect(find(await f.scanRaw(), 'plugin', 'p', 'p')).toMatchObject({ description: 'from manifest', details: { version: '3' } })
  })
})

describe('synced plugins and other sources (LSYN-AC2, LSYN-E1)', () => {
  const installedTt = async (f: Fixture, version: string) => {
    const dir = await folder(f, f.claude('plugins', 'cache', 'tt'), 'tt', { version, commands: ['inst'] })
    await f.write(f.claude('plugins', 'installed_plugins.json'), {
      version: 2,
      plugins: { 'tt@mk': [{ scope: 'user', installPath: dir, lastUpdated: '2026-01-01T00:00:00Z' }] },
    })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'tt@mk': true } })
  }

  it('one item when installed and synced share name + marketplace; the higher version wins', async () => {
    const f = get()
    await installedTt(f, '1.0.0')
    await folder(f, synced(f, 'r', 'tt'), 'tt', { version: '1.1.0', commands: ['syn'] })
    await manifest(f, 'r', [{ name: 'tt', marketplaceName: 'mk' }])
    const r = await f.scanRaw()
    expect(plugins(r)).toHaveLength(1)
    expect(plugins(r)[0]).toMatchObject({ marketplace: 'mk', details: { source: 'synced', version: '1.1.0' } })
    expect(find(r, 'command', 'syn', 'tt')).toBeDefined()
    expect(find(r, 'command', 'inst', 'tt')).toBeUndefined()
  })

  it('equal version: updatedAt vs the installed lastUpdated decides (E19)', async () => {
    const f = get()
    await installedTt(f, '1.0.0')
    await folder(f, synced(f, 'r', 'tt'), 'tt', { version: '1.0.0' })
    await manifest(f, 'r', [{ name: 'tt', marketplaceName: 'mk', updatedAt: '2026-06-01T00:00:00Z' }])
    expect(plugins(await f.scanRaw())[0]?.details).toMatchObject({ source: 'synced', lastUpdated: '2026-06-01T00:00:00Z' })
    await manifest(f, 'r', [{ name: 'tt', marketplaceName: 'mk', updatedAt: '2025-06-01T00:00:00Z' }])
    expect(plugins(await f.scanRaw())[0]?.details).toMatchObject({ source: 'installed' })
  })

  it('a synced plugin of another marketplace is a separate item (E6)', async () => {
    const f = get()
    await installedTt(f, '1.0.0')
    await folder(f, synced(f, 'r', 'tt'), 'tt', { version: '9.0.0' })
    await manifest(f, 'r', [{ name: 'tt', marketplaceName: 'other' }])
    expect(plugins(await f.scanRaw()).map((p) => p.marketplace).sort()).toEqual(['mk', 'other'])
  })

  it('equal version and no dates: extra dir beats synced, synced beats nothing; two synced roots: first root by name', async () => {
    const f = get()
    const extra = path.join(f.outside, 'x')
    await folder(f, path.join(extra, 'tt'), 'tt', { version: '1.0.0', commands: ['from-extra'] })
    await folder(f, synced(f, 'a', 'tt'), 'tt', { version: '1.0.0', commands: ['from-a'] })
    await folder(f, synced(f, 'b', 'tt'), 'tt', { version: '1.0.0', commands: ['from-b'] })
    await manifest(f, 'a', [{ name: 'tt', marketplaceName: 'mk' }])
    await manifest(f, 'b', [{ name: 'tt', marketplaceName: 'mk' }])
    // Extra dir has no marketplace to adopt only when no installed/synced name match; here it adopts mk (E1) and wins on root order.
    const withExtra = await f.scanRaw([extra])
    expect(plugins(withExtra)).toHaveLength(1)
    expect(find(withExtra, 'command', 'from-extra', 'tt')).toBeDefined()
    const noExtra = await f.scanRaw()
    expect(plugins(noExtra)).toHaveLength(1)
    expect(find(noExtra, 'command', 'from-a', 'tt')).toBeDefined()
    expect(find(noExtra, 'command', 'from-b', 'tt')).toBeUndefined()
  })

  it('two synced roots: the newer updatedAt wins whichever root holds it', async () => {
    const f = get()
    await folder(f, synced(f, 'a', 'tt'), 'tt', { version: '1.0.0', commands: ['from-a'] })
    await folder(f, synced(f, 'b', 'tt'), 'tt', { version: '1.0.0', commands: ['from-b'] })
    await manifest(f, 'a', [{ name: 'tt', marketplaceName: 'mk', updatedAt: '2026-01-01T00:00:00Z' }])
    await manifest(f, 'b', [{ name: 'tt', marketplaceName: 'mk', updatedAt: '2026-02-01T00:00:00Z' }])
    const r = await f.scanRaw()
    expect(plugins(r)).toHaveLength(1)
    expect(find(r, 'command', 'from-b', 'tt')).toBeDefined()
  })

  it('LSYN-E1: an extra-dir copy adopts the synced marketplace and collapses with it', async () => {
    const f = get()
    const extra = path.join(f.outside, 'x')
    await folder(f, path.join(extra, 'tt'), 'tt', { version: '2.0.0', commands: ['from-extra'] })
    await folder(f, synced(f, 'r', 'tt'), 'tt', { version: '1.0.0' })
    await manifest(f, 'r', [{ name: 'tt', marketplaceName: 'technical-teams' }])
    const r = await f.scanRaw([extra])
    expect(plugins(r)).toHaveLength(1)
    expect(plugins(r)[0]).toMatchObject({ marketplace: 'technical-teams', details: { source: 'extra_dir', version: '2.0.0' } })
  })

  it('LSYN-E1: an extra-dir copy matching two synced marketplaces keeps its own key', async () => {
    const f = get()
    const extra = path.join(f.outside, 'x')
    await folder(f, path.join(extra, 'tt'), 'tt', { version: '9.0.0' })
    await folder(f, synced(f, 'r', 'tt'), 'tt')
    await manifest(f, 'r', [
      { name: 'tt', marketplaceName: 'm1' },
      { name: 'tt', marketplaceName: 'm2', generation: 2 },
    ])
    await folder(f, synced(f, 'r', 'tt~g2'), 'tt')
    expect(plugins(await f.scanRaw([extra])).map((p) => `${p.name}@${p.marketplace}`).sort()).toEqual(['tt@', 'tt@m1', 'tt@m2'])
  })
})

describe('synced plugins: blocklist and skillOverrides (LSYN-AC3)', () => {
  async function setup(f: Fixture) {
    await folder(f, synced(f, 'r', 'tt'), 'tt', {
      commands: ['run'],
      skills: { review: '---\ndescription: r\n---\n', plan: '---\ndescription: p\n---\n' },
    })
    await folder(f, synced(f, 'r', 'other'), 'other')
    await manifest(f, 'r', [
      { name: 'tt', marketplaceName: 'mk' },
      { name: 'other', marketplaceName: 'My Uploads' },
    ])
  }

  it('a blocklisted synced plugin is excluded with its children', async () => {
    const f = get()
    await setup(f)
    await f.write(f.claude('plugins', 'blocklist.json'), { plugins: [{ plugin: 'tt@mk' }] })
    const r = await f.scanRaw()
    expect(plugins(r).map((p) => p.name)).toEqual(['other'])
    expect(r.items.some((i) => i.plugin === 'tt')).toBe(false)
  })

  it('the blocklist matches the raw marketplaceName too', async () => {
    const f = get()
    await setup(f)
    await f.write(f.claude('plugins', 'blocklist.json'), { plugins: [{ plugin: 'other@My Uploads' }] })
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['tt'])
  })

  it('a skill with skillOverrides "off" is hidden, the others stay', async () => {
    const f = get()
    await setup(f)
    await f.write(f.claude('settings.json'), { skillOverrides: { 'tt:review': 'off' } })
    const r = await f.scanRaw()
    expect(find(r, 'skill', 'review', 'tt')).toBeUndefined()
    expect(find(r, 'skill', 'plan', 'tt')).toBeDefined()
    expect(find(r, 'plugin', 'tt', 'tt')).toBeDefined()
  })

  it('F1: an explicit enabledPlugins false hides a synced plugin and its children; other plugins stay', async () => {
    const f = get()
    await setup(f)
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'tt@mk': false } })
    const r = await f.scanRaw()
    expect(plugins(r).map((p) => p.name)).toEqual(['other'])
    expect(r.items.some((i) => i.plugin === 'tt')).toBe(false)
  })

  it('F1: the raw marketplaceName key and a settings.local.json false hide it too', async () => {
    const f = get()
    await setup(f)
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'other@My Uploads': false } })
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['tt'])
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'tt@mk': true } })
    await f.write(f.claude('settings.local.json'), { enabledPlugins: { 'tt@mk': false } })
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['other'])
  })

  it('F1: no key, a true key, local true over base false, and unknown settings never hide a synced plugin', async () => {
    const f = get()
    await setup(f)
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['other', 'tt'])
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'tt@mk': true } })
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['other', 'tt'])
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'tt@mk': false } })
    await f.write(f.claude('settings.local.json'), { enabledPlugins: { 'tt@mk': true } })
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['other', 'tt'])
    await f.write(f.claude('settings.json'), '{nope')
    await f.write(f.claude('settings.local.json'), '{nope')
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['other', 'tt'])
  })

  it('F1: an installed twin disabled hides the synced copy too; no key on either side keeps it', async () => {
    const f = get()
    await setup(f)
    const dir = await folder(f, f.claude('plugins', 'cache', 'tt'), 'tt', { version: '0.1.0' })
    await f.write(f.claude('plugins', 'installed_plugins.json'), { version: 2, plugins: { 'tt@mk': [{ scope: 'user', installPath: dir }] } })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'tt@mk': false } })
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['other'])
    await f.write(f.claude('settings.json'), {})
    expect(plugins(await f.scanRaw()).map((p) => p.name)).toEqual(['other', 'tt'])
  })

  it('F1: an extra-dir copy still wins over a disabled synced twin (extra-dir rule unchanged)', async () => {
    const f = get()
    await setup(f)
    const extra = path.join(f.outside, 'x')
    await folder(f, path.join(extra, 'tt'), 'tt', { version: '2.0.0' })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'tt@mk': false } })
    expect(plugins(await f.scanRaw([extra])).map((p) => `${p.name}@${p.marketplace}`)).toEqual(['other@My-Uploads', 'tt@mk'])
  })
})

describe('synced plugins: absent and broken sources (LSYN-AC4)', () => {
  const scope = { kind: 'synced_plugins' }

  it('no synced dir: nothing, no skip', async () => {
    const r = await get().scanRaw()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([])
  })

  it('an empty synced dir, a root without manifest and a loose file: nothing, no skip', async () => {
    const f = get()
    await mkdir(synced(f, 'empty-root'), { recursive: true })
    await f.write(synced(f, 'loose.txt'), 'x')
    const r = await f.scanRaw()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([])
  })

  it.each([
    ['malformed JSON', '{nope'],
    ['not an object', '[1]'],
    ['no plugins array', '{"plugins":{"a":1}}'],
  ])('manifest %s: skipped invalid with scope synced_plugins', async (_n, body) => {
    const f = get()
    await f.write(synced(f, 'r', 'manifest.json'), body)
    const r = await f.scanRaw()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ name: 'synced/manifest.json', reason: 'invalid', scope }])
  })

  it('an oversized manifest is skipped too_large with scope synced_plugins; other roots still load', async () => {
    const f = get()
    await mkdir(synced(f, 'big'), { recursive: true })
    await writeFile(synced(f, 'big', 'manifest.json'), Buffer.alloc(LIBRARY_MAX_CONFIG_BYTES + 1, 0x20))
    await folder(f, synced(f, 'ok', 'p'), 'p')
    await manifest(f, 'ok', [{ name: 'p', marketplaceName: 'm' }])
    const r = await f.scanRaw()
    expect(plugins(r).map((p) => p.name)).toEqual(['p'])
    expect(r.skipped).toEqual([{ name: 'synced/manifest.json', reason: 'too_large', scope }])
  })

  it('an unreadable manifest (a directory named manifest.json) is skipped with scope synced_plugins', async () => {
    const f = get()
    await mkdir(synced(f, 'r', 'manifest.json'), { recursive: true })
    const r = await f.scanRaw()
    expect(r.skipped).toEqual([{ name: 'synced/manifest.json', reason: 'unreadable', scope }])
  })

  it('an entry whose folder is missing is skipped not_found with that plugin scope; the rest load', async () => {
    const f = get()
    await folder(f, synced(f, 'r', 'ok'), 'ok')
    await manifest(f, 'r', [
      { name: 'gone', marketplaceName: 'mk' },
      { name: 'ok', marketplaceName: 'mk' },
      { name: 'gen', marketplaceName: 'mk', generation: 4 },
    ])
    await folder(f, synced(f, 'r', 'gen'), 'gen') // only the unversioned folder exists; ~g4 is the active one
    const r = await f.scanRaw()
    expect(plugins(r).map((p) => p.name)).toEqual(['ok'])
    expect(r.skipped).toEqual([
      { name: 'synced/gone', reason: 'not_found', scope: { kind: 'plugin', marketplace: 'mk', plugin: 'gone' } },
      { name: 'synced/gen', reason: 'not_found', scope: { kind: 'plugin', marketplace: 'mk', plugin: 'gen' } },
    ])
  })

  it('a malformed plugin.json skips that plugin with its scope', async () => {
    const f = get()
    await f.write(path.join(synced(f, 'r', 'bad'), '.claude-plugin', 'plugin.json'), '{nope')
    await manifest(f, 'r', [{ name: 'bad', marketplaceName: 'mk' }])
    const r = await f.scanRaw()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([
      { name: 'synced/bad', reason: 'invalid', scope: { kind: 'plugin', marketplace: 'mk', plugin: 'bad' } },
    ])
  })

  it('a synced root that is a junction is skipped symlink and not followed', async () => {
    const f = get()
    await folder(f, path.join(f.outside, 'root', 'p'), 'p')
    await f.write(path.join(f.outside, 'root', 'manifest.json'), { plugins: [{ name: 'p', marketplaceName: 'm' }] })
    await f.junction(path.join(f.outside, 'root'), synced(f, 'linked'))
    const r = await f.scanRaw()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([{ name: 'synced', reason: 'symlink', scope }])
  })
})

describe('synced plugins: invalid names and no escape (LSYN-AC5)', () => {
  const bad: [string, MEntry][] = [
    ['parent traversal', { name: '../x', marketplaceName: 'm' }],
    ['separator', { name: 'a/b', marketplaceName: 'm' }],
    ['backslash', { name: 'a\\b', marketplaceName: 'm' }],
    ['empty', { name: '', marketplaceName: 'm' }],
    ['absolute', { name: path.resolve('/abs'), marketplaceName: 'm' }],
    ['dot dot', { name: '..', marketplaceName: 'm' }],
    ['NUL', { name: 'a\u0000b', marketplaceName: 'm' }],
    ['stream colon', { name: 'a:b', marketplaceName: 'm' }],
    ['device name', { name: 'CON', marketplaceName: 'm' }],
    ['device name with extension', { name: 'nul.txt', marketplaceName: 'm' }],
    ['trailing dot', { name: 'a.', marketplaceName: 'm' }],
    ['not a string', { name: 7, marketplaceName: 'm' }],
    ['generation zero', { name: 'p', marketplaceName: 'm', generation: 0 }],
    ['generation negative', { name: 'p', marketplaceName: 'm', generation: -1 }],
    ['generation fractional', { name: 'p', marketplaceName: 'm', generation: 1.5 }],
    ['generation string', { name: 'p', marketplaceName: 'm', generation: '2' }],
    ['generation null', { name: 'p', marketplaceName: 'm', generation: null }],
    ['generation traversal', { name: 'p', marketplaceName: 'm', generation: '2/../..' }],
    ['no marketplaceName', { name: 'p' }],
    ['unusable marketplaceName', { name: 'p', marketplaceName: '  ///  ' }],
  ]

  it.each(bad)('skips an entry with %s as invalid and reads nothing', async (_n, entry) => {
    const f = get()
    await folder(f, synced(f, 'r', 'p'), 'p', { commands: ['leak'] })
    await folder(f, synced(f, 'r', 'good'), 'good')
    await manifest(f, 'r', [entry, { name: 'good', marketplaceName: 'm' }])
    const r = await f.scanRaw()
    expect(plugins(r).map((p) => p.name)).toEqual(['good'])
    expect(r.skipped).toHaveLength(1)
    expect(r.skipped[0]?.reason).toBe('invalid')
    expect(JSON.stringify(r)).not.toContain('leak')
  })

  it('a non-object entry is skipped invalid', async () => {
    const f = get()
    await manifest(f, 'r', ['x', null, 3])
    const r = await f.scanRaw()
    expect(r.skipped.map((s) => s.reason)).toEqual(['invalid', 'invalid', 'invalid'])
    expect(r.skipped.map((s) => s.scope)).toEqual([{ kind: 'synced_plugins' }, { kind: 'synced_plugins' }, { kind: 'synced_plugins' }])
  })

  it.each([
    ['no marketplaceName', { name: 'p' }],
    ['unusable marketplaceName', { name: 'p', marketplaceName: '  ///  ' }],
    ['non-string marketplaceName', { name: 'p', marketplaceName: 5 }],
  ])('F3: an entry with %s is skipped with scope synced_plugins', async (_n, entry) => {
    const f = get()
    await manifest(f, 'r', [entry])
    expect((await f.scanRaw()).skipped).toEqual([{ name: 'synced/p', reason: 'invalid', scope: { kind: 'synced_plugins' } }])
  })

  // The same valid entry repeated: no skips, so only the per-manifest cap can set `truncated`.
  const repeated = (n: number) => Array.from({ length: n }, () => ({ name: 'p', marketplaceName: 'm' }))

  it('F5: more manifest entries than LIBRARY_MAX_ITEMS set truncated', async () => {
    const f = get()
    await folder(f, synced(f, 'r', 'p'), 'p')
    await manifest(f, 'r', repeated(LIBRARY_MAX_ITEMS + 1))
    const r = await f.scanRaw()
    expect(r.truncated).toBe(true)
    expect(plugins(r).map((p) => p.name)).toEqual(['p'])
  }, 20_000) // ~2,500 fs ops: 0.4 s alone, but up to 5.2 s (timed out at 5 s) in the full parallel `npm test`

  it('F5: exactly LIBRARY_MAX_ITEMS entries are not truncated', async () => {
    const f = get()
    await folder(f, synced(f, 'r', 'p'), 'p')
    await manifest(f, 'r', repeated(LIBRARY_MAX_ITEMS))
    expect((await f.scanRaw()).truncated).toBe(false)
  }, 20_000) // same as above: CPU/IO contention in the full parallel `npm test`, not a slow scan

  it.each(['COM0', 'lpt0', 'com0.txt', 'LPT9'])('F6: device name %s is rejected as a plugin name', async (name) => {
    const f = get()
    await manifest(f, 'r', [{ name, marketplaceName: 'm' }])
    const r = await f.scanRaw()
    expect(r.items).toEqual([])
    expect(r.skipped[0]?.reason).toBe('invalid')
  })

  it('a `../` name never reads a sibling folder outside the synced dir', async () => {
    const f = get()
    await folder(f, f.claude('plugins', 'victim'), 'victim', { commands: ['stolen'] })
    await manifest(f, 'r', [{ name: '../../victim', marketplaceName: 'm' }])
    const r = await f.scanRaw()
    expect(r.items).toEqual([])
    expect(JSON.stringify(r)).not.toContain('stolen')
  })

  it('a plugin folder that is a junction is not followed', async () => {
    const f = get()
    await folder(f, path.join(f.outside, 'target'), 'p', { commands: ['linked-cmd'] })
    await f.junction(path.join(f.outside, 'target'), synced(f, 'r', 'p'))
    await manifest(f, 'r', [{ name: 'p', marketplaceName: 'm' }])
    const r = await f.scanRaw()
    expect(r.items).toEqual([])
    expect(r.skipped).toEqual([
      { name: 'synced/p', reason: 'symlink', scope: { kind: 'plugin', marketplace: 'm', plugin: 'p' } },
    ])
  })

  it('a commands/ junction inside a synced plugin is not followed', async () => {
    const f = get()
    await folder(f, synced(f, 'r', 'p'), 'p')
    await f.write(path.join(f.outside, 'cmds', 'evil.md'), '---\ndescription: x\n---\n')
    await f.junction(path.join(f.outside, 'cmds'), synced(f, 'r', 'p', 'commands'))
    await manifest(f, 'r', [{ name: 'p', marketplaceName: 'm' }])
    const r = await f.scanRaw()
    expect(find(r, 'command', 'evil', 'p')).toBeUndefined()
    expect(r.skipped.map((s) => s.reason)).toEqual(['symlink'])
  })

  it('an oversized command file is skipped too_large (E7) and the plugin stays', async () => {
    const f = get()
    await folder(f, synced(f, 'r', 'p'), 'p')
    await f.write(path.join(synced(f, 'r', 'p'), 'commands', 'big.md'), 'x'.repeat(100 * 1024 + 1))
    await manifest(f, 'r', [{ name: 'p', marketplaceName: 'm' }])
    const r = await f.scanRaw()
    expect(find(r, 'plugin', 'p', 'p')).toBeDefined()
    expect(r.skipped).toEqual([
      { name: 'p/commands/big.md', reason: 'too_large', scope: { kind: 'plugin', marketplace: 'm', plugin: 'p' } },
    ])
  })

  it('is read-only: a scan changes nothing on disk', async () => {
    const f = get()
    await folder(f, synced(f, 'r', 'p'), 'p', { commands: ['c'] })
    await manifest(f, 'r', [{ name: 'p', marketplaceName: 'm' }])
    const snapshot = async () => {
      const out: string[] = []
      const walk = async (d: string): Promise<void> => {
        for (const e of await readdir(d, { withFileTypes: true })) {
          const p = path.join(d, e.name)
          out.push(`${p}:${e.isDirectory() ? 'd' : String((await stat(p)).mtimeMs)}`)
          if (e.isDirectory()) await walk(p)
        }
      }
      await walk(f.home)
      return out.sort()
    }
    const before = await snapshot()
    await f.scanRaw()
    expect(await snapshot()).toEqual(before)
  })
})

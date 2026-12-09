import { mkdir, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { ScanResponse } from '@shared/library'
import { createApp } from '../app'
import { parseFrontmatter } from './frontmatter'
import { scanLibrary } from './scan'
import { setupFixture, type Fixture } from './testFixture'

// QA acceptance of the Library scan through the real app (guard chain + route + scanner) on temp-dir fixtures.
// Known open findings (F2, F4, F5) run under `it.fails`: the suite stays green, the entry flips red once a fix
// lands (then drop the guard). Run `QA_KNOWN=1 npx vitest run --project bridge library.qa` to see them fail.
const known = process.env.QA_KNOWN === '1' ? it : it.fails

const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const headers = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}` }
const get = setupFixture()

const fm = (d: string) => `---\ndescription: ${d}\n---\nbody`

async function plugin(f: Fixture, dir: string, name: string, version: string, extra: Record<string, string> = {}) {
  await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), { name, version, description: `${name} ${version}` })
  await f.write(path.join(dir, 'commands', 'feature.md'), fm(`Feature of ${version}`))
  await f.write(path.join(dir, 'skills', 'review', 'SKILL.md'), `---\nname: review\ndescription: Review ${version}\n---\n`)
  for (const [file, body] of Object.entries(extra)) await f.write(path.join(dir, file), body)
}

function app(f: Fixture, extra: readonly string[] = []) {
  return createApp({
    token: TOKEN,
    allowed,
    port: BRIDGE_PORT,
    libraryScan: () => scanLibrary({ claudeHome: f.home, extraPluginDirs: extra }),
  })
}
const scanVia = async (f: Fixture, extra: readonly string[] = []) => {
  const res = await app(f, extra).request('/api/library/scan', { headers })
  return { res, text: await res.text() }
}

describe('QA AC9: guard matrix on the scan route (no scan on a rejected request)', () => {
  it.each([
    ['cross-site fetch', { ...headers, 'sec-fetch-site': 'cross-site' }, 403],
    ['same-site fetch', { ...headers, 'sec-fetch-site': 'same-site' }, 403],
    ['wrong Host with port', { ...headers, host: 'localhost:9999' }, 403],
    ['Bearer with empty token', { host: headers.host, authorization: 'Bearer ' }, 401],
    ['Basic scheme', { host: headers.host, authorization: `Basic ${TOKEN}` }, 401],
  ])('%s -> %i', async (_l, hdrs, status) => {
    const libraryScan = vi.fn(async () => ({ found: true as const, response: { items: [], skipped: [], truncated: false } }))
    const res = await createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan }).request('/api/library/scan', { headers: hdrs })
    expect(res.status).toBe(status)
    expect(libraryScan).not.toHaveBeenCalled()
  })

  it('a path in the query string cannot redirect the scan (roots are fixed)', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'evil', 'skills', 'x', 'SKILL.md'), fm('x'))
    const res = await app(f).request(`/api/library/scan?path=${encodeURIComponent(f.outside)}&root=${f.outside}`, { headers })
    const body = ScanResponse.parse(await res.json())
    expect(body.items).toEqual([])
  })
})

describe('QA AC3, AC4, E16: secret sweep over the whole serialized response', () => {
  it('no secret, url, command, arg, env, header or install path appears anywhere', async () => {
    const f = get()
    const dir = f.claude('plugins', 'cache', 'mk', 'technical-team', '1.0.0')
    await plugin(f, dir, 'technical-team', '1.0.0', {
      '.mcp.json': JSON.stringify({ mcpServers: { db: { command: 'psql-cmd', args: ['--pw', 'w5'], env: { PGPASSWORD: 'v7' } } } }),
    })
    await f.write(f.claude('plugins', 'installed_plugins.json'), {
      version: 2,
      plugins: { 'technical-team@mk': [{ scope: 'user', installPath: dir, version: '1.0.0' }] },
    })
    await f.write(f.claude('settings.json'), { enabledPlugins: { 'technical-team@mk': true } })
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: {
        github: { type: 'http', url: 'https://x.example/mcp?key=abc', headers: { Authorization: 'Bearer t9' } },
        sentry: { command: 'npx', args: ['--token', 't9'], env: { K: 'v7' } },
      },
      projects: { 'D:/code/app': { mcpServers: { db: { command: 'npx', env: { P: 'w5' } } } } },
    })
    const { res, text } = await scanVia(f)
    expect(res.status).toBe(200)
    const body = ScanResponse.parse(JSON.parse(text))
    expect(body.items.filter((i) => i.type === 'mcp').map((i) => `${i.name}:${i.transport}`).sort()).toEqual([
      'db:stdio',
      'db:stdio',
      'github:http',
      'sentry:stdio',
    ])
    for (const s of ['abc', 't9', 'v7', 'w5', 'x.example', 'psql-cmd', 'npx', 'PGPASSWORD', 'Bearer', 'Authorization', '--token']) {
      expect(text, `leaked ${s}`).not.toContain(s)
    }
    expect(text).not.toContain(f.home.replace(/\\/g, '\\\\')) // no absolute install path of the fake home
    expect(text).not.toContain(path.basename(path.dirname(f.home))) // the temp base folder name
  })

  it('a url holding a secret only in the query string is dropped (E16)', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { only: { url: 'https://h/?secret=zz9top' } } })
    const { text } = await scanVia(f)
    expect(text).not.toContain('zz9top')
    expect(JSON.parse(text).items[0]).toMatchObject({ name: 'only', type: 'mcp' })
  })
})

describe('QA AC30, E19: dedupe winner is independent of the order of roots', () => {
  const perms = <T,>(a: T[]): T[][] => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])))

  it('1.10.0 beats 1.9.0 and 1.2.0 numerically in every order of three extra dirs', async () => {
    const f = get()
    const roots = [
      ['a', '1.9.0'],
      ['b', '1.10.0'],
      ['c', '1.2.0'],
    ].map(([d, v]) => ({ dir: path.join(f.outside, d!), v: v! }))
    for (const r of roots) await plugin(f, path.join(r.dir, 'tt'), 'technical-team', r.v)
    for (const order of perms(roots)) {
      const r = await f.scan(order.map((o) => o.dir))
      const plugins = r.items.filter((i) => i.type === 'plugin')
      expect(plugins).toHaveLength(1)
      expect(plugins[0]).toMatchObject({ details: { version: '1.10.0' } })
      expect(r.items.filter((i) => i.type === 'command')).toHaveLength(1)
      expect(r.items.find((i) => i.type === 'command')?.description).toBe('Feature of 1.10.0')
    }
  })

  it('a pre-release or v-prefixed version is non-semver and loses to a plain semver', async () => {
    const f = get()
    const a = path.join(f.outside, 'a')
    const b = path.join(f.outside, 'b')
    await plugin(f, path.join(a, 'tt'), 'technical-team', '9.9.9-beta')
    await plugin(f, path.join(b, 'tt'), 'technical-team', '1.0.0')
    for (const order of [[a, b], [b, a]]) {
      const r = await f.scan(order)
      expect(r.items.find((i) => i.type === 'plugin')).toMatchObject({ details: { version: '1.0.0' } })
    }
  })
})

describe('QA E22, E23, AC6: skip scopes and absent sources', () => {
  it('malformed ~/.claude.json: plugins and skills still sync, skip scope claude_json', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), '{not json')
    await f.write(f.claude('skills', 'pdf', 'SKILL.md'), fm('Read PDFs'))
    const r = await f.scan()
    expect(r.items.map((i) => i.name)).toEqual(['pdf'])
    expect(r.skipped).toMatchObject([{ reason: 'invalid', scope: { kind: 'claude_json' } }])
  })

  it('absent sources are an empty clean scan, not a skip', async () => {
    const f = get()
    const r = await f.scan()
    expect(r).toEqual({ items: [], skipped: [], truncated: false })
  })

  it('an unreadable plugin leaves its scope so Sync will not mark it missing; the rest is listed', async () => {
    const f = get()
    const ok = f.claude('plugins', 'ok')
    await plugin(f, ok, 'okplug', '1.0.0')
    await f.write(f.claude('plugins', 'installed_plugins.json'), {
      version: 2,
      plugins: {
        'okplug@mk': [{ scope: 'user', installPath: ok }],
        'gone@mk': [{ scope: 'user', installPath: f.claude('plugins', 'gone') }],
      },
    })
    const r = await f.scan()
    expect(r.items.some((i) => i.plugin === 'okplug')).toBe(true)
    expect(r.skipped).toMatchObject([{ name: expect.stringContaining('gone'), reason: 'not_found', scope: { kind: 'plugin', plugin: 'gone', marketplace: 'mk' } }])
  })
})

describe('QA E8, R11: a junction out of the root is not followed (Windows)', () => {
  it('a junction inside skills/ pointing outside yields no item and no read of the target', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'secret-skill', 'SKILL.md'), fm('LEAK-MARKER'))
    await mkdir(f.claude('skills'), { recursive: true })
    await f.junction(path.join(f.outside, 'secret-skill'), f.claude('skills', 'linked'))
    const { text } = await scanVia(f)
    expect(text).not.toContain('LEAK-MARKER')
    expect(JSON.parse(text).items).toEqual([])
  })
})

describe('QA read-only (AC9, ADR-0006): a scan changes no file', () => {
  it('file listing and bytes before and after are identical', async () => {
    const f = get()
    await plugin(f, f.claude('plugins', 'p'), 'p1', '1.0.0')
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { a: { command: 'x' } } })
    const snap = async () => {
      const out: string[] = []
      const walk = async (d: string) => {
        for (const e of await readdir(d, { withFileTypes: true })) {
          const p = path.join(d, e.name)
          out.push(e.isDirectory() ? p : `${p}=${(await readFile(p)).toString('base64')}`)
          if (e.isDirectory()) await walk(p)
        }
      }
      await walk(f.home)
      return out.sort()
    }
    const before = await snap()
    await scanVia(f)
    expect(await snap()).toEqual(before)
  })
})

describe('QA known findings (open, non-blocking; F2, F4, F5)', () => {
  known('F2: two concurrent GET /api/library/scan run the scanner once', async () => {
    const libraryScan = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20))
      return { found: true as const, response: { items: [], skipped: [], truncated: false } }
    })
    const a = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan })
    await Promise.all([a.request('/api/library/scan', { headers }), a.request('/api/library/scan', { headers })])
    expect(libraryScan).toHaveBeenCalledTimes(1)
  })

  known('F4: a 99 KB frontmatter block parses in under 500 ms', () => {
    const text = '---\ndescription: a\n' + '\n'.repeat(99000) + ' b\n---\n'
    const t = Date.now()
    parseFrontmatter(text)
    expect(Date.now() - t).toBeLessThan(500)
  })

  known('F5: a NUL in a plugin description never reaches a scanned item', async () => {
    const f = get()
    const dir = f.claude('plugins', 'p')
    await plugin(f, dir, 'nulplug', '1.0.0')
    await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'nulplug', description: 'a\u0000b' }))
    await f.write(f.claude('plugins', 'installed_plugins.json'), {
      version: 2,
      plugins: { 'nulplug@mk': [{ scope: 'user', installPath: dir }] },
    })
    const r = await f.scan()
    for (const i of r.items) expect(i.description ?? '').not.toContain('\u0000')
  })
})

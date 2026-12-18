import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { LibraryScan } from '@shared/libraryScan'
import { createApp } from '../app'
import { parseFrontmatter } from '@shared/libraryFiles'
import { scanLibrary } from './scan'
import { setupFixture, type Fixture } from './testFixture'

// QA acceptance of the Library scan through the real app (guard chain + route + scanner) on temp-dir fixtures.
// The known open finding (F2) runs under `it.fails`: the suite stays green, the entry flips red once a fix
// lands (then drop the guard). Run `QA_KNOWN=1 npx vitest run --project bridge library.qa` to see them fail.
const known = process.env.QA_KNOWN === '1' ? it : it.fails

const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const headers = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}` }
const get = setupFixture()
const emptyScan = { skills: [], plugins: [], mcpServers: [], claudeAiConnectors: [], skipped: [], truncated: false }

const fm = (d: string) => `---\ndescription: ${d}\n---\nbody`

function app(f: Fixture) {
  return createApp({
    token: TOKEN,
    allowed,
    port: BRIDGE_PORT,
    libraryScan: () => scanLibrary({ claudeHome: f.home }),
  })
}
const scanVia = async (f: Fixture) => {
  const res = await app(f).request('/api/library/scan', { headers })
  return { res, text: await res.text() }
}

describe('QA: guard matrix on the scan route (no scan on a rejected request)', () => {
  it.each([
    ['cross-site fetch', { ...headers, 'sec-fetch-site': 'cross-site' }, 403],
    ['same-site fetch', { ...headers, 'sec-fetch-site': 'same-site' }, 403],
    ['wrong Host with port', { ...headers, host: 'localhost:9999' }, 403],
    ['Bearer with empty token', { host: headers.host, authorization: 'Bearer ' }, 401],
    ['Basic scheme', { host: headers.host, authorization: `Basic ${TOKEN}` }, 401],
  ])('%s -> %i', async (_l, hdrs, status) => {
    const libraryScan = vi.fn(async () => ({ found: true as const, response: emptyScan }))
    const res = await createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan }).request('/api/library/scan', { headers: hdrs })
    expect(res.status).toBe(status)
    expect(libraryScan).not.toHaveBeenCalled()
  })

  it('a path in the query string cannot redirect the scan (roots are fixed)', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'evil', 'skills', 'x', 'SKILL.md'), fm('x'))
    const res = await app(f).request(`/api/library/scan?path=${encodeURIComponent(f.outside)}&root=${f.outside}`, { headers })
    const body = LibraryScan.parse(await res.json())
    expect(body.skills).toEqual([])
  })
})

describe('QA AC14, E16: secret sweep over the whole serialized response', () => {
  it('no secret, url, command, arg, env, header or install path appears anywhere; MCP is names only (ADR-0022)', async () => {
    const f = get()
    const dir = f.claude('plugins', 'cache', 'mk', 'technical-team', '1.0.0')
    await f.write(path.join(dir, 'commands', 'feature.md'), fm('Feature'))
    await f.write(path.join(dir, '.mcp.json'), {
      mcpServers: { db: { command: 'psql-cmd', args: ['--pw', 'w5'], env: { PGPASSWORD: 'v7' } } },
    })
    await f.write(f.claude('plugins', 'installed_plugins.json'), {
      version: 2,
      plugins: { 'technical-team@mk': [{ scope: 'user', installPath: dir, version: '1.0.0' }] },
    })
    await f.write(path.join(f.home, '.claude.json'), {
      mcpServers: {
        github: { type: 'http', url: 'https://x.example/mcp?key=abc', headers: { Authorization: 'Bearer t9' } },
        sentry: { command: 'npx', args: ['--token', 't9'], env: { K: 'v7' } },
      },
      projects: { [path.join(f.home, 'app')]: { mcpServers: { projdb: { command: 'npx', env: { P: 'w5' } } } } },
    })
    const { res, text } = await scanVia(f)
    expect(res.status).toBe(200)
    const body = LibraryScan.parse(JSON.parse(text))
    expect(body.plugins.map((p) => `${p.name}:${p.commands.map((c) => c.name)}:${p.mcpServers.map((m) => m.name)}`)).toEqual(['technical-team:feature:db'])
    expect(body.mcpServers.map((m) => m.name)).toEqual(['github', 'sentry'])
    for (const s of ['abc', 't9', 'v7', 'w5', 'x.example', 'psql-cmd', 'npx', 'PGPASSWORD', 'Bearer', 'Authorization', '--token']) {
      expect(text, `leaked ${s}`).not.toContain(s)
    }
    expect(text).not.toContain(f.home.replace(/\\/g, '\\\\')) // no absolute install path of the fake home
    expect(text).not.toContain(path.basename(path.dirname(f.home))) // the temp base folder name
  })

  it('a url holding a secret only in the query string is never read', async () => {
    const f = get()
    await f.write(path.join(f.home, '.claude.json'), { mcpServers: { only: { url: 'https://h/?secret=zz9top' } } })
    const { text } = await scanVia(f)
    expect(text).not.toContain('zz9top')
    expect(JSON.parse(text).mcpServers).toEqual([{ name: 'only' }])
  })
})

describe('QA E8, R11: a junction out of the root is not followed (Windows)', () => {
  it('a junction inside skills/ pointing outside yields no item and no read of the target', async () => {
    const f = get()
    await f.write(path.join(f.outside, 'secret-skill', 'SKILL.md'), fm('LEAK-MARKER'))
    await f.junction(path.join(f.outside, 'secret-skill'), f.claude('skills', 'linked'))
    const { text } = await scanVia(f)
    expect(text).not.toContain('LEAK-MARKER')
    expect(JSON.parse(text).skills).toEqual([])
  })
})

describe('QA findings (F2 open, non-blocking; F4 fixed)', () => {
  known('F2: two concurrent GET /api/library/scan run the scanner once', async () => {
    const libraryScan = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20))
      return { found: true as const, response: emptyScan }
    })
    const a = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan })
    await Promise.all([a.request('/api/library/scan', { headers }), a.request('/api/library/scan', { headers })])
    expect(libraryScan).toHaveBeenCalledTimes(1)
  })

  it('F4 (fixed): a 99 KB frontmatter block parses in under 500 ms', () => {
    const text = '---\ndescription: a\n' + '\n'.repeat(99000) + ' b\n---\n'
    const t = Date.now()
    parseFrontmatter(text)
    expect(Date.now() - t).toBeLessThan(500)
  })
})

import { describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { ScanResponse } from '@shared/library'
import { createApp } from '../app'
import { setupFixture } from '../library/testFixture'
import { scanLibrary, type ScanOutcome } from '../library/scan'

const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const headers = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}` }

const empty: ScanOutcome = { found: true, response: { items: [], skipped: [], truncated: false } }

describe('GET /api/library/scan guard (LIB-AC9)', () => {
  it.each([
    ['wrong Host', { host: 'evil.com', authorization: `Bearer ${TOKEN}` }, 403, 'forbidden_host'],
    ['wrong Origin', { ...headers, origin: 'http://evil.com' }, 403, 'forbidden_origin'],
    ['no token', { host: 'localhost:8799' }, 401, 'unauthorized'],
    ['wrong token', { host: 'localhost:8799', authorization: 'Bearer nope' }, 401, 'unauthorized'],
  ])('%s -> %i %s, nothing scanned', async (_label, hdrs, status, code) => {
    const libraryScan = vi.fn(async () => empty)
    const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan })
    const res = await app.request('/api/library/scan', { headers: hdrs })
    expect(res.status).toBe(status)
    expect((await res.json()).error.code).toBe(code)
    expect(libraryScan).not.toHaveBeenCalled()
  })

  it('is read-only: POST and DELETE do not reach the scanner', async () => {
    const libraryScan = vi.fn(async () => empty)
    const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan })
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await app.request('/api/library/scan', { method, headers })
      expect([404, 405, 415]).toContain(res.status)
    }
    expect(libraryScan).not.toHaveBeenCalled()
  })

  it('takes no input: a query string is ignored and the scanner gets no argument', async () => {
    const libraryScan = vi.fn(async () => empty)
    const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan })
    const res = await app.request('/api/library/scan?path=C:/Windows&dir=/etc', { headers })
    expect(res.status).toBe(200)
    expect(libraryScan).toHaveBeenCalledTimes(1)
    expect((libraryScan.mock.calls[0] as unknown[]).length).toBe(0)
  })
})

describe('GET /api/library/scan result (LIB-AC8)', () => {
  it('200 with the scan response', async () => {
    const response: ScanResponse = {
      items: [{ type: 'skill', plugin: '', marketplace: '', name: 'review', description: 'Review', transport: null, details: { origin: '~/.claude/skills', source: 'user' } }],
      skipped: [],
      truncated: false,
    }
    const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan: async () => ({ found: true, response }) })
    const res = await app.request('/api/library/scan', { headers })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(response)
  })

  it('404 claude_dir_not_found when ~/.claude is absent', async () => {
    const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan: async () => ({ found: false }) })
    const res = await app.request('/api/library/scan', { headers })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: { code: 'claude_dir_not_found', message: 'Claude Code folder not found' } })
  })

  it('500 internal_error with fixed text; the error message and path do not leak', async () => {
    const app = createApp({
      token: TOKEN,
      allowed,
      port: BRIDGE_PORT,
      libraryScan: async () => {
        throw new Error('EACCES /home/secret/.claude')
      },
    })
    const res = await app.request('/api/library/scan', { headers })
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ error: { code: 'internal_error', message: 'Internal error' } })
    expect(text).not.toContain('secret')
  })
})

describe('GET /api/library/scan end to end on a temp home', () => {
  const get = setupFixture()

  it('returns metadata only, never url, command, args, env or headers (AC3, E16)', async () => {
    const f = get()
    await f.write(f.home + '/.claude.json', {
      mcpServers: {
        remote: { type: 'http', url: 'https://mcp.example.com/abc?key=t9', headers: { Authorization: 'Bearer v7' } },
        local: { command: 'node', args: ['--token', 'abc'], env: { SECRET: 'v7' } },
      },
    })
    await f.write(f.claude('skills', 'review', 'SKILL.md'), '---\nname: review\ndescription: Review code\n---\nbody')
    const app = createApp({
      token: TOKEN,
      allowed,
      port: BRIDGE_PORT,
      libraryScan: () => scanLibrary({ claudeHome: f.home, extraPluginDirs: [] }),
    })
    const res = await app.request('/api/library/scan', { headers })
    expect(res.status).toBe(200)
    const text = await res.text()
    const body = ScanResponse.parse(JSON.parse(text))
    expect(body.items.map((i) => `${i.type}:${i.name}`).sort()).toEqual(['mcp:local', 'mcp:remote', 'skill:review'])
    for (const secret of ['abc', 't9', 'v7', 'mcp.example.com', 'node', 'Bearer', 'SECRET']) expect(text).not.toContain(secret)
  })

  it('404 for a home without .claude', async () => {
    const f = get()
    const app = createApp({
      token: TOKEN,
      allowed,
      port: BRIDGE_PORT,
      libraryScan: () => scanLibrary({ claudeHome: f.outside, extraPluginDirs: [] }),
    })
    expect((await app.request('/api/library/scan', { headers })).status).toBe(404)
  })

  it('passes the server-configured extraPluginDirs to the real scanner (a missing dir is a skip, AC31)', async () => {
    const f = get()
    const missing = f.outside + '/nope'
    const homedir = await import('node:os')
    const spy = vi.spyOn(homedir.default, 'homedir').mockReturnValue(f.home)
    try {
      const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, extraPluginDirs: [missing] })
      const res = await app.request('/api/library/scan', { headers })
      expect(res.status).toBe(200)
      const body = ScanResponse.parse(await res.json())
      expect(body.skipped).toMatchObject([{ name: missing, reason: 'not_found', scope: { kind: 'extra_dirs' } }])
    } finally {
      spy.mockRestore()
    }
  })
})

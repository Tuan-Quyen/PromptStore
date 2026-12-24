import { describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { LibraryScan } from '@shared/libraryScan'
import { createApp } from '../app'
import { setupFixture } from '../library/testFixture'
import { scanLibrary, type ScanOutcome } from '../library/scan'

const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const headers = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}` }

const emptyScan: LibraryScan = { skills: [], plugins: [], mcpServers: [], claudeAiConnectors: [], skipped: [], truncated: false }
const empty: ScanOutcome = { found: true, response: emptyScan }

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
    const response: LibraryScan = {
      ...emptyScan,
      skills: [{ name: 'review', description: 'Review' }],
      plugins: [
        {
          name: 'acme',
          marketplace: 'mk',
          description: null,
          disabled: false,
          commands: [{ name: 'ship', description: null, argument_hint: null }],
          skills: [],
          mcpServers: [{ name: 'db' }],
        },
      ],
      mcpServers: [{ name: 'github' }],
      claudeAiConnectors: [{ name: 'claude.ai Canva' }],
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

describe('GET /api/library/scan concurrent requests (I62)', () => {
  /** A scan that stays open until the test settles it. */
  function heldScan() {
    let resolve!: (outcome: ScanOutcome) => void
    let reject!: (error: Error) => void
    const promise = new Promise<ScanOutcome>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }
  const appWith = (libraryScan: () => Promise<ScanOutcome>) =>
    createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, libraryScan })
  /** Fires three requests and returns once all of them are waiting. */
  async function threeRequests(app: ReturnType<typeof createApp>) {
    const pending = [1, 2, 3].map(() => app.request('/api/library/scan', { headers }))
    await new Promise((r) => setTimeout(r, 20))
    return pending
  }

  it('run one scan and all get its result; a request after it settles scans again', async () => {
    const held = heldScan()
    const libraryScan = vi.fn(() => held.promise)
    const app = appWith(libraryScan)
    const pending = await threeRequests(app)
    expect(libraryScan).toHaveBeenCalledTimes(1)
    held.resolve(empty)
    for (const res of await Promise.all(pending)) {
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual(emptyScan)
    }
    expect((await app.request('/api/library/scan', { headers })).status).toBe(200)
    expect(libraryScan).toHaveBeenCalledTimes(2)
  })

  it('a failed shared scan answers the fixed 500 to every waiter and the next request scans again', async () => {
    const held = heldScan()
    const libraryScan = vi.fn<() => Promise<ScanOutcome>>(async () => empty).mockImplementationOnce(() => held.promise)
    const app = appWith(libraryScan)
    const pending = await threeRequests(app)
    expect(libraryScan).toHaveBeenCalledTimes(1)
    held.reject(new Error('EACCES /home/secret/.claude'))
    for (const res of await Promise.all(pending)) {
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: { code: 'internal_error', message: 'Internal error' } })
    }
    expect((await app.request('/api/library/scan', { headers })).status).toBe(200)
    expect(libraryScan).toHaveBeenCalledTimes(2)
  })

  it('a scan that throws synchronously answers the fixed 500 and is not kept', async () => {
    const libraryScan = vi
      .fn(async () => empty)
      .mockImplementationOnce(() => {
        throw new Error('EACCES /home/secret/.claude')
      })
    const app = appWith(libraryScan)
    const res = await app.request('/api/library/scan', { headers })
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret')
    expect((await app.request('/api/library/scan', { headers })).status).toBe(200)
  })
})

describe('GET /api/library/scan end to end on a temp home', () => {
  const get = setupFixture()

  it('the serialized scan response has no MCP command, url, env or header value', async () => {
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
      libraryScan: () => scanLibrary({ claudeHome: f.home }),
    })
    const res = await app.request('/api/library/scan', { headers })
    expect(res.status).toBe(200)
    const text = await res.text()
    const body = LibraryScan.parse(JSON.parse(text))
    expect(body.skills.map((s) => s.name)).toEqual(['review'])
    expect(body.mcpServers).toEqual([{ name: 'local' }, { name: 'remote' }])
    for (const secret of ['abc', 't9', 'v7', 'mcp.example.com', 'node', 'Bearer', 'SECRET', 'command', 'args', 'headers', 'url']) {
      expect(text, secret).not.toContain(secret)
    }
  })

  it('404 for a home without .claude', async () => {
    const f = get()
    const app = createApp({
      token: TOKEN,
      allowed,
      port: BRIDGE_PORT,
      libraryScan: () => scanLibrary({ claudeHome: f.outside }),
    })
    expect((await app.request('/api/library/scan', { headers })).status).toBe(404)
  })
})

import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { createApp } from './app'
import { guardChain } from './guard'

const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
const OK_HEADERS = { host: 'localhost:5199', authorization: `Bearer ${TOKEN}` }

function setup() {
  const checkClaude = vi.fn(async () => ({ available: true, version: '2.1.333' }))
  const app = createApp({ token: TOKEN, allowed, checkClaude })
  return { app, checkClaude }
}

const get = (app: ReturnType<typeof setup>['app'], headers: Record<string, string>) =>
  app.request('/api/health', { headers })

describe('host-origin guard (PROM-AC43)', () => {
  it.each([
    ['evil.com', 'evil.com'],
    ['wrong port', 'localhost:5200'],
    ['bridge own port', '127.0.0.1:8799'],
    ['no port', 'localhost'],
  ])('403 forbidden_host for Host %s, nothing spawned', async (_label, host) => {
    const { app, checkClaude } = setup()
    const res = await get(app, { ...OK_HEADERS, host })
    expect(res.status).toBe(403)
    expect((await res.json()).error.code).toBe('forbidden_host')
    expect(checkClaude).not.toHaveBeenCalled()
  })

  it('403 forbidden_host when the Host header is absent', async () => {
    const { app, checkClaude } = setup()
    const res = await get(app, { authorization: OK_HEADERS.authorization })
    expect(res.status).toBe(403)
    expect(checkClaude).not.toHaveBeenCalled()
  })

  it.each(['localhost:5199', '127.0.0.1:5199'])('accepts Host %s', async (host) => {
    const { app } = setup()
    expect((await get(app, { ...OK_HEADERS, host })).status).toBe(200)
  })

  it.each([
    ['http://evil.com'],
    ['http://localhost:5200'],
    ['https://localhost:5199'],
    ['null'],
  ])('403 forbidden_origin for Origin %s, nothing spawned', async (origin) => {
    const { app, checkClaude } = setup()
    const res = await get(app, { ...OK_HEADERS, origin })
    expect(res.status).toBe(403)
    expect((await res.json()).error.code).toBe('forbidden_origin')
    expect(checkClaude).not.toHaveBeenCalled()
  })

  it.each(['http://localhost:5199', 'http://127.0.0.1:5199'])('accepts Origin %s', async (origin) => {
    const { app } = setup()
    expect((await get(app, { ...OK_HEADERS, origin })).status).toBe(200)
  })

  it.each(['cross-site', 'same-site'])('403 forbidden_origin for Sec-Fetch-Site %s', async (site) => {
    const { app, checkClaude } = setup()
    const res = await get(app, { ...OK_HEADERS, 'sec-fetch-site': site })
    expect(res.status).toBe(403)
    expect((await res.json()).error.code).toBe('forbidden_origin')
    expect(checkClaude).not.toHaveBeenCalled()
  })

  it.each(['same-origin', 'none'])('accepts Sec-Fetch-Site %s', async (site) => {
    const { app } = setup()
    expect((await get(app, { ...OK_HEADERS, 'sec-fetch-site': site })).status).toBe(200)
  })

  it('checks Host before the bearer token (foreign Host without a token is 403, not 401)', async () => {
    const { app } = setup()
    expect((await get(app, { host: 'evil.com' })).status).toBe(403)
  })

  it('checks Origin before the bearer token', async () => {
    const { app } = setup()
    expect((await get(app, { host: 'localhost:5199', origin: 'http://evil.com' })).status).toBe(403)
  })
})

describe('bearer guard (PROM-AC42)', () => {
  it.each([
    ['missing header', undefined],
    ['empty header', ''],
    ['wrong token', 'Bearer nope'],
    ['malformed: no scheme', TOKEN],
    ['malformed: Basic', `Basic ${TOKEN}`],
    ['malformed: lowercase scheme', `bearer ${TOKEN}`],
    ['malformed: bare Bearer', 'Bearer'],
    ['malformed: Bearer + space only', 'Bearer '],
    ['malformed: charset outside token68', 'Bearer a bé!'],
    ['token with trailing char', `Bearer ${TOKEN}x`],
    ['token prefix', `Bearer ${TOKEN.slice(0, -1)}`],
  ])('401 unauthorized for %s, nothing spawned', async (_label, authorization) => {
    const { app, checkClaude } = setup()
    const headers: Record<string, string> = { host: 'localhost:5199' }
    if (authorization !== undefined) headers.authorization = authorization
    const res = await get(app, headers)
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body).toEqual({ error: { code: 'unauthorized', message: expect.any(String) } })
    expect(JSON.stringify(body)).not.toContain(TOKEN)
    expect(checkClaude).not.toHaveBeenCalled()
  })

  it('accepts the exact token', async () => {
    const { app, checkClaude } = setup()
    expect((await get(app, OK_HEADERS)).status).toBe(200)
    expect(checkClaude).toHaveBeenCalledTimes(1)
  })

  it('accepts a token containing characters outside the bearer-auth charset', async () => {
    const odd = 'tok:en with spaces and ü=='.padEnd(40, 'x')
    const app = createApp({ token: odd, allowed, checkClaude: async () => ({ available: false, version: null }) })
    const res = await app.request('/api/health', { headers: { host: 'localhost:5199', authorization: `Bearer ${odd}` } })
    expect(res.status).toBe(200)
  })
})

describe('content-type guard', () => {
  function postApp() {
    const handler = vi.fn((c) => c.json({ ok: true }))
    const app = new Hono()
    app.use('/api/*', ...guardChain({ token: TOKEN, allowed }))
    app.post('/api/echo', handler)
    app.get('/api/echo', handler)
    return { app, handler }
  }
  const post = (app: Hono, contentType?: string) =>
    app.request('/api/echo', {
      method: 'POST',
      headers: { ...OK_HEADERS, ...(contentType ? { 'content-type': contentType } : {}) },
      body: '{}',
    })

  it.each([undefined, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data'])(
    '415 for POST with Content-Type %s, handler not run',
    async (type) => {
      const { app, handler } = postApp()
      const res = await post(app, type)
      expect(res.status).toBe(415)
      expect((await res.json()).error.code).toBe('unsupported_media_type')
      expect(handler).not.toHaveBeenCalled()
    },
  )

  it.each(['application/json', 'application/json; charset=utf-8', 'Application/JSON'])(
    'accepts POST with Content-Type %s',
    async (type) => {
      const { app, handler } = postApp()
      expect((await post(app, type)).status).toBe(200)
      expect(handler).toHaveBeenCalledTimes(1)
    },
  )

  it('does not require a Content-Type on GET', async () => {
    const { app } = postApp()
    expect((await app.request('/api/echo', { headers: OK_HEADERS })).status).toBe(200)
  })

  it('runs the bearer check before the content-type check', async () => {
    const { app } = postApp()
    const res = await app.request('/api/echo', { method: 'POST', headers: { host: 'localhost:5199' }, body: 'x' })
    expect(res.status).toBe(401)
  })
})

describe('unknown routes', () => {
  it('guards run before the 404 (unauthenticated unknown /api path is 401)', async () => {
    const { app } = setup()
    expect((await app.request('/api/nope', { headers: { host: 'localhost:5199' } })).status).toBe(401)
  })

  it('authenticated unknown /api path is a JSON 404', async () => {
    const { app } = setup()
    const res = await app.request('/api/nope', { headers: OK_HEADERS })
    expect(res.status).toBe(404)
    expect((await res.json()).error.code).toBe('not_found')
  })
})

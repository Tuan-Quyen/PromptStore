import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BRIDGE_PROBE_TIMEOUT_MS,
  BRIDGE_STORAGE_KEY,
  clearBridgeConfig,
  connectBridge,
  defaultBridgeUrl,
  probeBridge,
  readBridgeConfig,
  saveBridgeConfig,
  validateBridgeInput,
} from './bridgeConfig'

const TOKEN = 'a1b2c3d4'.repeat(8)
const OTHER_TOKEN = 'f0e1d2c3'.repeat(8)
const URL1 = 'http://127.0.0.1:8787'
const config = { url: URL1, token: TOKEN }
const okHealth = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function stubFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(impl)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('validateBridgeInput', () => {
  it('uses the documented default address', () => {
    expect(defaultBridgeUrl()).toBe('http://127.0.0.1:8787')
  })

  it.each([
    ['127.0.0.1', 'http://127.0.0.1:8787'],
    ['localhost', 'http://localhost:8787'],
  ])('accepts %s with a port, strips a trailing slash and trims', (_name, url) => {
    expect(validateBridgeInput({ url: ` ${url}/ `, token: ` ${TOKEN} ` })).toEqual({
      ok: true,
      config: { url, token: TOKEN },
    })
  })

  it.each([
    ['not a url', 'garbage'],
    ['https', 'https://127.0.0.1:8787'],
    ['a remote host', 'http://example.com:8787'],
    ['no port', 'http://127.0.0.1'],
    ['a path', 'http://127.0.0.1:8787/api'],
    ['a query', 'http://127.0.0.1:8787?x=1'],
    ['credentials', 'http://user:pw@127.0.0.1:8787'],
    ['port 0', 'http://127.0.0.1:0'],
    ['empty', ''],
  ])('rejects %s as invalid_url', (_name, url) => {
    expect(validateBridgeInput({ url, token: TOKEN })).toEqual({ ok: false, field: 'url', code: 'invalid_url' })
  })

  it('rejects a token shorter than 32 characters', () => {
    expect(validateBridgeInput({ url: URL1, token: 'short' })).toEqual({
      ok: false,
      field: 'token',
      code: 'invalid_token',
    })
  })

  it('checks the URL before the token', () => {
    expect(validateBridgeInput({ url: 'garbage', token: '' })).toMatchObject({ field: 'url' })
  })
})

describe('stored pairing', () => {
  it('reads null when nothing is stored', () => {
    expect(readBridgeConfig()).toBeNull()
  })

  it('round-trips a saved pairing under promptstore.bridge', () => {
    saveBridgeConfig(config)
    expect(BRIDGE_STORAGE_KEY).toBe('promptstore.bridge')
    expect(JSON.parse(localStorage.getItem('promptstore.bridge') as string)).toEqual(config)
    expect(readBridgeConfig()).toEqual(config)
  })

  it.each([
    ['invalid JSON', 'not json'],
    ['wrong shape', JSON.stringify({ url: URL1 })],
    ['a stored url that fails validation', JSON.stringify({ url: 'https://evil.example', token: TOKEN })],
    ['a stored short token', JSON.stringify({ url: URL1, token: 'short' })],
  ])('treats %s as absent', (_name, raw) => {
    localStorage.setItem(BRIDGE_STORAGE_KEY, raw)
    expect(readBridgeConfig()).toBeNull()
  })

  it('clear removes it', () => {
    saveBridgeConfig(config)
    clearBridgeConfig()
    expect(localStorage.getItem(BRIDGE_STORAGE_KEY)).toBeNull()
    expect(readBridgeConfig()).toBeNull()
  })

  it('is invisible in the hosted build', () => {
    saveBridgeConfig(config)
    vi.stubGlobal('__BRIDGE_ENABLED__', false)
    expect(readBridgeConfig()).toBeNull()
  })
})

describe('probeBridge', () => {
  it('GETs <url>/api/health with the bearer and no credentials, and reports connected with the health', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    await expect(probeBridge(config)).resolves.toEqual({ status: 'connected', health: okHealth })
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(`${URL1}/api/health`)
    expect(init?.method).toBe('GET')
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`)
    expect(init?.credentials).toBe('omit')
  })

  it('reports claude missing as connected data', async () => {
    stubFetch(async () => json({ bridge: 'ok', claude: { available: false, version: null } }))
    await expect(probeBridge(config)).resolves.toMatchObject({ status: 'connected' })
  })

  it('401 -> unauthorized, 403 -> forbidden', async () => {
    stubFetch(async () => json({ error: { code: 'unauthorized', message: 'x' } }, 401))
    await expect(probeBridge(config)).resolves.toEqual({ status: 'unauthorized' })
    stubFetch(async () => new Response(null, { status: 403 }))
    await expect(probeBridge(config)).resolves.toEqual({ status: 'forbidden' })
  })

  it('a network or CORS TypeError -> unreachable', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(probeBridge(config)).resolves.toEqual({ status: 'unreachable' })
  })

  it.each([
    ['a 500', () => new Response('boom', { status: 500 })],
    ['a 404', () => new Response(null, { status: 404 })],
    ['a 200 that is not a bridge (HTML)', () => new Response('<html></html>', { status: 200 })],
    ['a 200 with another JSON shape', () => json({ hello: 'world' })],
  ])('%s -> unexpected', async (_name, make) => {
    stubFetch(async () => make())
    const result = await probeBridge(config)
    expect(result.status).toBe('unexpected')
  })

  it('times out after 10 s', async () => {
    vi.useFakeTimers()
    stubFetch(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    const pending = probeBridge(config)
    await vi.advanceTimersByTimeAsync(BRIDGE_PROBE_TIMEOUT_MS)
    await expect(pending).resolves.toEqual({ status: 'timeout' })
  })

  it('a caller abort rejects instead of reporting a failure', async () => {
    stubFetch(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    const controller = new AbortController()
    const pending = probeBridge(config, controller.signal)
    controller.abort()
    await expect(pending).rejects.toBeDefined()
  })

  it('never puts the token in the URL', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    await probeBridge(config)
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain(TOKEN)
  })
})

describe('connectBridge', () => {
  it('validates, probes, saves, and returns the config', async () => {
    stubFetch(async () => json(okHealth))
    await expect(connectBridge({ url: `${URL1}/`, token: ` ${TOKEN} ` })).resolves.toEqual({ ok: true, config })
    expect(readBridgeConfig()).toEqual(config)
  })

  it('a validation failure makes no request and saves nothing', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    await expect(connectBridge({ url: 'garbage', token: TOKEN })).resolves.toEqual({
      ok: false,
      kind: 'validation',
      field: 'url',
      code: 'invalid_url',
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(readBridgeConfig()).toBeNull()
  })

  it.each(['unauthorized', 'forbidden', 'unreachable'] as const)('a %s probe saves nothing', async (status) => {
    const reply = {
      unauthorized: () => new Response(null, { status: 401 }),
      forbidden: () => new Response(null, { status: 403 }),
      unreachable: () => Promise.reject(new TypeError('Failed to fetch')),
    }[status]
    stubFetch(async () => reply())
    await expect(connectBridge({ url: URL1, token: TOKEN })).resolves.toMatchObject({ ok: false, kind: 'probe', status })
    expect(readBridgeConfig()).toBeNull()
  })

  it('a failed reconnect keeps the stored pairing live', async () => {
    saveBridgeConfig(config)
    stubFetch(async () => new Response(null, { status: 401 }))
    await connectBridge({ url: 'http://localhost:9999', token: OTHER_TOKEN })
    expect(readBridgeConfig()).toEqual(config)
  })

  it('a blank token on reconnect keeps the stored token for the same address', async () => {
    saveBridgeConfig(config)
    const fetchMock = stubFetch(async () => json(okHealth))
    await expect(connectBridge({ url: `${URL1}/`, token: '  ' })).resolves.toEqual({ ok: true, config })
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`)
    expect(readBridgeConfig()).toEqual(config)
  })

  it.each(['http://localhost:9000', 'http://localhost:8787', 'http://127.0.0.1:8788'])(
    'a blank token with a changed address (%s) is invalid_token, sends nothing and keeps the pairing',
    async (url) => {
      saveBridgeConfig(config)
      const fetchMock = stubFetch(async () => json(okHealth))
      await expect(connectBridge({ url, token: ' ' })).resolves.toMatchObject({
        ok: false,
        kind: 'validation',
        field: 'token',
        code: 'invalid_token',
      })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(readBridgeConfig()).toEqual(config)
    },
  )

  it('a blank token with nothing stored is invalid_token and makes no request', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    await expect(connectBridge({ url: URL1, token: '' })).resolves.toMatchObject({
      ok: false,
      kind: 'validation',
      field: 'token',
      code: 'invalid_token',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('a typed token replaces the stored one', async () => {
    saveBridgeConfig(config)
    stubFetch(async () => json(okHealth))
    await connectBridge({ url: URL1, token: OTHER_TOKEN })
    expect(readBridgeConfig()).toEqual({ url: URL1, token: OTHER_TOKEN })
  })

  it('does not log the token', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
    stubFetch(async () => new Response(null, { status: 401 }))
    await connectBridge({ url: URL1, token: TOKEN })
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(TOKEN)
    vi.restoreAllMocks()
  })
})

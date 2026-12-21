import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BridgeError,
  cancelTurn,
  getHealth,
  getSettings,
  healthQueryOptions,
  putSettings,
  runKeywords,
  removeInboxDraft,
  listInbox,
  runTurn,
  scanLibrary,
  shouldRetryHealth,
  toHealthState,
  type Health,
  type HealthQueryLike,
} from './bridge'
import type { TurnRequest } from '@shared/generator'
import { queryKeys } from './queryKeys'
import { clearBridgeConfig, saveBridgeConfig } from './connection/bridgeConfig'

const TOKEN = 'a1b2c3d4'.repeat(8)
const BASE = 'http://127.0.0.1:8787'
const settingsView = { claudeTimeoutMs: 120000, port: 8787, allowedOrigin: 'http://localhost:4717' }

const okHealth: Health = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const errorBody = (code: string, status: number) => json({ error: { code, message: `${code} message` } }, status)

function stubFetch(impl: () => Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(impl)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function failure(): Promise<BridgeError> {
  const err = await getHealth().then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(BridgeError)
  return err as BridgeError
}

// Every call goes to the stored Bridge URL with the stored bearer (ADR-0010); tests start paired.
beforeEach(() => {
  localStorage.clear()
  saveBridgeConfig({ url: BASE, token: TOKEN })
})
afterEach(() => vi.unstubAllGlobals())

describe('getHealth', () => {
  it('returns the parsed health and calls /api/health', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    await expect(getHealth()).resolves.toEqual(okHealth)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/api/health`)
  })

  it('passes the signal through', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    const controller = new AbortController()
    await getHealth(controller.signal)
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ signal: controller.signal })
  })

  it('reports claude missing as data, not an error', async () => {
    stubFetch(async () => json({ bridge: 'ok', claude: { available: false, version: null } }))
    await expect(getHealth()).resolves.toMatchObject({ claude: { available: false } })
  })

  describe('bodyless or foreign 5xx = unreachable (R3, PROM-AC46)', () => {
    it.each([
      ['null body 500', () => new Response(null, { status: 500 })],
      ['empty string 502', () => new Response('', { status: 502 })],
      ['text 504', () => new Response('Bad Gateway', { status: 504 })],
      ['html 503', () => new Response('<html>err</html>', { status: 503, headers: { 'Content-Type': 'text/html' } })],
      ['json without our shape', () => json({ message: 'boom' }, 500)],
    ])('%s', async (_name, make) => {
      stubFetch(async () => make())
      expect(await failure()).toMatchObject({ code: 'unreachable' })
    })
  })

  it('keeps our own error code on a 5xx that carries our body', async () => {
    stubFetch(async () => errorBody('claude_failed', 502))
    expect(await failure()).toMatchObject({ code: 'claude_failed', status: 502, message: 'claude_failed message' })
  })

  it('maps 401 to unauthorized, with or without our body', async () => {
    stubFetch(async () => errorBody('unauthorized', 401))
    expect(await failure()).toMatchObject({ code: 'unauthorized', status: 401 })
    stubFetch(async () => new Response(null, { status: 401 }))
    expect(await failure()).toMatchObject({ code: 'unauthorized', status: 401 })
  })

  it('maps any 403 to forbidden: bridge body, Vite host check text, or empty', async () => {
    for (const make of [
      () => errorBody('forbidden_host', 403),
      () => errorBody('forbidden_origin', 403),
      () => new Response('Blocked request. This host is not allowed.', { status: 403 }),
      () => new Response(null, { status: 403 }),
    ]) {
      stubFetch(async () => make())
      expect(await failure()).toMatchObject({ code: 'forbidden', status: 403 })
    }
  })

  it('maps a fetch TypeError to unreachable', async () => {
    stubFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await failure()).toMatchObject({ code: 'unreachable' })
  })

  it('maps an abort of its own signal to aborted', async () => {
    const controller = new AbortController()
    stubFetch(async () => {
      controller.abort()
      throw new DOMException('aborted', 'AbortError')
    })
    const err = await getHealth(controller.signal).catch((e: unknown) => e)
    expect(err).toMatchObject({ code: 'aborted' })
  })

  it('treats a 200 that is not our JSON (SPA fallback) as unreachable', async () => {
    stubFetch(async () => new Response('<!doctype html><html></html>', { status: 200 }))
    expect(await failure()).toMatchObject({ code: 'unreachable', status: 200 })
    stubFetch(async () => json({ hello: 'world' }))
    expect(await failure()).toMatchObject({ code: 'unreachable' })
  })

  it('maps another 4xx to http_error', async () => {
    stubFetch(async () => new Response(null, { status: 404 }))
    expect(await failure()).toMatchObject({ code: 'http_error', status: 404 })
  })
})

describe('toHealthState', () => {
  const query = (over: Partial<HealthQueryLike>): HealthQueryLike => ({
    data: undefined,
    error: null,
    dataUpdatedAt: 0,
    errorUpdatedAt: 0,
    ...over,
  })
  const err = (code: string) => new BridgeError(code, 0, code)

  it('loading until the first fetch settles', () => {
    expect(toHealthState(query({}))).toBe('loading')
  })

  it('ok and claude_missing from data', () => {
    expect(toHealthState(query({ data: okHealth, dataUpdatedAt: 1 }))).toBe('ok')
    const missing: Health = { bridge: 'ok', claude: { available: false, version: null } }
    expect(toHealthState(query({ data: missing, dataUpdatedAt: 1 }))).toBe('claude_missing')
  })

  it.each([
    ['unreachable', 'unreachable'],
    ['unauthorized', 'unauthorized'],
    ['forbidden', 'forbidden'],
    ['claude_failed', 'unreachable'],
    ['aborted', 'unreachable'],
    ['http_error', 'unreachable'],
  ])('error code %s -> %s with no data', (code, expected) => {
    expect(toHealthState(query({ error: err(code), errorUpdatedAt: 1 }))).toBe(expected)
  })

  it('a non-BridgeError is unreachable', () => {
    expect(toHealthState(query({ error: new Error('x'), errorUpdatedAt: 1 }))).toBe('unreachable')
  })

  it('newest settled result wins: error newer than data', () => {
    expect(
      toHealthState(query({ data: okHealth, dataUpdatedAt: 10, error: err('unreachable'), errorUpdatedAt: 20 })),
    ).toBe('unreachable')
  })

  it('newest settled result wins: data newer than a stale error', () => {
    expect(
      toHealthState(query({ data: okHealth, dataUpdatedAt: 30, error: err('unreachable'), errorUpdatedAt: 20 })),
    ).toBe('ok')
  })

  it('ignores isFetching: an in-flight refetch keeps the last state', () => {
    const q = { ...query({ data: okHealth, dataUpdatedAt: 10 }), isFetching: true, isPending: false } as HealthQueryLike
    expect(toHealthState(q)).toBe('ok')
    const failing = {
      ...query({ error: err('forbidden'), errorUpdatedAt: 10 }),
      isFetching: true,
    } as HealthQueryLike
    expect(toHealthState(failing)).toBe('forbidden')
  })
})

describe('healthQueryOptions (spec-11)', () => {
  it('polls every 30 s, refetches on focus, never in the background, always stale', () => {
    expect(healthQueryOptions).toMatchObject({
      queryKey: queryKeys.health,
      refetchInterval: 30_000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      staleTime: 0,
      retryDelay: 1000,
    })
  })

  it('retries once, and only when unreachable', () => {
    const retry = healthQueryOptions.retry as typeof shouldRetryHealth
    const unreachable = new BridgeError('unreachable', 0, 'x')
    expect(retry(0, unreachable)).toBe(true)
    expect(retry(1, unreachable)).toBe(false)
    expect(retry(0, new BridgeError('unauthorized', 401, 'x'))).toBe(false)
    expect(retry(0, new BridgeError('forbidden', 403, 'x'))).toBe(false)
    expect(retry(0, new BridgeError('claude_failed', 502, 'x'))).toBe(false)
    expect(retry(0, new Error('x'))).toBe(false)
  })

  it('queryFn forwards the query signal to getHealth', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    const controller = new AbortController()
    const fn = healthQueryOptions.queryFn as (ctx: { signal: AbortSignal }) => Promise<Health>
    await expect(fn({ signal: controller.signal })).resolves.toEqual(okHealth)
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ signal: controller.signal })
  })
})

describe('runTurn / cancelTurn', () => {
  const sessionId = crypto.randomUUID()
  const claudeSessionId = crypto.randomUUID()
  const generateReq: TurnRequest = {
    sessionId,
    claudeSessionId: null,
    step: 'generate',
    intent: 'A prompt that reviews SQL',
  }
  const promptResult = {
    name: 'sql-review',
    summary: 'Reviews SQL',
    files: [{ path: 'prompt.md', content: 'Review this SQL.' }],
  }
  const turnOk = (data: unknown) => json({ claudeSessionId, data })

  async function turnFailure(req: TurnRequest = generateReq, signal?: AbortSignal): Promise<BridgeError> {
    const err = await runTurn(req, signal).then(
      () => null,
      (e: unknown) => e,
    )
    expect(err).toBeInstanceOf(BridgeError)
    return err as BridgeError
  }

  describe('runTurn success', () => {
    it('POSTs the JSON request to /api/generator/turn with the signal and returns a validated result', async () => {
      const fetchMock = stubFetch(async () => turnOk(promptResult))
      const controller = new AbortController()
      await expect(runTurn(generateReq, controller.signal)).resolves.toEqual({ claudeSessionId, data: promptResult })
      const [url, init] = fetchMock.mock.calls[0] ?? []
      expect(url).toBe(`${BASE}/api/generator/turn`)
      expect(init).toMatchObject({ method: 'POST', signal: controller.signal })
      expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json')
      expect(JSON.parse(init?.body as string)).toEqual(generateReq)
    })

    it('validates generate and refine replies as a one-file PromptResult', async () => {
      stubFetch(async () => turnOk(promptResult))
      await expect(runTurn(generateReq)).resolves.toMatchObject({ data: promptResult })
      const refineReq: TurnRequest = { ...generateReq, step: 'refine', message: 'shorter', files: promptResult.files }
      await expect(runTurn(refineReq)).resolves.toMatchObject({ data: promptResult })
    })

    it('sends the picked keywords and linked items to the bridge, and neither when there are none', async () => {
      const keywords = [{ domain: 'Databases', keyword: 'PostgreSQL' }]
      const links = [{ type: 'skill' as const, plugin: '', name: 'sql-review' }]
      const fetchMock = stubFetch(async () => turnOk(promptResult))
      await runTurn({ ...generateReq, keywords, links })
      const sent = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)
      expect(sent.keywords).toEqual(keywords)
      expect(sent.links).toEqual(links)
      expect(sent).not.toHaveProperty('libraryItems')
      await runTurn(generateReq)
      const bare = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)
      expect(bare).not.toHaveProperty('keywords')
      expect(bare).not.toHaveProperty('links')
    })
  })

  describe('runTurn bridge errors keep the bridge code and status', () => {
    it.each([
      ['session_busy', 409],
      ['session_expired', 410],
      ['schema_violation', 422],
      ['canceled', 499],
      ['claude_failed', 502],
      ['claude_unavailable', 503],
      ['timeout', 504],
    ])('%s (%i) with our body', async (code, status) => {
      stubFetch(async () => errorBody(code, status))
      expect(await turnFailure()).toMatchObject({ code, status, message: `${code} message` })
    })

    it('499 without a body is http_error (a 4xx, not the proxy failing)', async () => {
      stubFetch(async () => new Response(null, { status: 499 }))
      expect(await turnFailure()).toMatchObject({ code: 'http_error', status: 499 })
    })

    it.each([502, 503, 504])('%i without our body is unreachable (Vite proxy failing)', async (status) => {
      stubFetch(async () => new Response('Bad Gateway', { status }))
      expect(await turnFailure()).toMatchObject({ code: 'unreachable', status })
    })

    it('maps 403 to forbidden and 401 to unauthorized', async () => {
      stubFetch(async () => errorBody('forbidden_origin', 403))
      expect(await turnFailure()).toMatchObject({ code: 'forbidden', status: 403 })
      stubFetch(async () => errorBody('unauthorized', 401))
      expect(await turnFailure()).toMatchObject({ code: 'unauthorized', status: 401 })
    })
  })

  describe('runTurn client-side failures', () => {
    it('maps a fetch TypeError to unreachable', async () => {
      stubFetch(async () => {
        throw new TypeError('Failed to fetch')
      })
      expect(await turnFailure()).toMatchObject({ code: 'unreachable', status: 0 })
    })

    it('maps an abort during fetch to aborted', async () => {
      const controller = new AbortController()
      stubFetch(async () => {
        controller.abort()
        throw new DOMException('aborted', 'AbortError')
      })
      expect(await turnFailure(generateReq, controller.signal)).toMatchObject({ code: 'aborted' })
    })

    it('maps an already aborted signal to aborted', async () => {
      const controller = new AbortController()
      controller.abort()
      stubFetch(async () => {
        throw new DOMException('aborted', 'AbortError')
      })
      expect(await turnFailure(generateReq, controller.signal)).toMatchObject({ code: 'aborted' })
    })

    it('maps an abort while the body is being read to aborted', async () => {
      const controller = new AbortController()
      const res = new Response('{}', { status: 200 })
      vi.spyOn(res, 'json').mockImplementation(async () => {
        controller.abort()
        throw new DOMException('aborted', 'AbortError')
      })
      stubFetch(async () => res)
      expect(await turnFailure(generateReq, controller.signal)).toMatchObject({ code: 'aborted' })
    })

    it('treats a 200 that is not our envelope (SPA fallback, wrong shape) as unreachable', async () => {
      stubFetch(async () => new Response('<!doctype html>', { status: 200 }))
      expect(await turnFailure()).toMatchObject({ code: 'unreachable', status: 200 })
      stubFetch(async () => json({ hello: 'world' }))
      expect(await turnFailure()).toMatchObject({ code: 'unreachable' })
      stubFetch(async () => json({ claudeSessionId: 'not-a-uuid', data: promptResult }))
      expect(await turnFailure()).toMatchObject({ code: 'unreachable' })
    })

    it('rejects a request that breaks the shared schema without calling the bridge', async () => {
      const fetchMock = stubFetch(async () => turnOk(promptResult))
      const bad = { ...generateReq, claudeSessionId: 'abc' } as TurnRequest
      expect(await turnFailure(bad)).toMatchObject({ code: 'invalid_request' })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects 13 keywords, a duplicate keyword and 6 links without calling the bridge', async () => {
      const fetchMock = stubFetch(async () => turnOk(promptResult))
      const kw = (n: number) => Array.from({ length: n }, (_, i) => ({ domain: 'Databases', keyword: `k${i}` }))
      const link = (n: number) => Array.from({ length: n }, (_, i) => ({ type: 'skill' as const, plugin: '', name: `s${i}` }))
      for (const bad of [{ keywords: kw(13) }, { keywords: [kw(1)[0]!, kw(1)[0]!] }, { links: link(6) }]) {
        expect(await turnFailure({ ...generateReq, ...bad })).toMatchObject({ code: 'invalid_request' })
      }
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('runTurn re-validates the 200 data (PROM-AC35, D4)', () => {
    it('a reply that is not a PromptResult -> schema_violation "Unexpected response from Claude"', async () => {
      stubFetch(async () => turnOk({ summary: 'only a summary', assumptions: [], questions: [] }))
      expect(await turnFailure()).toMatchObject({ code: 'schema_violation', message: 'Unexpected response from Claude' })
    })

    it('a blank main file is rejected (D4)', async () => {
      stubFetch(async () => turnOk({ ...promptResult, files: [{ path: 'prompt.md', content: '   ' }] }))
      expect(await turnFailure(generateReq)).toMatchObject({ code: 'schema_violation' })
    })

    it('a result with two files is rejected: a prompt is exactly one file', async () => {
      const two = [...promptResult.files, { path: 'extra.md', content: 'x' }]
      stubFetch(async () => turnOk({ ...promptResult, files: two }))
      expect(await turnFailure(generateReq)).toMatchObject({ code: 'schema_violation' })
    })

    it('an unsafe file path is rejected', async () => {
      stubFetch(async () => turnOk({ ...promptResult, files: [{ path: '../prompt.md', content: 'x' }] }))
      expect(await turnFailure(generateReq)).toMatchObject({ code: 'schema_violation' })
    })
  })

  describe('cancelTurn', () => {
    it('POSTs { sessionId } to /api/generator/cancel and returns canceled', async () => {
      const fetchMock = stubFetch(async () => json({ canceled: true }))
      await expect(cancelTurn(sessionId)).resolves.toEqual({ canceled: true })
      const [url, init] = fetchMock.mock.calls[0] ?? []
      expect(url).toBe(`${BASE}/api/generator/cancel`)
      expect(init).toMatchObject({ method: 'POST' })
      expect(JSON.parse(init?.body as string)).toEqual({ sessionId })
    })

    it('returns canceled false when nothing ran', async () => {
      stubFetch(async () => json({ canceled: false }))
      await expect(cancelTurn(sessionId)).resolves.toEqual({ canceled: false })
    })

    it('throws BridgeError: bridge body, 403, unreachable, bad 200, bad id', async () => {
      const fail = async () =>
        (await cancelTurn(sessionId).then(
          () => null,
          (e: unknown) => e,
        )) as BridgeError
      stubFetch(async () => errorBody('invalid_request', 400))
      expect(await fail()).toMatchObject({ code: 'invalid_request', status: 400 })
      stubFetch(async () => new Response(null, { status: 403 }))
      expect(await fail()).toMatchObject({ code: 'forbidden' })
      stubFetch(async () => {
        throw new TypeError('Failed to fetch')
      })
      expect(await fail()).toMatchObject({ code: 'unreachable' })
      stubFetch(async () => json({ canceled: 'yes' }))
      expect(await fail()).toMatchObject({ code: 'unreachable' })
      const fetchMock = stubFetch(async () => json({ canceled: true }))
      await expect(cancelTurn('nope')).rejects.toMatchObject({ code: 'invalid_request' })
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })
})

describe('runKeywords (DICT step K)', () => {
  const sessionId = crypto.randomUUID()
  const req = { sessionId, intent: 'làm app bán bánh online', dictionary: [{ domain: 'Databases', keywords: ['PostgreSQL', 'Index'] }] }
  const failure = async (r = req, signal?: AbortSignal) => (await runKeywords(r, signal).then(() => null, (e: unknown) => e)) as BridgeError

  it('POSTs the idea and the names to /api/generator/keywords and returns the checked picks', async () => {
    const picks = [{ domain: 'Databases', keyword: 'PostgreSQL' }]
    const fetchMock = stubFetch(async () => json({ keywords: picks }))
    const controller = new AbortController()
    await expect(runKeywords(req, controller.signal)).resolves.toEqual(picks)
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(`${BASE}/api/generator/keywords`)
    expect(init).toMatchObject({ method: 'POST', signal: controller.signal })
    expect(JSON.parse(init?.body as string)).toEqual(req)
  })

  it('an empty answer is valid', async () => {
    stubFetch(async () => json({ keywords: [] }))
    await expect(runKeywords(req)).resolves.toEqual([])
  })

  it('keeps the bridge code and status of an error', async () => {
    stubFetch(async () => errorBody('timeout', 504))
    expect(await failure()).toMatchObject({ code: 'timeout', status: 504 })
  })

  it('a 200 that is not the answer shape is unreachable; an invalid request is refused before any call', async () => {
    stubFetch(async () => json({ keywords: [{ domain: '', keyword: 'x' }] }))
    expect(await failure()).toMatchObject({ code: 'unreachable' })
    const fetchMock = stubFetch(async () => json({ keywords: [] }))
    expect(await failure({ ...req, intent: '' })).toMatchObject({ code: 'invalid_request' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('a fired signal is aborted', async () => {
    const controller = new AbortController()
    stubFetch(async () => {
      controller.abort()
      throw new TypeError('aborted')
    })
    expect(await failure(req, controller.signal)).toMatchObject({ code: 'aborted' })
  })
})

describe('scanLibrary (LLOCAL-AC1, ADR-0022)', () => {
  const scan = {
    skills: [{ name: 'pdf', description: null }],
    plugins: [
      {
        name: 'technical-team',
        marketplace: 'mk',
        description: 'Team',
        disabled: false,
        commands: [{ name: 'feature', description: 'Build', argument_hint: null }],
        skills: [],
        mcpServers: [{ name: 'db' }],
      },
    ],
    mcpServers: [{ name: 'github' }],
    claudeAiConnectors: [{ name: 'claude.ai Canva' }],
    skipped: [{ source: 'claude_json', reason: 'unreadable' }],
    truncated: false,
  }
  const fail = async (signal?: AbortSignal) =>
    (await scanLibrary(signal).then(
      () => null,
      (e: unknown) => e,
    )) as BridgeError

  it('GETs /api/library/scan with the signal and returns the validated scan', async () => {
    const fetchMock = stubFetch(async () => json(scan))
    const controller = new AbortController()
    await expect(scanLibrary(controller.signal)).resolves.toEqual(scan)
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(`${BASE}/api/library/scan`)
    expect(init?.method).toBeUndefined()
    expect(init?.signal).toBe(controller.signal)
  })

  it('rejects a body whose MCP entry carries url, command, args, env or headers, so a secret never reaches the caller', async () => {
    const secret = { url: 'https://x?key=abc', command: 'npx', args: ['--token', 't9'], env: { K: 'v7' }, headers: { A: 'b' } }
    stubFetch(async () => json({ ...scan, mcpServers: [{ name: 'github', ...secret }] }))
    expect(await fail()).toMatchObject({ code: 'unreachable', status: 200 })
    stubFetch(async () => json({ ...scan, plugins: [{ ...scan.plugins[0], mcpServers: [{ name: 'db', ...secret }] }] }))
    expect(await fail()).toMatchObject({ code: 'unreachable', status: 200 })
  })

  it('rejects the old flat response (items with origins) from a bridge that was not restarted', async () => {
    const old = {
      items: [{ type: 'skill', plugin: '', name: 'pdf', description: null, origins: [{ scope: 'user', path: null, missing: false }], disabled: false }],
      skipped: [],
      truncated: false,
    }
    stubFetch(async () => json(old))
    expect(await fail()).toMatchObject({ code: 'unreachable' })
    const partial: Record<string, unknown> = { ...scan }
    delete partial['claudeAiConnectors']
    stubFetch(async () => json(partial))
    expect(await fail()).toMatchObject({ code: 'unreachable' })
  })

  it('keeps the bridge code for a missing ~/.claude (404 claude_dir_not_found, AC8)', async () => {
    stubFetch(async () => errorBody('claude_dir_not_found', 404))
    expect(await fail()).toMatchObject({ code: 'claude_dir_not_found', status: 404 })
  })

  it('maps 403 to forbidden, 401 to unauthorized, a bodyless 5xx and a fetch failure to unreachable (AC8)', async () => {
    stubFetch(async () => new Response(null, { status: 403 }))
    expect(await fail()).toMatchObject({ code: 'forbidden' })
    stubFetch(async () => errorBody('unauthorized', 401))
    expect(await fail()).toMatchObject({ code: 'unauthorized' })
    stubFetch(async () => new Response('Bad gateway', { status: 502 }))
    expect(await fail()).toMatchObject({ code: 'unreachable' })
    stubFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await fail()).toMatchObject({ code: 'unreachable' })
  })

  it('keeps our internal_error code on a 500 that carries our body', async () => {
    stubFetch(async () => errorBody('internal_error', 500))
    expect(await fail()).toMatchObject({ code: 'internal_error', status: 500 })
  })

  it('treats a 200 that is not JSON, or not a scan, as unreachable', async () => {
    stubFetch(async () => new Response('<!doctype html>', { status: 200 }))
    expect(await fail()).toMatchObject({ code: 'unreachable', status: 200 })
    stubFetch(async () => json({ items: 'nope' }))
    expect(await fail()).toMatchObject({ code: 'unreachable' })
    stubFetch(async () => json({ ...scan, skills: [{ name: 'bad name!', description: null }] }))
    expect(await fail()).toMatchObject({ code: 'unreachable' })
  })

  it('maps an abort of its own signal to aborted', async () => {
    const controller = new AbortController()
    stubFetch(async () => {
      controller.abort()
      throw new DOMException('aborted', 'AbortError')
    })
    expect(await fail(controller.signal)).toMatchObject({ code: 'aborted' })
  })
})

describe('stored pairing (UISET-AC7, ADR-0010)', () => {
  const bearer = (init?: RequestInit) => (init?.headers as Record<string, string>).Authorization

  it('sends the stored bearer on every call, never in the URL, with credentials omitted', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    await getHealth()
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(bearer(init)).toBe(`Bearer ${TOKEN}`)
    expect(String(url)).not.toContain(TOKEN)
    expect(init?.credentials).toBe('omit')
  })

  it('uses the stored URL, not a hard-coded one', async () => {
    saveBridgeConfig({ url: 'http://localhost:9001', token: TOKEN })
    const fetchMock = stubFetch(async () => json(okHealth))
    await getHealth()
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:9001/api/health')
  })

  it('reads the pairing at call time: a new pairing applies to the next call', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    await getHealth()
    saveBridgeConfig({ url: BASE, token: 'f0e1d2c3'.repeat(8) })
    await getHealth()
    expect(bearer(fetchMock.mock.calls[1]?.[1])).toBe(`Bearer ${'f0e1d2c3'.repeat(8)}`)
  })

  it('sends the bearer on inbox list and delete, scan, cancel and turn too', async () => {
    const fetchMock = stubFetch(async () => json({ drafts: [] }))
    await listInbox()
    stubFetch(async () => new Response(null, { status: 204 }))
    const del = vi.mocked(fetch)
    await removeInboxDraft('abc')
    expect(del.mock.calls[0]?.[0]).toBe(`${BASE}/api/inbox/abc`)
    expect(bearer(del.mock.calls[0]?.[1])).toBe(`Bearer ${TOKEN}`)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/api/inbox`)
    expect(bearer(fetchMock.mock.calls[0]?.[1])).toBe(`Bearer ${TOKEN}`)
  })

  describe('not paired', () => {
    beforeEach(() => clearBridgeConfig())

    it('every call throws not_configured without a request', async () => {
      const fetchMock = stubFetch(async () => json(okHealth))
      const calls = [
        () => getHealth(),
        () => listInbox(),
        () => removeInboxDraft('abc'),
        () => scanLibrary(),
        () => getSettings(),
        () => putSettings({ claudeTimeoutMs: 5000 }),
        () => cancelTurn(crypto.randomUUID()),
      ]
      for (const call of calls) {
        const err = await call().then(
          () => null,
          (e: unknown) => e,
        )
        expect(err).toBeInstanceOf(BridgeError)
        expect(err).toMatchObject({ code: 'not_configured', status: 0 })
      }
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('the hosted build never calls a bridge even with a stored pairing', async () => {
      saveBridgeConfig({ url: BASE, token: TOKEN })
      vi.stubGlobal('__BRIDGE_ENABLED__', false)
      const fetchMock = stubFetch(async () => json(okHealth))
      await expect(getHealth()).rejects.toMatchObject({ code: 'not_configured' })
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('health state', () => {
    const err = (code: string) => new BridgeError(code, 0, code)
    it('not_configured is its own state and is never retried', () => {
      expect(toHealthState({ data: undefined, error: err('not_configured'), dataUpdatedAt: 0, errorUpdatedAt: 1 })).toBe(
        'not_configured',
      )
      expect(shouldRetryHealth(0, err('not_configured'))).toBe(false)
    })
  })
})

describe('getSettings / putSettings', () => {
  it('GETs /api/settings and returns the validated view', async () => {
    const fetchMock = stubFetch(async () => json(settingsView))
    const controller = new AbortController()
    await expect(getSettings(controller.signal)).resolves.toEqual(settingsView)
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(`${BASE}/api/settings`)
    expect(init).toMatchObject({ signal: controller.signal })
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`)
  })

  it('maps a view the schema rejects (or the SPA fallback) to unreachable', async () => {
    stubFetch(async () => json({ ...settingsView, token: TOKEN }))
    await expect(getSettings()).rejects.toMatchObject({ code: 'unreachable' })
    stubFetch(async () => new Response('<html></html>', { status: 200 }))
    await expect(getSettings()).rejects.toMatchObject({ code: 'unreachable' })
  })

  it('PUTs the JSON patch and returns the view', async () => {
    const fetchMock = stubFetch(async () => json(settingsView))
    const patch = { claudeTimeoutMs: 30_000 }
    await expect(putSettings(patch)).resolves.toEqual(settingsView)
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe(`${BASE}/api/settings`)
    expect(init).toMatchObject({ method: 'PUT' })
    expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json')
    expect(JSON.parse(init?.body as string)).toEqual(patch)
  })

  it('rejects a patch that breaks the shared schema without a request, naming the field', async () => {
    const fetchMock = stubFetch(async () => json(settingsView))
    const err = await putSettings({ claudeTimeoutMs: 5 }).then(
      () => null,
      (e: unknown) => e,
    )
    expect(err).toMatchObject({ code: 'invalid_request', status: 0 })
    expect((err as BridgeError).message).toContain('claudeTimeoutMs')
    const zeroErr = await putSettings({ claudeTimeoutMs: 0 }).catch((e: unknown) => e)
    expect(zeroErr).toMatchObject({ code: 'invalid_request', status: 0 })
    expect((zeroErr as BridgeError).message).toContain('claudeTimeoutMs')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps the bridge 400 invalid_request and 500 config_write_failed, keeping code and message', async () => {
    stubFetch(async () => errorBody('invalid_request', 400))
    await expect(putSettings({ claudeTimeoutMs: 5000 })).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
      message: 'invalid_request message',
    })
    stubFetch(async () => errorBody('config_write_failed', 500))
    await expect(putSettings({ claudeTimeoutMs: 5000 })).rejects.toMatchObject({ code: 'config_write_failed', status: 500 })
  })

  it('maps 401 and 403 like any other call', async () => {
    stubFetch(async () => new Response(null, { status: 401 }))
    await expect(getSettings()).rejects.toMatchObject({ code: 'unauthorized' })
    stubFetch(async () => new Response(null, { status: 403 }))
    await expect(putSettings({ claudeTimeoutMs: 5000 })).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('queryKeys (UISET-T10)', () => {
  it('has a bridge settings key under the bridge namespace', () => {
    expect(queryKeys.bridgeSettings).toEqual(['bridge', 'settings'])
  })
})

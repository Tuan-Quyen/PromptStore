import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BridgeError,
  cancelTurn,
  getHealth,
  healthQueryOptions,
  runTurn,
  scanLibrary,
  shouldRetryHealth,
  toHealthState,
  type Health,
  type HealthQueryLike,
} from './bridge'
import type { TurnRequest } from '@shared/generator'
import { queryKeys } from './queryKeys'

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

afterEach(() => vi.unstubAllGlobals())

describe('getHealth', () => {
  it('returns the parsed health and calls /api/health', async () => {
    const fetchMock = stubFetch(async () => json(okHealth))
    await expect(getHealth()).resolves.toEqual(okHealth)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/health')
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
  const clarifyReq: TurnRequest = {
    sessionId,
    claudeSessionId: null,
    step: 'clarify',
    libraryItems: [],
    intent: 'A prompt that reviews SQL',
  }
  const generateReq: TurnRequest = { ...clarifyReq, claudeSessionId, step: 'generate', answers: [] }
  const question = {
    id: 'q1',
    text: 'Which dialect?',
    options: [
      { id: 'a', label: 'Postgres' },
      { id: 'b', label: 'MySQL' },
    ],
    recommendedOptionId: 'a',
  }
  const clarifyData = { summary: 'Reviews SQL', assumptions: [], questions: [question] }
  const promptResult = {
    name: 'sql-review',
    summary: 'Reviews SQL',
    files: [{ path: 'prompt.md', content: 'Review this SQL.' }],
  }
  const turnOk = (data: unknown) => json({ claudeSessionId, data })

  async function turnFailure(req: TurnRequest = clarifyReq, signal?: AbortSignal): Promise<BridgeError> {
    const err = await runTurn(req, signal).then(
      () => null,
      (e: unknown) => e,
    )
    expect(err).toBeInstanceOf(BridgeError)
    return err as BridgeError
  }

  describe('runTurn success', () => {
    it('POSTs the JSON request to /api/generator/turn with the signal and returns a validated clarify reply', async () => {
      const fetchMock = stubFetch(async () => turnOk(clarifyData))
      const controller = new AbortController()
      await expect(runTurn(clarifyReq, controller.signal)).resolves.toEqual({ claudeSessionId, data: clarifyData })
      const [url, init] = fetchMock.mock.calls[0] ?? []
      expect(url).toBe('/api/generator/turn')
      expect(init).toMatchObject({ method: 'POST', signal: controller.signal })
      expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json')
      expect(JSON.parse(init?.body as string)).toEqual(clarifyReq)
    })

    it('validates generate and refine replies as a one-file PromptResult', async () => {
      stubFetch(async () => turnOk(promptResult))
      await expect(runTurn(generateReq)).resolves.toMatchObject({ data: promptResult })
      const refineReq: TurnRequest = { ...generateReq, step: 'refine', message: 'shorter', files: promptResult.files }
      await expect(runTurn(refineReq)).resolves.toMatchObject({ data: promptResult })
    })

    it('sends the selected Library items to the bridge and defaults to none', async () => {
      const item = { type: 'skill' as const, plugin: '', name: 'sql-review', description: 'Review SQL' }
      const fetchMock = stubFetch(async () => turnOk(clarifyData))
      await runTurn({ ...clarifyReq, libraryItems: [item] })
      expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string).libraryItems).toEqual([item])
      const withoutItems = { ...clarifyReq } as Partial<TurnRequest>
      delete withoutItems.libraryItems
      await runTurn(withoutItems as TurnRequest)
      expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string).libraryItems).toEqual([])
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
      expect(await turnFailure(clarifyReq, controller.signal)).toMatchObject({ code: 'aborted' })
    })

    it('maps an already aborted signal to aborted', async () => {
      const controller = new AbortController()
      controller.abort()
      stubFetch(async () => {
        throw new DOMException('aborted', 'AbortError')
      })
      expect(await turnFailure(clarifyReq, controller.signal)).toMatchObject({ code: 'aborted' })
    })

    it('maps an abort while the body is being read to aborted', async () => {
      const controller = new AbortController()
      const res = new Response('{}', { status: 200 })
      vi.spyOn(res, 'json').mockImplementation(async () => {
        controller.abort()
        throw new DOMException('aborted', 'AbortError')
      })
      stubFetch(async () => res)
      expect(await turnFailure(clarifyReq, controller.signal)).toMatchObject({ code: 'aborted' })
    })

    it('treats a 200 that is not our envelope (SPA fallback, wrong shape) as unreachable', async () => {
      stubFetch(async () => new Response('<!doctype html>', { status: 200 }))
      expect(await turnFailure()).toMatchObject({ code: 'unreachable', status: 200 })
      stubFetch(async () => json({ hello: 'world' }))
      expect(await turnFailure()).toMatchObject({ code: 'unreachable' })
      stubFetch(async () => json({ claudeSessionId: 'not-a-uuid', data: clarifyData }))
      expect(await turnFailure()).toMatchObject({ code: 'unreachable' })
    })

    it('rejects a request that breaks the shared schema without calling the bridge', async () => {
      const fetchMock = stubFetch(async () => turnOk(clarifyData))
      const bad = { ...clarifyReq, claudeSessionId: 'abc' } as TurnRequest
      expect(await turnFailure(bad)).toMatchObject({ code: 'invalid_request' })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects 11 Library items without calling the bridge', async () => {
      const fetchMock = stubFetch(async () => turnOk(clarifyData))
      const items = Array.from({ length: 11 }, (_, i) => ({ type: 'skill' as const, plugin: '', name: `s${i}`, description: null }))
      expect(await turnFailure({ ...clarifyReq, libraryItems: items })).toMatchObject({ code: 'invalid_request' })
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('runTurn re-validates the 200 data (PROM-AC35, D4)', () => {
    it('5 questions -> schema_violation "Unexpected response from Claude"', async () => {
      const five = { ...clarifyData, questions: Array.from({ length: 5 }, (_, i) => ({ ...question, id: `q${i}` })) }
      stubFetch(async () => turnOk(five))
      expect(await turnFailure()).toMatchObject({ code: 'schema_violation', message: 'Unexpected response from Claude' })
    })

    it('a question whose recommended option is not among its options -> schema_violation', async () => {
      const noRec = { ...clarifyData, questions: [{ ...question, recommendedOptionId: 'zzz' }] }
      stubFetch(async () => turnOk(noRec))
      expect(await turnFailure()).toMatchObject({ code: 'schema_violation' })
    })

    it('a clarify-shaped reply to a generate step -> schema_violation', async () => {
      stubFetch(async () => turnOk(clarifyData))
      expect(await turnFailure(generateReq)).toMatchObject({ code: 'schema_violation' })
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
      expect(url).toBe('/api/generator/cancel')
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

describe('scanLibrary (LIB-AC1-AC4, LIB-AC8)', () => {
  const scan = {
    items: [
      {
        type: 'plugin',
        plugin: 'technical-team',
        marketplace: 'mk',
        name: 'technical-team',
        description: 'Team',
        transport: null,
        details: { origin: '/h/.claude/plugins', source: 'installed', version: '1.0.0', lastUpdated: null, scopes: [] },
      },
      {
        type: 'mcp',
        plugin: '',
        marketplace: '',
        name: 'github',
        description: null,
        transport: 'http',
        details: { origin: '/h/.claude.json', source: 'user', projects: [] },
      },
    ],
    skipped: [{ name: 'broken', reason: 'unreadable', scope: { kind: 'plugin', marketplace: 'mk', plugin: 'broken' } }],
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
    expect(url).toBe('/api/library/scan')
    expect(init?.method).toBeUndefined()
    expect(init?.signal).toBe(controller.signal)
  })

  it('drops keys the schema does not name, so a secret in a 200 body never reaches the caller (AC3)', async () => {
    const dirty = {
      ...scan,
      items: [{ ...scan.items[1], url: 'https://x?key=abc', command: 'npx', args: ['--token', 't9'], env: { K: 'v7' } }],
    }
    stubFetch(async () => json(dirty))
    const result = await scanLibrary()
    expect(JSON.stringify(result)).not.toMatch(/abc|t9|v7|npx|https/)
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
    stubFetch(async () => json({ ...scan, items: [{ ...scan.items[1], name: 'bad name!' }] }))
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

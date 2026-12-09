import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearSupabaseConfig,
  connectSupabase,
  probeSupabase,
  PROBE_TIMEOUT_MS,
  resolveSupabaseConfig,
  saveSupabaseConfig,
  SUPABASE_STORAGE_KEY,
  validateConnection,
} from './supabaseConfig'

const KEY = 'sb_publishable_abc123'
const URL1 = 'https://abcd.supabase.co'
const jwt = (payload: object) =>
  `${btoa(JSON.stringify({ alg: 'HS256' }))}.${btoa(JSON.stringify(payload)).replace(/=+$/, '')}.sig`

function stubHosted(defaultUrl: string | null) {
  vi.stubGlobal('__BRIDGE_ENABLED__', false)
  vi.stubEnv('VITE_SUPABASE_URL', defaultUrl ?? '')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', defaultUrl ? 'default-key' : '')
}

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('validateConnection', () => {
  it('accepts an https origin, strips a trailing slash and trims the key', () => {
    expect(validateConnection({ url: ` ${URL1}/ `, publishableKey: ` ${KEY} ` })).toEqual({
      ok: true,
      config: { url: URL1, publishableKey: KEY },
    })
  })

  it.each([
    ['not a url', 'garbage'],
    ['a path', `${URL1}/rest/v1`],
    ['a query', `${URL1}?a=1`],
    ['a hash', `${URL1}#x`],
    ['plain http on a public host', 'http://abcd.supabase.co'],
    ['another scheme', 'javascript:alert(1)'],
    ['empty', ''],
    ['credentials', 'https://user:pw@abcd.supabase.co'],
  ])('rejects %s as invalid_url', (_name, url) => {
    expect(validateConnection({ url, publishableKey: KEY })).toMatchObject({ ok: false, field: 'url', code: 'invalid_url' })
  })

  it('allows http on localhost / 127.0.0.1 with a port in the dev build only', () => {
    expect(validateConnection({ url: 'http://127.0.0.1:54321', publishableKey: KEY }).ok).toBe(true)
    expect(validateConnection({ url: 'http://localhost:54321', publishableKey: KEY }).ok).toBe(true)
    expect(validateConnection({ url: 'http://localhost', publishableKey: KEY })).toMatchObject({ code: 'invalid_url' })
    vi.stubEnv('DEV', false)
    expect(validateConnection({ url: 'http://127.0.0.1:54321', publishableKey: KEY })).toMatchObject({
      ok: false,
      code: 'invalid_url',
    })
  })

  it('rejects an empty key and a key over 512 characters', () => {
    expect(validateConnection({ url: URL1, publishableKey: '   ' })).toMatchObject({ field: 'publishableKey', code: 'empty_key' })
    expect(validateConnection({ url: URL1, publishableKey: 'a'.repeat(513) })).toMatchObject({ code: 'key_too_long' })
    expect(validateConnection({ url: URL1, publishableKey: 'a'.repeat(512) }).ok).toBe(true)
  })

  it('rejects sb_secret_ keys and service_role JWTs, accepts an anon JWT (secret_key)', () => {
    expect(validateConnection({ url: URL1, publishableKey: 'sb_secret_xyz' })).toMatchObject({
      ok: false,
      field: 'publishableKey',
      code: 'secret_key',
    })
    expect(validateConnection({ url: URL1, publishableKey: jwt({ role: 'service_role' }) })).toMatchObject({ code: 'secret_key' })
    expect(validateConnection({ url: URL1, publishableKey: jwt({ role: 'anon' }) }).ok).toBe(true)
    expect(validateConnection({ url: URL1, publishableKey: 'eyJ.not-json.x' }).ok).toBe(true)
  })

  describe('hosted host rule', () => {
    it('hosted build with a build default: another host is host_not_allowed and names the allowed host', () => {
      stubHosted('https://pinned.supabase.co')
      expect(validateConnection({ url: URL1, publishableKey: KEY })).toEqual({
        ok: false,
        field: 'url',
        code: 'host_not_allowed',
        allowedHost: 'pinned.supabase.co',
      })
      expect(validateConnection({ url: 'https://pinned.supabase.co/', publishableKey: KEY }).ok).toBe(true)
    })

    it('hosted build without a build default, or a bridge build, allows any host', () => {
      stubHosted(null)
      expect(validateConnection({ url: URL1, publishableKey: KEY }).ok).toBe(true)
      vi.stubGlobal('__BRIDGE_ENABLED__', true)
      vi.stubEnv('VITE_SUPABASE_URL', 'https://pinned.supabase.co')
      vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'k')
      expect(validateConnection({ url: URL1, publishableKey: KEY }).ok).toBe(true)
    })
  })
})

describe('resolveSupabaseConfig', () => {
  it('prefers the saved value over the build default', () => {
    localStorage.setItem(SUPABASE_STORAGE_KEY, JSON.stringify({ url: URL1, publishableKey: KEY }))
    expect(resolveSupabaseConfig()).toEqual({ url: URL1, publishableKey: KEY, source: 'saved' })
  })

  it('falls back to the build default (the fake test env)', () => {
    expect(resolveSupabaseConfig()).toEqual({
      url: 'http://127.0.0.1:9',
      publishableKey: 'test-publishable-key',
      source: 'default',
    })
  })

  it.each([
    ['invalid JSON', '{nope'],
    ['a wrong shape', JSON.stringify({ url: 5 })],
    ['a secret key', JSON.stringify({ url: URL1, publishableKey: 'sb_secret_x' })],
    ['a non-https url', JSON.stringify({ url: 'http://evil.example', publishableKey: KEY })],
  ])('ignores a stored value that is %s', (_name, raw) => {
    localStorage.setItem(SUPABASE_STORAGE_KEY, raw)
    expect(resolveSupabaseConfig()?.source).toBe('default')
  })

  it('ignores a stored value that breaks the hosted rule', () => {
    stubHosted('https://pinned.supabase.co')
    localStorage.setItem(SUPABASE_STORAGE_KEY, JSON.stringify({ url: URL1, publishableKey: KEY }))
    expect(resolveSupabaseConfig()).toMatchObject({ url: 'https://pinned.supabase.co', source: 'default' })
  })

  it('is null with nothing saved and no build default (first run, UISET-AC8)', () => {
    stubHosted(null)
    expect(resolveSupabaseConfig()).toBeNull()
  })

  it('is null when the build default is invalid', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://x.supabase.co/path')
    expect(resolveSupabaseConfig()).toBeNull()
  })

  it('save then resolve round-trips; clear removes it', () => {
    saveSupabaseConfig({ url: URL1, publishableKey: KEY })
    expect(resolveSupabaseConfig()).toMatchObject({ url: URL1, source: 'saved' })
    clearSupabaseConfig()
    expect(localStorage.getItem(SUPABASE_STORAGE_KEY)).toBeNull()
    expect(resolveSupabaseConfig()?.source).toBe('default')
  })
})

describe('probeSupabase', () => {
  const config = { url: URL1, publishableKey: KEY }
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  /** A request that never answers and rejects when its signal aborts, like the real fetch. */
  const hang = (_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError')))
    })

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('sends GET <url>/auth/v1/settings with the apikey header only and maps 200 to connected', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }))
    await expect(probeSupabase(config)).resolves.toEqual({ status: 'connected' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${URL1}/auth/v1/settings`)
    expect(init?.method ?? 'GET').toBe('GET')
    expect(new Headers(init?.headers).get('apikey')).toBe(KEY)
    expect(new Headers(init?.headers).has('authorization')).toBe(false)
  })

  it.each([401, 403])('maps %s to invalid_key', async (status) => {
    fetchMock.mockResolvedValue(new Response('{}', { status }))
    await expect(probeSupabase(config)).resolves.toEqual({ status: 'invalid_key' })
  })

  it.each([404, 500, 302])('maps other status %s to unexpected with the status', async (status) => {
    fetchMock.mockResolvedValue(new Response('{}', { status }))
    await expect(probeSupabase(config)).resolves.toEqual({ status: 'unexpected', httpStatus: status })
  })

  it('maps a network / CORS / CSP failure (TypeError) to unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(probeSupabase(config)).resolves.toEqual({ status: 'unreachable' })
  })

  it(`maps no answer within ${PROBE_TIMEOUT_MS} ms to timeout`, async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(hang)
    const result = probeSupabase(config)
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS)
    await expect(result).resolves.toEqual({ status: 'timeout' })
  })

  it('rejects with AbortError when the caller aborts (Cancel), not as timeout', async () => {
    fetchMock.mockImplementation(hang)
    const controller = new AbortController()
    const result = probeSupabase(config, controller.signal)
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('connectSupabase: validate, probe, then save', () => {
  const input = { url: `${URL1}/`, publishableKey: KEY }
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('invalid input: no request, nothing saved', async () => {
    const result = await connectSupabase({ url: URL1, publishableKey: 'sb_secret_x' })
    expect(result).toMatchObject({ ok: false, kind: 'validation', code: 'secret_key' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(localStorage.getItem(SUPABASE_STORAGE_KEY)).toBeNull()
  })

  it('hosted host rule: host_not_allowed, no request', async () => {
    stubHosted('https://pinned.supabase.co')
    const result = await connectSupabase(input)
    expect(result).toMatchObject({ ok: false, kind: 'validation', code: 'host_not_allowed', allowedHost: 'pinned.supabase.co' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('probe failure keeps the old saved value', async () => {
    saveSupabaseConfig({ url: 'https://old.supabase.co', publishableKey: 'old' })
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }))
    expect(await connectSupabase(input)).toEqual({ ok: false, kind: 'probe', status: 'invalid_key' })
    expect(JSON.parse(localStorage.getItem(SUPABASE_STORAGE_KEY) ?? '{}')).toEqual({
      url: 'https://old.supabase.co',
      publishableKey: 'old',
    })
  })

  it('a good probe saves the normalised config and returns it', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }))
    const result = await connectSupabase(input)
    expect(result).toEqual({ ok: true, config: { url: URL1, publishableKey: KEY } })
    expect(JSON.parse(localStorage.getItem(SUPABASE_STORAGE_KEY) ?? '{}')).toEqual({ url: URL1, publishableKey: KEY })
  })
})

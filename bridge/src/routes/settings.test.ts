import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeSettingsView } from '@shared/bridgeSettings'
import { ScanResponse } from '@shared/library'
import { createApp } from '../app'
import { loadBridgeConfig, type BridgeConfig } from '../config'
import type { ClaudeRunner } from './generator'

// Every test points the bridge at a temp config through BRIDGE_CONFIG_PATH; the real .data/ is never touched.
let dir: string
let file: string
let config: BridgeConfig

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'bridge-settings-'))
  file = path.join(dir, 'bridge.json')
  vi.stubEnv('BRIDGE_CONFIG_PATH', file)
  config = loadBridgeConfig(file)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

const headers = (extra: Record<string, string> = {}) => ({
  host: `localhost:${config.port}`,
  authorization: `Bearer ${config.token}`,
  'content-type': 'application/json',
  ...extra,
})

function makeApp(extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    token: config.token,
    allowed: config.allowed,
    port: config.port,
    claudeTimeoutMs: config.claudeTimeoutMs,
    extraPluginDirs: config.extraPluginDirs,
    checkClaude: async () => ({ available: true, version: '1' }),
    ...extra,
  })
}
type App = ReturnType<typeof makeApp>

const get = (app: App, h: Record<string, string> = headers()) => app.request('/api/settings', { headers: h })
const put = (app: App, body: unknown, h: Record<string, string> = headers()) =>
  app.request('/api/settings', { method: 'PUT', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) })
const onDisk = () => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string; message: string } }).error

describe('GET /api/settings (UISET-AC7)', () => {
  it('returns the four view fields and never the token', async () => {
    const res = await get(makeApp())
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(BridgeSettingsView.parse(JSON.parse(text))).toEqual({
      claudeTimeoutMs: config.claudeTimeoutMs,
      extraPluginDirs: [],
      port: config.port,
      allowedOrigin: config.allowed.origin,
    })
    expect(text).not.toContain(config.token)
    expect(text).not.toContain('token')
  })

  it('answers the CORS preflight of PUT for the allowed origin', async () => {
    const res = await makeApp().request('/api/settings', {
      method: 'OPTIONS',
      headers: { host: `localhost:${config.port}`, origin: config.allowed.origins[0], 'access-control-request-method': 'PUT' },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-methods')).toContain('PUT')
  })
})

describe('guards run before the settings routes (UISET-AC7)', () => {
  it.each([
    ['wrong Host', { host: 'evil.com' }, 403, 'forbidden_host'],
    ['foreign Origin', { origin: 'http://evil.com' }, 403, 'forbidden_origin'],
    ['wrong token', { authorization: 'Bearer nope' }, 401, 'unauthorized'],
    ['no token', { authorization: '' }, 401, 'unauthorized'],
  ])('%s: PUT -> %i %s and the file is unchanged', async (_label, extra, status, code) => {
    const before = readFileSync(file, 'utf8')
    const res = await put(makeApp(), { claudeTimeoutMs: 5000 }, headers(extra))
    expect(res.status).toBe(status)
    expect((await errorOf(res)).code).toBe(code)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('GET without a token is 401', async () => {
    expect((await get(makeApp(), { host: `localhost:${config.port}` })).status).toBe(401)
  })

  it('415 without a JSON content type, file unchanged', async () => {
    const before = readFileSync(file, 'utf8')
    const res = await put(makeApp(), '{"claudeTimeoutMs":5000}', headers({ 'content-type': 'text/plain' }))
    expect(res.status).toBe(415)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})

describe('PUT /api/settings writes the file and applies live (UISET-AC7)', () => {
  it('timeout: 200 view, written to the file, port/token/origin untouched, no temp file left', async () => {
    const before = onDisk()
    const app = makeApp()
    const res = await put(app, { claudeTimeoutMs: 7000 })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ claudeTimeoutMs: 7000, port: config.port, allowedOrigin: config.allowed.origin })
    expect(onDisk()).toEqual({ ...before, claudeTimeoutMs: 7000 })
    expect(existsSync(`${file}.tmp`)).toBe(false)
    expect((await (await get(app)).json()).claudeTimeoutMs).toBe(7000)
  })

  it('the next generator run and inbox run use the new timeout, without a restart', async () => {
    const runner = vi.fn<ClaudeRunner>(async () => ({ claudeSessionId: null, structuredOutput: {} }) as never)
    const app = makeApp({ runner, claudeTimeoutMs: 120_000 })
    await put(app, { claudeTimeoutMs: 7000 })
    await app.request('/api/generator/turn', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        sessionId: '11111111-1111-4111-8111-111111111111',
        claudeSessionId: null,
        step: 'clarify',
        libraryItems: [],
        intent: 'make a reviewer',
      }),
    })
    await app.request('/api/inbox', { method: 'POST', headers: headers(), body: JSON.stringify({ intent: 'make a reviewer' }) })
    expect(runner).toHaveBeenCalledTimes(2)
    expect(runner.mock.calls.map(([input]) => input.timeoutMs)).toEqual([7000, 7000])
  })

  it('extra folders: stored, returned, and the next library scan reads them', async () => {
    const home = path.join(dir, 'home')
    mkdirSync(path.join(home, '.claude'), { recursive: true })
    const missing = path.join(dir, 'no-such-plugins')
    const os = await import('node:os')
    vi.spyOn(os.default, 'homedir').mockReturnValue(home)
    const app = makeApp()

    const res = await put(app, { extraPluginDirs: [missing] })
    expect(res.status).toBe(200)
    expect((await res.json()).extraPluginDirs).toEqual([missing])
    expect(onDisk().extraPluginDirs).toEqual([missing])

    const scan = ScanResponse.parse(await (await app.request('/api/library/scan', { headers: headers() })).json())
    expect(scan.skipped).toMatchObject([{ name: missing, reason: 'not_found', scope: { kind: 'extra_dirs' } }])

    await put(app, { extraPluginDirs: [] })
    const after = ScanResponse.parse(await (await app.request('/api/library/scan', { headers: headers() })).json())
    expect(after.skipped).toEqual([])
  })

  it('a patch with one field leaves the other as it was', async () => {
    const app = makeApp()
    await put(app, { extraPluginDirs: [path.join(dir, 'a')] })
    await put(app, { claudeTimeoutMs: 9000 })
    expect(onDisk()).toMatchObject({ claudeTimeoutMs: 9000, extraPluginDirs: [path.join(dir, 'a')] })
  })

  it('an empty patch is a no-op that returns the view', async () => {
    const before = readFileSync(file, 'utf8')
    const res = await put(makeApp(), {})
    expect(res.status).toBe(200)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('keeps a hand edit of port/token/origin made while running (they apply after a restart)', async () => {
    const app = makeApp()
    writeFileSync(file, JSON.stringify({ ...onDisk(), port: 8123 }))
    await put(app, { claudeTimeoutMs: 8000 })
    expect(onDisk()).toMatchObject({ port: 8123, token: config.token, claudeTimeoutMs: 8000 })
    // the running bridge still reports the port it listens on
    expect((await (await get(app)).json()).port).toBe(config.port)
  })

  it('two parallel patches both land', async () => {
    const app = makeApp()
    const dirA = path.join(dir, 'a')
    await Promise.all([put(app, { claudeTimeoutMs: 6000 }), put(app, { extraPluginDirs: [dirA] })])
    expect(onDisk()).toMatchObject({ claudeTimeoutMs: 6000, extraPluginDirs: [dirA] })
  })

  it('the written file still loads through the config loader', async () => {
    await put(makeApp(), { claudeTimeoutMs: 4000, extraPluginDirs: [path.join(dir, 'x')] })
    expect(loadBridgeConfig(file)).toMatchObject({ claudeTimeoutMs: 4000, token: config.token, port: config.port })
  })
})

describe('PUT /api/settings rejects bad input (UISET-AC7)', () => {
  const absolute = path.join(tmpdir(), 'ok')
  const cases: Array<[string, unknown, RegExp]> = [
    ['timeout too small', { claudeTimeoutMs: 999 }, /^claudeTimeoutMs:/],
    ['timeout too large', { claudeTimeoutMs: 3_600_001 }, /^claudeTimeoutMs:/],
    ['timeout not an integer', { claudeTimeoutMs: 1000.5 }, /^claudeTimeoutMs:/],
    ['relative folder on line 1', { extraPluginDirs: [absolute, 'rel/dir'] }, /^extraPluginDirs\.1:/],
    ['dot-relative folder', { extraPluginDirs: ['./plugins'] }, /^extraPluginDirs\.0:/],
    ['empty folder', { extraPluginDirs: [''] }, /^extraPluginDirs\.0:/],
    ['NUL in a folder', { extraPluginDirs: [`${absolute}\0x`] }, /^extraPluginDirs\.0:/],
    ['folder over 1024 chars', { extraPluginDirs: [path.resolve('/') + 'a'.repeat(1030)] }, /^extraPluginDirs\.0:/],
    ['21 folders', { extraPluginDirs: Array.from({ length: 21 }, (_, i) => path.join(absolute, String(i))) }, /^extraPluginDirs:/],
    ['not an array', { extraPluginDirs: absolute }, /^extraPluginDirs:/],
    ['port', { port: 9999 }, /port/],
    ['token', { token: 'y'.repeat(40) }, /token/],
    ['allowedOrigin', { allowedOrigin: 'http://localhost:1234' }, /allowedOrigin/],
    ['unknown field', { nope: 1 }, /nope/],
    ['array body', [1], /./],
    ['null body', null, /./],
    ['malformed JSON', '{nope', /./],
  ]

  it.each(cases)('%s -> 400 invalid_request naming the field; file and store unchanged', async (_label, body, message) => {
    const before = readFileSync(file, 'utf8')
    const app = makeApp()
    const res = await put(app, body)
    expect(res.status).toBe(400)
    const error = await errorOf(res)
    expect(error.code).toBe('invalid_request')
    expect(error.message).toMatch(message)
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect((await (await get(app)).json()).claudeTimeoutMs).toBe(config.claudeTimeoutMs)
  })

  it('does not echo the rejected value, a token or a path', async () => {
    const res = await put(makeApp(), { token: 'secret-token-value-0123456789abcdef0123', extraPluginDirs: ['relative-secret'] })
    const text = await res.text()
    expect(text).not.toContain('secret-token-value')
    expect(text).not.toContain('relative-secret')
  })

  it('a valid field next to an invalid one writes nothing', async () => {
    const before = readFileSync(file, 'utf8')
    const res = await put(makeApp(), { claudeTimeoutMs: 8000, extraPluginDirs: ['rel'] })
    expect(res.status).toBe(400)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})

describe('PUT /api/settings write failure (UISET-AC7)', () => {
  it('500 config_write_failed with fixed text; store and file unchanged; no path in the answer', async () => {
    const app = makeApp()
    rmSync(file)
    mkdirSync(file) // the config path is now a folder: it can be neither read nor replaced
    const res = await put(app, { claudeTimeoutMs: 8000 })
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(JSON.parse(text).error.code).toBe('config_write_failed')
    expect(text).not.toContain(dir)
    expect((await (await get(app)).json()).claudeTimeoutMs).toBe(config.claudeTimeoutMs)
  })

  it('500 config_write_failed when the file is gone, instead of inventing a new token', async () => {
    const app = makeApp()
    rmSync(file)
    const res = await put(app, { claudeTimeoutMs: 8000 })
    expect(res.status).toBe(500)
    expect((await errorOf(res)).code).toBe('config_write_failed')
    expect(existsSync(file)).toBe(false)
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    '500 config_write_failed when the folder is read-only; the old file survives',
    async () => {
      const app = makeApp()
      const before = readFileSync(file, 'utf8')
      chmodSync(dir, 0o500)
      try {
        const res = await put(app, { claudeTimeoutMs: 8000 })
        expect(res.status).toBe(500)
        expect((await errorOf(res)).code).toBe('config_write_failed')
        expect(readFileSync(file, 'utf8')).toBe(before)
        expect((await (await get(app)).json()).claudeTimeoutMs).toBe(config.claudeTimeoutMs)
      } finally {
        chmodSync(dir, 0o700)
      }
    },
  )
})

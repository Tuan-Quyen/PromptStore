import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer, connect, type AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * QA integration tests: the real bridge entry point under tsx, over a real socket.
 * `app.request()` sets no Host header, so these are the only tests that prove the Host/Origin/bearer
 * guards against what a browser or curl actually sends (PROM-AC41, AC42, AC43, R4, E19).
 * Isolation: explicit child env, cwd in a temp dir so `.env` is never read, PATH is an empty folder so
 * `claude` is never found and no Claude process can start (node runs from process.execPath).
 */
const ROOT = path.resolve(import.meta.dirname, '../..')
const TOKEN = 'qa-integration-token-0123456789abcdef0123'
const VITE_PORT = 5921
const ORIGIN = `http://localhost:${VITE_PORT}`
const EMPTY_PATH = mkdtempSync(path.join(os.tmpdir(), 'qa-empty-path-'))

/** Writes a temp .data/bridge.json (never the real one) and points the child at it (UISET-T2). */
function childEnv(fileFields: Record<string, unknown>): NodeJS.ProcessEnv {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'qa-bridge-config-')), 'bridge.json')
  writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      port: 8921,
      token: TOKEN,
      allowedOrigin: ORIGIN,
      claudeTimeoutMs: 120_000,
      extraPluginDirs: [],
      ...fileFields,
    }),
  )
  return {
    PATH: EMPTY_PATH,
    SystemRoot: process.env.SystemRoot,
    TSX_TSCONFIG_PATH: path.join(ROOT, 'tsconfig.json'),
    BRIDGE_CONFIG_PATH: file,
  }
}

const TMP = os.tmpdir()
const TSX_LOADER = pathToFileURL(path.join(ROOT, 'node_modules/tsx/dist/loader.mjs')).href
const nodeArgs = (entry: string) => ['--import', TSX_LOADER, path.join(ROOT, entry)]

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo
      s.close(() => resolve(port))
    })
  })
}

type Reply = { status: number; body: string; headers: Record<string, string | string[] | undefined> }
function send(port: number, headers: Record<string, string>, p = '/api/health', method = 'GET'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: p, method, headers }, (res) => {
      let body = ''
      res.on('data', (d) => (body += d))
      res.on('end', () => resolve({ status: res.statusCode!, body, headers: res.headers }))
    })
    req.on('error', reject)
    req.end()
  })
}

describe('tsx entry points and alias (R4, PROM-E19)', () => {
  it('checkEnv exits 0 with a valid env and resolves @shared/* under tsx', () => {
    const r = spawnSync(process.execPath, nodeArgs('bridge/src/checkEnv.ts'), {
      cwd: TMP,
      env: childEnv({}),
      encoding: 'utf8',
    })
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
  })

  it.each([
    ['short token', { token: 'short' }, 'token'],
    ['missing port', { port: undefined }, 'port'],
    ['non-numeric port', { port: 'abc' }, 'port'],
    ['foreign allowedOrigin', { allowedOrigin: 'https://evil.com' }, 'allowedOrigin'],
  ])('checkEnv exits 1 naming the variable: %s', (_label, extra, name) => {
    const r = spawnSync(process.execPath, nodeArgs('bridge/src/checkEnv.ts'), {
      cwd: TMP,
      env: childEnv(extra),
      encoding: 'utf8',
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(name)
    expect(r.stderr).not.toContain(TOKEN)
  })
})

describe('real bridge process over a real socket (PROM-AC41, AC42, AC43, AC46)', () => {
  let child: ChildProcess
  let port: number
  let stdout = ''

  beforeAll(async () => {
    port = await freePort()
    child = spawn(process.execPath, nodeArgs('bridge/src/index.ts'), {
      cwd: TMP,
      env: childEnv({ port }),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stderr!.on('data', (d) => (stdout += d))
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`bridge did not start: ${stdout}`)), 20_000)
      child.stdout!.on('data', (d) => {
        stdout += d
        if (stdout.includes('Bridge listening')) {
          clearTimeout(timer)
          resolve()
        }
      })
      child.on('exit', (code) => reject(new Error(`bridge exited early (${code}): ${stdout}`)))
    })
  }, 30_000)

  afterAll(async () => {
    child.removeAllListeners('exit')
    child.kill()
    await new Promise((r) => setTimeout(r, 200))
  })

  const hostOf = (name: string) => `${name}:${port}`
  const goodHeaders = () => ({ host: hostOf('127.0.0.1'), authorization: `Bearer ${TOKEN}` })

  it('prints its loopback address and never the token', () => {
    expect(stdout).toContain(`127.0.0.1:${port}`)
    expect(stdout).not.toContain(TOKEN)
  })

  it('accepts only IPv4 loopback (nothing on ::1)', async () => {
    const refused = await new Promise<boolean>((resolve) => {
      const s = connect({ host: '::1', port })
      s.on('connect', () => (s.destroy(), resolve(false)))
      s.on('error', () => resolve(true))
    })
    expect(refused).toBe(true)
  })

  it('200 with a good Host (both loopback names, its own port) and token; health has no token', async () => {
    for (const name of ['localhost', '127.0.0.1']) {
      const r = await send(port, { ...goodHeaders(), host: hostOf(name) })
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body)).toEqual({ bridge: 'ok', claude: { available: false, version: null } })
      expect(r.body).not.toContain(TOKEN)
    }
  })

  it.each([
    ['evil.com', () => 'evil.com'],
    ['localhost.evil.com', () => `localhost.evil.com:${port}`],
    ['wrong port', () => `localhost:${port + 1}`],
    ['dev server port', () => `localhost:${VITE_PORT}`],
  ])('403 forbidden_host for Host %s, even with a valid token', async (_l, host) => {
    const r = await send(port, { ...goodHeaders(), host: host() })
    expect(r.status).toBe(403)
    expect(JSON.parse(r.body).error.code).toBe('forbidden_host')
  })

  it('403 forbidden_host before 401 when both Host and token are bad', async () => {
    const r = await send(port, { host: 'evil.com' })
    expect(r.status).toBe(403)
  })

  it.each([
    ['foreign Origin', { origin: 'http://evil.com' }],
    ['null Origin', { origin: 'null' }],
    ['other port Origin', { origin: `http://localhost:${VITE_PORT + 1}` }],
    ['Sec-Fetch-Site cross-site, no Origin', { 'sec-fetch-site': 'cross-site' }],
    ['Sec-Fetch-Site same-site, no Origin', { 'sec-fetch-site': 'same-site' }],
  ])('403 forbidden_origin for %s, with no CORS headers', async (_l, extra) => {
    const r = await send(port, { ...goodHeaders(), ...extra })
    expect(r.status).toBe(403)
    expect(JSON.parse(r.body).error.code).toBe('forbidden_origin')
    expect(Object.keys(r.headers).filter((k) => k.startsWith('access-control-'))).toEqual([])
  })

  it('allows the exact Vite Origin and Sec-Fetch-Site same-origin', async () => {
    const r = await send(port, { ...goodHeaders(), origin: ORIGIN, 'sec-fetch-site': 'same-origin' })
    expect(r.status).toBe(200)
  })

  it('the browser pairing: allowed Origin + cross-site gets the exact ACAO, no credentials header', async () => {
    const r = await send(port, { ...goodHeaders(), origin: ORIGIN, 'sec-fetch-site': 'same-site' })
    expect(r.status).toBe(200)
    expect(r.headers['access-control-allow-origin']).toBe(ORIGIN)
    expect(r.headers['access-control-allow-credentials']).toBeUndefined()
  })

  it('preflight from the allowed Origin: 204 with the CORS answer, before any token', async () => {
    const r = await send(
      port,
      {
        host: hostOf('127.0.0.1'),
        origin: ORIGIN,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization',
      },
      '/api/health',
      'OPTIONS',
    )
    expect(r.status).toBe(204)
    expect(r.headers['access-control-allow-origin']).toBe(ORIGIN)
    expect(r.headers['access-control-allow-headers']).toBe('Authorization, Content-Type')
    expect(r.headers['access-control-allow-credentials']).toBeUndefined()
  })

  it('preflight from a foreign Origin: 403, no CORS headers', async () => {
    const r = await send(
      port,
      { host: hostOf('127.0.0.1'), origin: 'http://evil.com', 'access-control-request-method': 'GET' },
      '/api/health',
      'OPTIONS',
    )
    expect(r.status).toBe(403)
    expect(Object.keys(r.headers).filter((k) => k.startsWith('access-control-'))).toEqual([])
  })

  it.each([
    ['no Authorization', {}],
    ['wrong token', { authorization: 'Bearer wrong' }],
    ['Basic scheme', { authorization: `Basic ${TOKEN}` }],
    ['empty Bearer', { authorization: 'Bearer ' }],
    ['lower-case scheme', { authorization: `bearer ${TOKEN}` }],
    ['token with a leading space', { authorization: `Bearer  ${TOKEN}` }],
  ])('401 unauthorized for %s', async (_l, extra) => {
    const r = await send(port, { host: hostOf('127.0.0.1'), ...extra })
    expect(r.status).toBe(401)
    expect(JSON.parse(r.body).error.code).toBe('unauthorized')
    expect(r.body).not.toContain(TOKEN)
  })

  it('answers unknown and differently-cased paths with JSON 404, no handler without the guard', async () => {
    expect((await send(port, goodHeaders(), '/api/nope')).status).toBe(404)
    expect((await send(port, goodHeaders(), '/api/health/')).status).toBe(404)
    // Outside /api there is no handler: still JSON 404, never an HTML page or a crash.
    expect((await send(port, goodHeaders(), '/')).status).toBe(404)
  })
})

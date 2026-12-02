import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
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

function childEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  return {
    PATH: EMPTY_PATH,
    SystemRoot: process.env.SystemRoot,
    TSX_TSCONFIG_PATH: path.join(ROOT, 'tsconfig.json'),
    BRIDGE_TOKEN: TOKEN,
    BRIDGE_ALLOWED_ORIGIN: ORIGIN,
    ...extra,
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

type Reply = { status: number; body: string }
function send(port: number, headers: Record<string, string>, p = '/api/health'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: p, method: 'GET', headers }, (res) => {
      let body = ''
      res.on('data', (d) => (body += d))
      res.on('end', () => resolve({ status: res.statusCode!, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

describe('tsx entry points and alias (R4, PROM-E19)', () => {
  it('checkEnv exits 0 with a valid env and resolves @shared/* under tsx', () => {
    const r = spawnSync(process.execPath, nodeArgs('bridge/src/checkEnv.ts'), {
      cwd: TMP,
      env: childEnv({ BRIDGE_PORT: '8921' }),
      encoding: 'utf8',
    })
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
  })

  it.each([
    ['short BRIDGE_TOKEN', { BRIDGE_PORT: '8921', BRIDGE_TOKEN: 'short' }, 'BRIDGE_TOKEN'],
    ['missing BRIDGE_PORT', {}, 'BRIDGE_PORT'],
    ['non-numeric BRIDGE_PORT', { BRIDGE_PORT: 'abc' }, 'BRIDGE_PORT'],
    ['foreign BRIDGE_ALLOWED_ORIGIN', { BRIDGE_PORT: '8921', BRIDGE_ALLOWED_ORIGIN: 'https://evil.com' }, 'BRIDGE_ALLOWED_ORIGIN'],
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
      env: childEnv({ BRIDGE_PORT: String(port) }),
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

  const good = { host: `localhost:${VITE_PORT}`, authorization: `Bearer ${TOKEN}` }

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

  it('200 with a good Host (both loopback names) and token; health has no token', async () => {
    for (const host of [`localhost:${VITE_PORT}`, `127.0.0.1:${VITE_PORT}`]) {
      const r = await send(port, { ...good, host })
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body)).toEqual({ bridge: 'ok', claude: { available: false, version: null } })
      expect(r.body).not.toContain(TOKEN)
    }
  })

  it.each([
    ['evil.com', 'evil.com'],
    ['localhost.evil.com', `localhost.evil.com:${VITE_PORT}`],
    ['wrong port', `localhost:${VITE_PORT + 1}`],
    ['bridge own port', `127.0.0.1:${0}`],
  ])('403 forbidden_host for Host %s, even with a valid token', async (_l, host) => {
    const h = host.endsWith(':0') ? `127.0.0.1:${port}` : host
    const r = await send(port, { ...good, host: h })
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
    ['Sec-Fetch-Site cross-site', { 'sec-fetch-site': 'cross-site' }],
    ['Sec-Fetch-Site same-site', { 'sec-fetch-site': 'same-site' }],
  ])('403 forbidden_origin for %s', async (_l, extra) => {
    const r = await send(port, { ...good, ...extra })
    expect(r.status).toBe(403)
    expect(JSON.parse(r.body).error.code).toBe('forbidden_origin')
  })

  it('allows the exact Vite Origin and Sec-Fetch-Site same-origin', async () => {
    const r = await send(port, { ...good, origin: ORIGIN, 'sec-fetch-site': 'same-origin' })
    expect(r.status).toBe(200)
  })

  it.each([
    ['no Authorization', {}],
    ['wrong token', { authorization: 'Bearer wrong' }],
    ['Basic scheme', { authorization: `Basic ${TOKEN}` }],
    ['empty Bearer', { authorization: 'Bearer ' }],
    ['lower-case scheme', { authorization: `bearer ${TOKEN}` }],
    ['token with a leading space', { authorization: `Bearer  ${TOKEN}` }],
  ])('401 unauthorized for %s', async (_l, extra) => {
    const r = await send(port, { host: good.host, ...extra })
    expect(r.status).toBe(401)
    expect(JSON.parse(r.body).error.code).toBe('unauthorized')
    expect(r.body).not.toContain(TOKEN)
  })

  it('answers unknown and differently-cased paths with JSON 404, no handler without the guard', async () => {
    expect((await send(port, good, '/api/nope')).status).toBe(404)
    expect((await send(port, good, '/api/health/')).status).toBe(404)
    // Outside /api there is no handler: still JSON 404, never an HTML page or a crash.
    expect((await send(port, good, '/')).status).toBe(404)
  })

  it('sends no CORS headers', async () => {
    const r = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const req = request(
        { host: '127.0.0.1', port, path: '/api/health', headers: good },
        (res) => resolve(res.headers),
      )
      req.on('error', reject)
      req.end()
    })
    expect(Object.keys(r).filter((k) => k.startsWith('access-control-'))).toEqual([])
  })
})

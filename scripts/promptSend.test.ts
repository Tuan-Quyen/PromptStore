import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = path.resolve(import.meta.dirname, 'promptSend.ts')
const tsx = path.resolve(import.meta.dirname, '..', 'node_modules', '.bin', 'tsx')
const TOKEN = 'p'.repeat(40) // test only
let dir: string
let file: string
let server: Server | undefined
let seen: Array<{ method?: string; url?: string; headers: IncomingHttpHeaders }>

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'prompt-send-'))
  file = path.join(dir, 'bridge.json')
  seen = []
})
afterEach(async () => {
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()))
  server = undefined
  rmSync(dir, { recursive: true, force: true })
})

async function startStub(): Promise<number> {
  server = createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, headers: req.headers })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ drafts: [{ id: '1', title: 'Draft one' }] }))
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

function writeConfig(port: number) {
  writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      port,
      token: TOKEN,
      allowedOrigin: 'http://localhost:5199',
      claudeTimeoutMs: 5000,
      extraPluginDirs: [],
    }),
  )
}

function run(args: string[], env: Record<string, string> = {}) {
  return new Promise<{ status: number | null; out: string; err: string }>((resolve) => {
    const child = spawn(tsx, [script, ...args], { env: { ...process.env, BRIDGE_CONFIG_PATH: file, ...env } })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('close', (status) => resolve({ status, out, err }))
  })
}

describe('npm run prompt:send talks to the bridge directly (UISET-AC8)', () => {
  it('reads port and token from the config file and sends the bearer itself', async () => {
    writeConfig(await startStub())
    const res = await run(['--list'])
    expect(res.err).toBe('')
    expect(res.status).toBe(0)
    expect(res.out).toContain('Draft one')
    expect(seen).toHaveLength(1)
    expect(seen[0]!.url).toBe('/api/inbox')
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`)
    expect(seen[0]!.headers.host).toBe(`127.0.0.1:${(server!.address() as AddressInfo).port}`)
    expect(seen[0]!.headers.origin).toBeUndefined()
    expect(res.out + res.err).not.toContain(TOKEN)
  })

  it('ignores BRIDGE_ALLOWED_ORIGIN, BRIDGE_PORT and BRIDGE_TOKEN in the environment', async () => {
    writeConfig(await startStub())
    const res = await run(['--list'], {
      BRIDGE_ALLOWED_ORIGIN: 'http://example.com:1',
      BRIDGE_PORT: '1',
      BRIDGE_TOKEN: 'z'.repeat(40),
    })
    expect(res.status).toBe(0)
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`)
  })

  it('exits 1 without creating the file when the bridge has never started', async () => {
    const res = await run(['--list'])
    expect(res.status).toBe(1)
    expect(res.err).toContain('npm run dev')
    expect(existsSync(file)).toBe(false)
  })

  it('exits 1 naming the file problem, never the token, for an invalid file', async () => {
    writeFileSync(file, JSON.stringify({ version: 1, port: 'x', token: TOKEN }))
    const res = await run(['--list'])
    expect(res.status).toBe(1)
    expect(res.err).toContain('port')
    expect(res.err).not.toContain(TOKEN)
  })
})

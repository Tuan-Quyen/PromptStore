import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { createApp } from './app'
import { BIND_HOST, startServer } from './server'

const TOKEN = 'unit-test-token-0123456789abcdef0123'
/** Not the port the test server gets (it binds port 0), so the Host check answers 403. */
const BRIDGE_PORT = 8799
let server: ReturnType<typeof startServer> | undefined
afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())))

describe('startServer (PROM-AC41)', () => {
  it('binds the loopback IPv4 address only', async () => {
    const app = createApp({
      token: TOKEN,
      allowed: parseAllowedOrigin('http://localhost:5199'),
      port: BRIDGE_PORT,
      checkClaude: async () => ({ available: true, version: '2.1.333' }),
    })
    const port = await new Promise<number>((resolve) => {
      server = startServer(app, 0, resolve)
    })
    const addr = server!.address() as AddressInfo
    expect(BIND_HOST).toBe('127.0.0.1')
    expect(addr.address).toBe('127.0.0.1')
    expect(addr.family).toBe('IPv4')
    expect(addr.port).toBe(port)

    // Real socket round trip: the guard chain answers over HTTP, not just via app.request().
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    })
    expect(res.status).toBe(403) // Host is 127.0.0.1:<bridge port>, not the Vite origin
  })
})

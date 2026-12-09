import { describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { createApp } from '../app'
import { createHealthChecker, HEALTH_CACHE_MS } from '../claude/health'

const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const headers = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}` }

describe('GET /api/health (PROM-AC46)', () => {
  it('returns bridge ok with the Claude version', async () => {
    const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, checkClaude: async () => ({ available: true, version: '2.1.333' }) })
    const res = await app.request('/api/health', { headers })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ bridge: 'ok', claude: { available: true, version: '2.1.333' } })
  })

  it('stays 200 with claude unavailable', async () => {
    const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, checkClaude: async () => ({ available: false, version: null }) })
    const res = await app.request('/api/health', { headers })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ bridge: 'ok', claude: { available: false, version: null } })
  })

  it('wires the real checker through the claudeBin seam (stubbed at the spawn boundary via a missing binary)', async () => {
    const app = createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, claudeBin: 'definitely-not-a-real-binary-xyz' })
    const res = await app.request('/api/health', { headers })
    expect(res.status).toBe(200)
    expect((await res.json()).claude).toEqual({ available: false, version: null })
  })
})

describe('createHealthChecker', () => {
  it('parses the version from "2.1.333 (Claude Code)"', async () => {
    const check = createHealthChecker({ bin: 'claude', run: async () => '2.1.333 (Claude Code)\n' })
    expect(await check()).toEqual({ available: true, version: '2.1.333' })
  })

  it('passes bin and the 5 s timeout to the runner', async () => {
    const run = vi.fn(async () => '2.1.333')
    await createHealthChecker({ bin: 'C:\\x\\claude.exe', run })()
    expect(run).toHaveBeenCalledWith('C:\\x\\claude.exe', 5_000)
  })

  it('missing binary (rejects) -> unavailable', async () => {
    const check = createHealthChecker({ bin: 'claude', run: async () => Promise.reject(Object.assign(new Error('x'), { code: 'ENOENT' })) })
    expect(await check()).toEqual({ available: false, version: null })
  })

  it('output without a version -> unavailable', async () => {
    const check = createHealthChecker({ bin: 'claude', run: async () => 'garbage' })
    expect(await check()).toEqual({ available: false, version: null })
  })

  it('caches available:true for 30 s, then re-runs', async () => {
    let t = 1_000
    const run = vi.fn(async () => '2.1.333')
    const check = createHealthChecker({ bin: 'claude', run, now: () => t })
    await check()
    t += HEALTH_CACHE_MS - 1
    await check()
    expect(run).toHaveBeenCalledTimes(1)
    t += 1
    await check()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('never caches a failure: the next call re-runs and sees a fresh install', async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('ENOENT')).mockResolvedValueOnce('2.1.333')
    const check = createHealthChecker({ bin: 'claude', run, now: () => 5 })
    expect((await check()).available).toBe(false)
    expect(await check()).toEqual({ available: true, version: '2.1.333' })
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('does not cache an unavailable result after an available one expired', async () => {
    let t = 0
    const run = vi.fn<() => Promise<string>>().mockResolvedValueOnce('2.1.333').mockRejectedValue(new Error('gone'))
    const check = createHealthChecker({ bin: 'claude', run, now: () => t })
    await check()
    t = HEALTH_CACHE_MS
    expect((await check()).available).toBe(false)
    expect((await check()).available).toBe(false)
    expect(run).toHaveBeenCalledTimes(3)
  })
})

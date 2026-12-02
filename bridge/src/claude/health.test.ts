import { afterEach, describe, expect, it, vi } from 'vitest'

const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ execFile }))

import { runVersion } from './health'

afterEach(() => {
  vi.unstubAllEnvs()
  execFile.mockReset()
})

describe('runVersion env (ADR-0003)', () => {
  it('passes a filtered env to execFile: no BRIDGE_TOKEN, PATH kept', async () => {
    vi.stubEnv('BRIDGE_TOKEN', 'secret-token')
    vi.stubEnv('LIVE_TEST_USER_A_PASSWORD', 'pw')
    vi.stubEnv('PATH', '/some/bin')
    execFile.mockImplementation((_bin, _args, _opts, cb) => cb(null, '2.1.333 (Claude Code)\n'))

    await expect(runVersion('claude', 5_000)).resolves.toContain('2.1.333')

    const opts = execFile.mock.calls[0]![2] as { env: NodeJS.ProcessEnv; shell: boolean }
    expect(opts.shell).toBe(false)
    expect(opts.env).toBeDefined()
    expect(opts.env).not.toHaveProperty('BRIDGE_TOKEN')
    expect(opts.env).not.toHaveProperty('LIVE_TEST_USER_A_PASSWORD')
    expect(opts.env.PATH).toBe('/some/bin')
  })
})

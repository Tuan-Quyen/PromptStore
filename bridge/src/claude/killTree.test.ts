import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { killTree } from './killTree'

afterEach(() => vi.unstubAllEnvs())

function fakeSpawn() {
  const tk = Object.assign(new EventEmitter(), { unref: vi.fn() })
  return { tk, spawn: vi.fn(() => tk) as unknown as typeof import('node:child_process').spawn }
}

describe('killTree', () => {
  it('win32: runs taskkill /PID <pid> /T /F with shell:false and a filtered env', () => {
    vi.stubEnv('BRIDGE_TOKEN', 'secret-token')
    vi.stubEnv('SYSTEMROOT', 'C:\\Windows')
    const { spawn, tk } = fakeSpawn()
    killTree(4242, { platform: 'win32', spawn })

    const [cmd, args, opts] = (spawn as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!
    expect(cmd).toBe('taskkill')
    expect(args).toEqual(['/PID', '4242', '/T', '/F'])
    expect(opts.shell).toBe(false)
    expect(opts.env).not.toHaveProperty('BRIDGE_TOKEN')
    expect(opts.env.SYSTEMROOT).toBe('C:\\Windows')
    expect(tk.unref).toHaveBeenCalled()
  })

  it('win32: a taskkill spawn error is swallowed', () => {
    const { spawn, tk } = fakeSpawn()
    killTree(1, { platform: 'win32', spawn })
    expect(() => tk.emit('error', new Error('ENOENT'))).not.toThrow()
  })

  it('posix: SIGKILL to the process group', () => {
    const kill = vi.fn()
    killTree(77, { platform: 'linux', kill })
    expect(kill).toHaveBeenCalledWith(-77, 'SIGKILL')
  })

  it('posix: falls back to the pid, and never throws if that fails too', () => {
    const kill = vi.fn(() => {
      throw new Error('ESRCH')
    })
    expect(() => killTree(77, { platform: 'linux', kill })).not.toThrow()
    expect(kill).toHaveBeenCalledWith(77, 'SIGKILL')
  })
})

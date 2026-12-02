import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadEnv } from './env'

const good = {
  BRIDGE_TOKEN: 'x'.repeat(32),
  BRIDGE_PORT: '8799',
  BRIDGE_ALLOWED_ORIGIN: 'http://localhost:5199',
}

describe('bridge loadEnv (PROM-E19)', () => {
  it('parses a valid env with defaults', () => {
    const env = loadEnv(good)
    expect(env.port).toBe(8799)
    expect(env.allowed.hosts).toEqual(['localhost:5199', '127.0.0.1:5199'])
    expect(env.claudeTimeoutMs).toBe(120_000)
    expect(env).not.toHaveProperty('claudeBin')
  })

  it.each(['BRIDGE_TOKEN', 'BRIDGE_PORT', 'BRIDGE_ALLOWED_ORIGIN'])('missing %s names the variable', (name) => {
    expect(() => loadEnv({ ...good, [name]: undefined })).toThrow(name)
  })

  it.each(['BRIDGE_TOKEN', 'BRIDGE_PORT', 'BRIDGE_ALLOWED_ORIGIN'])('blank %s names the variable', (name) => {
    expect(() => loadEnv({ ...good, [name]: '   ' })).toThrow(name)
  })

  it('rejects a token shorter than the minimum, naming BRIDGE_TOKEN', () => {
    expect(() => loadEnv({ ...good, BRIDGE_TOKEN: 'x'.repeat(31) })).toThrow('BRIDGE_TOKEN')
  })

  it('does not echo the token in the error', () => {
    const short = 'secret-short'
    expect(() => loadEnv({ ...good, BRIDGE_TOKEN: short })).toThrow(/^(?!.*secret-short)/)
  })

  it.each(['0', '65536', 'abc', '80.5', '-1'])('rejects BRIDGE_PORT %s', (port) => {
    expect(() => loadEnv({ ...good, BRIDGE_PORT: port })).toThrow('BRIDGE_PORT')
  })

  it('rejects a bad BRIDGE_ALLOWED_ORIGIN, naming it', () => {
    expect(() => loadEnv({ ...good, BRIDGE_ALLOWED_ORIGIN: 'http://evil.com:5199' })).toThrow('BRIDGE_ALLOWED_ORIGIN')
  })

  it.each(['http://localhost:8799', 'http://127.0.0.1:8799/'])(
    'rejects BRIDGE_PORT equal to the BRIDGE_ALLOWED_ORIGIN port (%s), naming BRIDGE_PORT',
    (origin) => {
      expect(() => loadEnv({ ...good, BRIDGE_ALLOWED_ORIGIN: origin })).toThrow('BRIDGE_PORT')
    },
  )

  it('reads the optional timeout and ignores a leftover CLAUDE_BIN', () => {
    const env = loadEnv({ ...good, BRIDGE_CLAUDE_TIMEOUT_MS: '5000', CLAUDE_BIN: 'C:\\npm\\claude.cmd' })
    expect(env.claudeTimeoutMs).toBe(5000)
    expect(env).not.toHaveProperty('claudeBin')
  })

  it('rejects a bad timeout', () => {
    expect(() => loadEnv({ ...good, BRIDGE_CLAUDE_TIMEOUT_MS: 'soon' })).toThrow('BRIDGE_CLAUDE_TIMEOUT_MS')
  })
})

describe('bridge loadEnv LIBRARY_EXTRA_PLUGIN_DIRS (LIB-AC29, LIB-E17)', () => {
  const a = path.resolve('extra-a')
  const b = path.resolve('extra-b')
  const sep = path.delimiter

  it.each([undefined, '', '   ', sep, `${sep}${sep}`])('unset or empty (%j) gives no dirs', (raw) => {
    expect(loadEnv({ ...good, LIBRARY_EXTRA_PLUGIN_DIRS: raw }).extraPluginDirs).toEqual([])
  })

  it('splits by the OS separator, keeping order (AC29)', () => {
    expect(loadEnv({ ...good, LIBRARY_EXTRA_PLUGIN_DIRS: `${a}${sep}${b}` }).extraPluginDirs).toEqual([a, b])
  })

  it('ignores empty segments and a trailing separator silently (E17)', () => {
    const raw = `${a}${sep}${sep}${b}${sep}`
    expect(loadEnv({ ...good, LIBRARY_EXTRA_PLUGIN_DIRS: raw }).extraPluginDirs).toEqual([a, b])
  })

  it('trims whitespace around segments', () => {
    expect(loadEnv({ ...good, LIBRARY_EXTRA_PLUGIN_DIRS: ` ${a} ${sep} ${b} ` }).extraPluginDirs).toEqual([a, b])
  })

  it.each(['relative/dir', './here', '..', 'plugins'])('a relative segment %s stops with an error naming the variable', (rel) => {
    expect(() => loadEnv({ ...good, LIBRARY_EXTRA_PLUGIN_DIRS: `${a}${sep}${rel}` })).toThrow('LIBRARY_EXTRA_PLUGIN_DIRS')
  })

  it('does not require the folders to exist (a missing one is only a scan skip)', () => {
    const missing = path.resolve('definitely-not-here-xyz')
    expect(loadEnv({ ...good, LIBRARY_EXTRA_PLUGIN_DIRS: missing }).extraPluginDirs).toEqual([missing])
  })
})

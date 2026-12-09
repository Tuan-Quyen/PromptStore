import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BRIDGE_DEFAULT_PORT, BRIDGE_TOKEN_MIN_LENGTH, DEV_SERVER_PORT, LEGACY_DEV_SERVER_PORT } from '@shared/constants'
import { ConfigError, findLegacyEnvNames, loadBridgeConfig, saveBridgeSettings } from './config'

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'bridge-config-'))
  file = path.join(dir, '.data', 'bridge.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const good = {
  version: 1,
  port: 8799,
  token: 'x'.repeat(40),
  allowedOrigin: 'http://localhost:5199',
  claudeTimeoutMs: 5000,
}

function write(value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

describe('loadBridgeConfig: first start (UISET-AC8)', () => {
  it('creates the file with defaults and a random token when missing', () => {
    const config = loadBridgeConfig(file)
    expect(existsSync(file)).toBe(true)
    expect(config.port).toBe(BRIDGE_DEFAULT_PORT)
    expect(config.allowedOrigin).toBe(`http://localhost:${DEV_SERVER_PORT}`)
    expect(config.claudeTimeoutMs).toBe(120_000)
    expect(config).not.toHaveProperty('extraPluginDirs')
    expect(JSON.parse(readFileSync(file, 'utf8'))).not.toHaveProperty('extraPluginDirs')
    expect(config.token).toMatch(/^[0-9a-f]{64}$/)
    expect(config.token.length).toBeGreaterThanOrEqual(BRIDGE_TOKEN_MIN_LENGTH)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ version: 1, token: config.token })
  })

  it('writes mode 0600 where the OS supports it', () => {
    loadBridgeConfig(file)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
  })

  it('keeps the same token on the second start', () => {
    const first = loadBridgeConfig(file)
    expect(loadBridgeConfig(file).token).toBe(first.token)
  })

  it('does not overwrite an existing valid file', () => {
    write(good)
    const config = loadBridgeConfig(file)
    expect(config).toMatchObject({ port: 8799, token: good.token, claudeTimeoutMs: 5000 })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(good)
  })

  it('leaves no temp file behind', () => {
    loadBridgeConfig(file)
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })
})

describe('loadBridgeConfig: dev origin is not the shared Vite default (UISET F1)', () => {
  it('uses a fixed port other than the Vite default 5173', () => {
    expect(DEV_SERVER_PORT).not.toBe(5173)
    expect(LEGACY_DEV_SERVER_PORT).toBe(5173)
  })

  it('migrates a file that still holds the old default origin, keeping every other field', () => {
    write({ ...good, allowedOrigin: 'http://localhost:5173' })
    const config = loadBridgeConfig(file)
    expect(config.allowedOrigin).toBe(`http://localhost:${DEV_SERVER_PORT}`)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ ...good, allowedOrigin: `http://localhost:${DEV_SERVER_PORT}` })
  })

  it('leaves a deliberately chosen origin alone', () => {
    write({ ...good, allowedOrigin: 'http://127.0.0.1:5173' })
    expect(loadBridgeConfig(file).allowedOrigin).toBe('http://127.0.0.1:5173')
    expect(JSON.parse(readFileSync(file, 'utf8')).allowedOrigin).toBe('http://127.0.0.1:5173')
  })
})

describe('loadBridgeConfig: tightens file mode on load (UISET F3)', () => {
  it.skipIf(process.platform === 'win32')('chmods an existing 0644 file to 0600', () => {
    write(good)
    chmodSync(file, 0o644)
    loadBridgeConfig(file)
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})

describe('loadBridgeConfig: a bad file stops naming the field (UISET-AC8)', () => {
  const bad: Array<[string, Record<string, unknown>]> = [
    ['port', { port: 0 }],
    ['port', { port: 65536 }],
    ['port', { port: '8799' }],
    ['port', { port: 5199 }], // equals the allowed origin port
    ['token', { token: 'x'.repeat(BRIDGE_TOKEN_MIN_LENGTH - 1) }],
    ['token', { token: undefined }],
    ['allowedOrigin', { allowedOrigin: 'http://evil.com:5199' }],
    ['allowedOrigin', { allowedOrigin: 5 }],
    ['claudeTimeoutMs', { claudeTimeoutMs: 999 }],
    ['claudeTimeoutMs', { claudeTimeoutMs: 3_600_001 }],
    ['claudeTimeoutMs', { claudeTimeoutMs: 1.5 }],
    ['version', { version: 2 }],
  ]

  it.each(bad)('names %s', (field, patch) => {
    write({ ...good, ...patch, port: patch.port ?? good.port })
    let thrown: unknown
    try {
      loadBridgeConfig(file)
    } catch (err) {
      thrown = err
    }
    expect(thrown).toBeInstanceOf(ConfigError)
    expect((thrown as Error).message).toContain(field)
    expect((thrown as Error).message).toContain('bridge.json')
  })

  it('does not echo the token in the error', () => {
    write({ ...good, token: 'secret-short' })
    expect(() => loadBridgeConfig(file)).toThrow(/^(?!.*secret-short)/s)
  })

  it('rejects malformed JSON, naming the file, and does not overwrite it', () => {
    write('{ not json')
    expect(() => loadBridgeConfig(file)).toThrow('bridge.json')
    expect(readFileSync(file, 'utf8')).toBe('{ not json')
  })

  it('rejects a file that is not an object', () => {
    write('[]')
    expect(() => loadBridgeConfig(file)).toThrow(ConfigError)
  })

  it('rejects an unknown key (a typo must not pass silently)', () => {
    write({ ...good, extraPlugnDirs: [] })
    expect(() => loadBridgeConfig(file)).toThrow('extraPlugnDirs')
  })
})

describe('loadBridgeConfig: the retired extraPluginDirs key (LMAN-AC20)', () => {
  it.each([
    ['a valid list', ['/some/dir']],
    ['a relative entry', ['relative/dir']],
    ['a wrong type', 'nope'],
  ])('ignores %s in an existing file: loads, no failure, file left as is', (_label, legacy) => {
    write({ ...good, extraPluginDirs: legacy })
    const before = readFileSync(file, 'utf8')
    const config = loadBridgeConfig(file)
    expect(config).toMatchObject({ port: 8799, token: good.token, claudeTimeoutMs: 5000 })
    expect(config).not.toHaveProperty('extraPluginDirs')
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('saveBridgeSettings keeps working on such a file and does not write the key back', () => {
    write({ ...good, extraPluginDirs: ['/some/dir'] })
    saveBridgeSettings({ claudeTimeoutMs: 7000 }, file)
    const after = JSON.parse(readFileSync(file, 'utf8'))
    expect(after).toEqual({ ...good, claudeTimeoutMs: 7000 })
  })
})

describe('findLegacyEnvNames', () => {
  it('lists only the leftover names, never their values', () => {
    const found = findLegacyEnvNames({
      BRIDGE_TOKEN: 'secret-value',
      BRIDGE_PORT: '8787',
      LIBRARY_EXTRA_PLUGIN_DIRS: '/x',
      OTHER: '1',
    })
    expect(found).toEqual(['BRIDGE_TOKEN', 'BRIDGE_PORT', 'LIBRARY_EXTRA_PLUGIN_DIRS'])
    expect(JSON.stringify(found)).not.toContain('secret-value')
  })

  it('covers all five legacy names and ignores blank ones', () => {
    const all = {
      BRIDGE_TOKEN: 'a',
      BRIDGE_PORT: 'b',
      BRIDGE_ALLOWED_ORIGIN: 'c',
      BRIDGE_CLAUDE_TIMEOUT_MS: 'd',
      LIBRARY_EXTRA_PLUGIN_DIRS: 'e',
    }
    expect(findLegacyEnvNames(all)).toHaveLength(5)
    expect(findLegacyEnvNames({ BRIDGE_TOKEN: '  ', BRIDGE_PORT: undefined })).toEqual([])
  })
})

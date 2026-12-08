import { describe, expect, it } from 'vitest'
import {
  adminEmailSha256,
  assertNoForbiddenViteVars,
  buildServerConfig,
  buildViteConfig,
  findForbiddenViteVars,
} from '../../vite.config'

// vite.config.ts reads nothing at import; `buildServerConfig` takes a plain object, so the real .env is never touched.
const TOKEN = 'fake-token-fake-token-fake-token-0123' // 37 chars, test only
const env = { BRIDGE_TOKEN: TOKEN, BRIDGE_PORT: '8787', BRIDGE_ALLOWED_ORIGIN: 'http://localhost:5173' }

describe('buildServerConfig (ADR-0002)', () => {
  it('derives host and port from BRIDGE_ALLOWED_ORIGIN with strictPort', () => {
    expect(buildServerConfig(env)).toMatchObject({ host: 'localhost', port: 5173, strictPort: true })
    expect(buildServerConfig({ ...env, BRIDGE_ALLOWED_ORIGIN: 'http://127.0.0.1:5200/' })).toMatchObject({
      host: '127.0.0.1',
      port: 5200,
    })
  })

  it('proxies /api to the bridge, keeps Host and injects the bearer token', () => {
    const proxy = buildServerConfig(env).proxy
    expect(proxy).toEqual({
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
        headers: { Authorization: `Bearer ${TOKEN}` },
      },
    })
  })

  it('trims surrounding whitespace from the token', () => {
    const proxy = buildServerConfig({ ...env, BRIDGE_TOKEN: `  ${TOKEN}  ` }).proxy as Record<string, { headers: object }>
    expect(proxy['/api'].headers).toEqual({ Authorization: `Bearer ${TOKEN}` })
  })

  it.each(['BRIDGE_TOKEN', 'BRIDGE_PORT', 'BRIDGE_ALLOWED_ORIGIN'])('throws naming %s when missing or blank', (name) => {
    expect(() => buildServerConfig({ ...env, [name]: undefined })).toThrow(`${name} is not set in .env`)
    expect(() => buildServerConfig({ ...env, [name]: '' })).toThrow(`${name} is not set in .env`)
    expect(() => buildServerConfig({ ...env, [name]: '   ' })).toThrow(`${name} is not set in .env`)
  })

  it('throws when the token is shorter than the minimum', () => {
    expect(() => buildServerConfig({ ...env, BRIDGE_TOKEN: 'a'.repeat(31) })).toThrow(
      'BRIDGE_TOKEN must be at least 32 characters',
    )
    expect(() => buildServerConfig({ ...env, BRIDGE_TOKEN: 'a'.repeat(32) })).not.toThrow()
  })

  it.each(['0', '65536', 'abc', '80.5'])('throws for BRIDGE_PORT %s', (port) => {
    expect(() => buildServerConfig({ ...env, BRIDGE_PORT: port })).toThrow('BRIDGE_PORT')
  })

  it.each(['http://localhost:8787', 'http://127.0.0.1:8787/'])(
    'throws naming BRIDGE_PORT when it equals the BRIDGE_ALLOWED_ORIGIN port (%s)',
    (origin) => {
      expect(() => buildServerConfig({ ...env, BRIDGE_ALLOWED_ORIGIN: origin })).toThrow('BRIDGE_PORT')
    },
  )

  it('throws naming BRIDGE_ALLOWED_ORIGIN for a bad origin', () => {
    expect(() => buildServerConfig({ ...env, BRIDGE_ALLOWED_ORIGIN: 'http://example.com:5173' })).toThrow(
      'BRIDGE_ALLOWED_ORIGIN',
    )
  })
})

describe('adminEmailSha256 (injected as VITE_ADMIN_EMAIL_SHA256)', () => {
  const SHA = 'a5f52d14c3fc8186621560096e5d59e6244a40efd78c497223a37d64a98103e3' // sha256('admin@example.test')

  it('hashes the trimmed, lower-cased email and never contains it', () => {
    const out = adminEmailSha256({ ADMIN_EMAIL: '  Admin@Example.TEST ' })
    expect(out).toBe(SHA)
    expect(out).not.toContain('admin')
  })

  it('maps a blank or missing email to "" and a malformed one to "invalid" (config-error screen, fail closed)', () => {
    expect(adminEmailSha256({})).toBe('')
    expect(adminEmailSha256({ ADMIN_EMAIL: '   ' })).toBe('')
    expect(adminEmailSha256({ ADMIN_EMAIL: 'admin' })).toBe('invalid')
  })

  it('ignores the old VITE_ADMIN_EMAIL name', () => {
    expect(adminEmailSha256({ VITE_ADMIN_EMAIL: 'admin@example.test' })).toBe('')
  })
})

describe('assertNoForbiddenViteVars (F1: Vite serves every VITE_* var to the browser)', () => {
  const allowed = { VITE_SUPABASE_URL: 'u', VITE_SUPABASE_PUBLISHABLE_KEY: 'k', VITE_ADMIN_EMAIL_SHA256: 'h', ADMIN_PASSWORD: 'p' }

  it('accepts the allowlist and any non-VITE_ variable', () => {
    expect(() => assertNoForbiddenViteVars(allowed)).not.toThrow()
    expect(findForbiddenViteVars({})).toEqual([])
  })

  it('throws naming every leaked variable, sorted, and never its value', () => {
    const secret = 'super-secret-value-123'
    const leaked = { ...allowed, VITE_ADMIN_PASSWORD: secret, VITE_ADMIN_EMAIL: 'admin@example.test' }
    let message = ''
    try {
      assertNoForbiddenViteVars(leaked)
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toContain('VITE_ADMIN_EMAIL, VITE_ADMIN_PASSWORD')
    expect(message).toMatch(/rename|remove/i)
    expect(message).not.toContain(secret)
    expect(message).not.toContain('admin@example.test')
  })

  it('names the new variable when the old VITE_SUPABASE_ANON_KEY is still set (name only, never the value)', () => {
    const secret = 'old-key-value-456'
    let message = ''
    try {
      assertNoForbiddenViteVars({ ...allowed, VITE_SUPABASE_ANON_KEY: secret })
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toContain('VITE_SUPABASE_ANON_KEY')
    expect(message).toContain('Rename VITE_SUPABASE_ANON_KEY to VITE_SUPABASE_PUBLISHABLE_KEY')
    expect(message).not.toContain(secret)
  })

  // Regression (r2 F1): Vite's own internal names must not fail legit setups.
  it('tolerates VITE_CJS_TRACE set in the shell (repro 1)', () => {
    expect(findForbiddenViteVars({ ...allowed, VITE_CJS_TRACE: 'true' })).toEqual([])
    expect(() => assertNoForbiddenViteVars({ ...allowed, VITE_CJS_TRACE: 'true' })).not.toThrow()
  })

  it('tolerates VITE_USER_NODE_ENV that Vite writes when NODE_ENV is set in .env (repro 2)', () => {
    expect(findForbiddenViteVars({ ...allowed, VITE_USER_NODE_ENV: 'development' })).toEqual([])
    expect(() => assertNoForbiddenViteVars({ ...allowed, VITE_USER_NODE_ENV: 'development' })).not.toThrow()
  })

  it.each([
    'VITE_CJS_IGNORE_WARNING',
    'VITE_CONFIG_NATIVE_IGNORE_WARNING',
    'VITE_DEBUG_FILTER',
    'VITE_DEPRECATION_TRACE',
  ])('tolerates Vite-internal %s but still rejects app secrets next to it', (name) => {
    expect(findForbiddenViteVars({ [name]: '1' })).toEqual([])
    expect(findForbiddenViteVars({ [name]: '1', VITE_ADMIN_PASSWORD: 'x' })).toEqual(['VITE_ADMIN_PASSWORD'])
  })

  it('also rejects blank VITE_ variables and similarly named ones', () => {
    expect(findForbiddenViteVars({ VITE_FOO: '', VITE_SUPABASE_URL_X: 'x', MY_VITE_Y: 'y' })).toEqual(['VITE_FOO', 'VITE_SUPABASE_URL_X'])
  })
})

describe('buildViteConfig: bridge only for the dev server (ADR-0009)', () => {
  const publicEnv = { VITE_SUPABASE_URL: 'u', VITE_SUPABASE_PUBLISHABLE_KEY: 'k', ADMIN_EMAIL: 'admin@example.test' }

  it('build without BRIDGE_* env does not throw, sets __BRIDGE_ENABLED__ false and has no server', () => {
    const config = buildViteConfig({ command: 'build', mode: 'production' }, publicEnv)
    expect(config.define).toMatchObject({ __BRIDGE_ENABLED__: 'false' })
    expect(config.server).toBeUndefined()
  })

  it('build stays hosted even with BRIDGE_* set and in mode development', () => {
    const config = buildViteConfig({ command: 'build', mode: 'development' }, { ...publicEnv, ...env })
    expect(config.define).toMatchObject({ __BRIDGE_ENABLED__: 'false' })
    expect(config.server).toBeUndefined()
  })

  it('vite preview of a build is hosted too: no bridge, no BRIDGE_* needed', () => {
    const config = buildViteConfig({ command: 'serve', mode: 'production', isPreview: true }, publicEnv)
    expect(config.define).toMatchObject({ __BRIDGE_ENABLED__: 'false' })
    expect(config.server).toBeUndefined()
  })

  it('dev server enables the bridge and builds the proxy config', () => {
    const config = buildViteConfig({ command: 'serve', mode: 'development' }, { ...publicEnv, ...env })
    expect(config.define).toMatchObject({ __BRIDGE_ENABLED__: 'true' })
    expect(config.server).toMatchObject({ host: 'localhost', port: 5173, strictPort: true })
  })

  it('dev server still throws naming a missing BRIDGE_* variable', () => {
    expect(() => buildViteConfig({ command: 'serve', mode: 'development' }, publicEnv)).toThrow('BRIDGE_TOKEN is not set in .env')
  })

  it('keeps the admin hash define and the VITE_ guard in every mode', () => {
    expect(buildViteConfig({ command: 'build', mode: 'production' }, publicEnv).define).toMatchObject({
      'import.meta.env.VITE_ADMIN_EMAIL_SHA256': JSON.stringify(adminEmailSha256(publicEnv)),
    })
    expect(() => buildViteConfig({ command: 'build', mode: 'production' }, { ...publicEnv, VITE_ADMIN_PASSWORD: 'x' })).toThrow(
      'VITE_ADMIN_PASSWORD',
    )
  })
})

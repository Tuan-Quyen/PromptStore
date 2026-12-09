import { describe, expect, it } from 'vitest'
import {
  assertNoForbiddenViteVars,
  buildServerConfig,
  buildViteConfig,
  findForbiddenViteVars,
} from '../../vite.config'
import { DEV_SERVER_PORT } from '../../shared/constants'

// vite.config.ts reads nothing at import; its builders take a plain object, so the real .env is never touched.
describe('buildServerConfig (ADR-0010: no proxy, no BRIDGE_*)', () => {
  it('takes host and port from the shared constants with strictPort', () => {
    expect(buildServerConfig()).toEqual({ host: 'localhost', port: DEV_SERVER_PORT, strictPort: true })
  })

  it('has no /api proxy and no token anywhere', () => {
    const server = buildServerConfig()
    expect(server.proxy).toBeUndefined()
    expect(JSON.stringify(server)).not.toMatch(/Bearer|token|Authorization/i)
  })

  it('ignores BRIDGE_* variables: the config is the same with or without them', () => {
    const dev = { command: 'serve', mode: 'development' } as const
    const bridgeEnv = { BRIDGE_TOKEN: 'x'.repeat(40), BRIDGE_PORT: '9', BRIDGE_ALLOWED_ORIGIN: 'http://127.0.0.1:5200' }
    expect(buildViteConfig(dev, bridgeEnv).server).toEqual(buildViteConfig(dev, {}).server)
  })
})

describe('assertNoForbiddenViteVars (F1: Vite serves every VITE_* var to the browser)', () => {
  const allowed = { VITE_SUPABASE_URL: 'u', VITE_SUPABASE_PUBLISHABLE_KEY: 'k', ADMIN_PASSWORD: 'p' }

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
    const config = buildViteConfig({ command: 'build', mode: 'development' }, { ...publicEnv, BRIDGE_TOKEN: 'x', BRIDGE_PORT: '1' })
    expect(config.define).toMatchObject({ __BRIDGE_ENABLED__: 'false' })
    expect(config.server).toBeUndefined()
  })

  it('vite preview of a build is hosted too: no bridge, no BRIDGE_* needed', () => {
    const config = buildViteConfig({ command: 'serve', mode: 'production', isPreview: true }, publicEnv)
    expect(config.define).toMatchObject({ __BRIDGE_ENABLED__: 'false' })
    expect(config.server).toBeUndefined()
  })

  it('dev server enables the bridge flag and sets host and port, no proxy', () => {
    const config = buildViteConfig({ command: 'serve', mode: 'development' }, { ...publicEnv, BRIDGE_TOKEN: 'x', BRIDGE_PORT: '1' })
    expect(config.define).toMatchObject({ __BRIDGE_ENABLED__: 'true' })
    expect(config.server).toEqual({ host: 'localhost', port: DEV_SERVER_PORT, strictPort: true })
  })

  it('dev server starts with no BRIDGE_* variables at all (they live in .data/bridge.json)', () => {
    expect(() => buildViteConfig({ command: 'serve', mode: 'development' }, publicEnv)).not.toThrow()
  })

  it('defines no admin value and keeps the VITE_ guard in every mode (UISET-AC8)', () => {
    const { define } = buildViteConfig({ command: 'build', mode: 'production' }, publicEnv)
    expect(Object.keys(define ?? {})).toEqual(['__BRIDGE_ENABLED__'])
    expect(JSON.stringify(define)).not.toContain('ADMIN')
    expect(() => buildViteConfig({ command: 'build', mode: 'production' }, { ...publicEnv, VITE_ADMIN_PASSWORD: 'x' })).toThrow(
      'VITE_ADMIN_PASSWORD',
    )
  })

  it('builds with no ADMIN_EMAIL at all and refuses a leftover VITE_ADMIN_EMAIL_SHA256', () => {
    const { ADMIN_EMAIL: _unused, ...noAdmin } = publicEnv
    void _unused
    expect(() => buildViteConfig({ command: 'build', mode: 'production' }, noAdmin)).not.toThrow()
    expect(() => buildViteConfig({ command: 'build', mode: 'production' }, { ...noAdmin, VITE_ADMIN_EMAIL_SHA256: 'h' })).toThrow(
      'VITE_ADMIN_EMAIL_SHA256',
    )
  })
})

import { describe, expect, it } from 'vitest'
import { ConfigError, envResult, getEnv, readEnv } from './env'

const SHA = 'a5f52d14c3fc8186621560096e5d59e6244a40efd78c497223a37d64a98103e3' // sha256('admin@example.test')

const valid = {
  VITE_SUPABASE_URL: 'https://abc.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'anon',
  VITE_ADMIN_EMAIL_SHA256: SHA,
}

describe('readEnv (PROM-E19)', () => {
  it('parses a complete env and keeps the trimmed admin hash', () => {
    expect(readEnv({ ...valid, VITE_ADMIN_EMAIL_SHA256: ` ${SHA} ` })).toEqual({
      ok: true,
      env: { supabaseUrl: 'https://abc.supabase.co', supabasePublishableKey: 'anon', adminEmailSha256: SHA },
    })
  })

  it.each([
    ['VITE_SUPABASE_URL', 'VITE_SUPABASE_URL'],
    ['VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY'],
    ['ADMIN_EMAIL', 'VITE_ADMIN_EMAIL_SHA256'],
  ])('names %s when missing', (name, key) => {
    const result = readEnv({ ...valid, [key]: undefined })
    expect(result).toMatchObject({ ok: false, error: { variable: name, message: `${name} is not set in .env` } })
    if (!result.ok) expect(result.error).toBeInstanceOf(ConfigError)
  })

  it.each(['', '   ', 42, null])('treats %j as not set (no silent open access)', (blank) => {
    const result = readEnv({ ...valid, VITE_ADMIN_EMAIL_SHA256: blank })
    expect(result).toMatchObject({ ok: false, error: { variable: 'ADMIN_EMAIL' } })
  })

  it('reports the first bad variable in a fixed order', () => {
    expect(readEnv({})).toMatchObject({ ok: false, error: { variable: 'VITE_SUPABASE_URL' } })
    expect(readEnv({ VITE_SUPABASE_URL: valid.VITE_SUPABASE_URL })).toMatchObject({
      ok: false,
      error: { variable: 'VITE_SUPABASE_PUBLISHABLE_KEY' },
    })
  })

  it('names a malformed value', () => {
    expect(readEnv({ ...valid, VITE_SUPABASE_URL: 'not a url' })).toMatchObject({
      ok: false,
      error: { variable: 'VITE_SUPABASE_URL', message: 'VITE_SUPABASE_URL in .env is not valid' },
    })
    // Not a SHA-256 hex: vite.config.ts injects 'invalid' for a malformed ADMIN_EMAIL; a plain email never passes.
    for (const bad of ['invalid', 'admin@example.test', SHA.slice(1)]) {
      expect(readEnv({ ...valid, VITE_ADMIN_EMAIL_SHA256: bad })).toMatchObject({
        ok: false,
        error: { variable: 'ADMIN_EMAIL', message: 'ADMIN_EMAIL in .env is not valid' },
      })
    }
  })
})

describe('test env', () => {
  it('loads the fake VITE_* values pinned by vitest.config.ts', () => {
    expect(envResult.ok).toBe(true)
    expect(getEnv()).toMatchObject({ supabaseUrl: 'http://127.0.0.1:9', adminEmailSha256: SHA })
  })
})

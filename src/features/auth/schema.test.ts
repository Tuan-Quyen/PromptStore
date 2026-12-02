import { describe, expect, it, vi } from 'vitest'
import { hashEmail, isAdminEmail, loginSchema, safeNext } from './schema'

describe('safeNext (PROM-AC5)', () => {
  it.each(['/prompts/x', '/prompts?view=favorites', '/generator/abc#top', '/', '/prompts/new'])('keeps %s', (next) => {
    expect(safeNext(next)).toBe(next)
  })

  it.each([
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    'http://evil.com/prompts',
    'javascript:alert(1)',
    '/prompts\\..\\evil',
    '/\t/evil.com',
    '/\n/evil.com',
    'prompts',
    '',
    ' /prompts',
  ])('falls back to /prompts for %j', (next) => {
    expect(safeNext(next)).toBe('/prompts')
  })

  it('falls back when next is missing', () => {
    expect(safeNext(null)).toBe('/prompts')
    expect(safeNext(undefined)).toBe('/prompts')
  })
})

const ADMIN_SHA = 'a5f52d14c3fc8186621560096e5d59e6244a40efd78c497223a37d64a98103e3' // sha256('admin@example.test')

describe('hashEmail', () => {
  it('is the SHA-256 hex of the trimmed, lower-cased email (jsdom has crypto.subtle)', async () => {
    expect(await hashEmail('admin@example.test')).toBe(ADMIN_SHA)
    expect(await hashEmail('  Admin@Example.TEST ')).toBe(ADMIN_SHA)
  })
})

describe('isAdminEmail (PROM-AC2, AC4, E19)', () => {
  it('matches case-insensitively and ignores surrounding spaces', async () => {
    expect(await isAdminEmail('Admin@Example.TEST', ADMIN_SHA)).toBe(true)
    expect(await isAdminEmail(' admin@example.test ', ADMIN_SHA.toUpperCase())).toBe(true)
  })

  it('rejects another account', async () => {
    expect(await isAdminEmail('other@example.test', ADMIN_SHA)).toBe(false)
  })

  it('does not accept the plain email as the configured value', async () => {
    expect(await isAdminEmail('admin@example.test', 'admin@example.test')).toBe(false)
  })

  it.each([undefined, null, '', '   '])('fails closed when the admin hash is %j', async (admin) => {
    expect(await isAdminEmail('admin@example.test', admin)).toBe(false)
    expect(await isAdminEmail(admin, admin)).toBe(false)
  })

  it.each([undefined, null, '', '   '])('fails closed when the user has no email (%j)', async (email) => {
    expect(await isAdminEmail(email, ADMIN_SHA)).toBe(false)
  })

  it('fails closed when hashing is unavailable', async () => {
    vi.stubGlobal('crypto', {})
    try {
      expect(await isAdminEmail('admin@example.test', ADMIN_SHA)).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('loginSchema (PROM-AC3)', () => {
  const messages = (input: unknown) => {
    const result = loginSchema.safeParse(input)
    return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
  }

  it('accepts a valid pair', () => {
    expect(loginSchema.safeParse({ email: ' a@b.co ', password: 'x' })).toMatchObject({
      success: true,
      data: { email: 'a@b.co' },
    })
  })

  it('names each field error', () => {
    expect(messages({ email: '', password: '' })).toEqual([
      'email: Enter your email',
      'password: Enter your password',
    ])
    expect(messages({ email: '   ', password: 'x' })).toEqual(['email: Enter your email'])
    expect(messages({ email: 'not-an-email', password: 'x' })).toEqual(['email: Enter a valid email'])
  })
})

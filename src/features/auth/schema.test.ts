import { describe, expect, it } from 'vitest'
import { isAdminUser, loginSchema, safeNext } from './schema'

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

describe('isAdminUser (UISET-AC8: admin by account role, not by email)', () => {
  it('is true only for app_metadata.role === "admin"', () => {
    expect(isAdminUser({ app_metadata: { role: 'admin' } })).toBe(true)
    expect(isAdminUser({ app_metadata: { provider: 'email', role: 'admin' } })).toBe(true)
  })

  it('does not look at the email', () => {
    expect(isAdminUser({ email: 'admin@example.test', app_metadata: {} })).toBe(false)
    expect(isAdminUser({ email: 'other@example.test', app_metadata: { role: 'admin' } })).toBe(true)
  })

  it.each([undefined, null, 'admin', 1, true, [], {}, { role: 'Admin' }, { role: 'ADMIN ' }, { role: ['admin'] }, { role: null }])(
    'fails closed for app_metadata %j',
    (app_metadata) => {
      expect(isAdminUser({ app_metadata })).toBe(false)
    },
  )

  it('ignores user_metadata, which the user can write themselves', () => {
    expect(isAdminUser({ user_metadata: { role: 'admin' }, app_metadata: {} } as never)).toBe(false)
  })

  it.each([undefined, null])('fails closed for user %j', (user) => {
    expect(isAdminUser(user)).toBe(false)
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

import { describe, expect, it } from 'vitest'

// Canary (spec-1): `npm test` must never read .env; the fakes from vitest.config.ts win.
describe('test env isolation', () => {
  it('pins the fake VITE_* values, not the real project', () => {
    expect(import.meta.env.VITE_SUPABASE_URL).toBe('http://127.0.0.1:9')
    expect(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY).toBe('test-publishable-key')
    // The admin gate is an account role: no admin value, plain or hashed, exists in the client env.
    expect(import.meta.env.VITE_ADMIN_EMAIL_SHA256).toBeUndefined()
    expect(import.meta.env.VITE_ADMIN_EMAIL).toBeUndefined()
  })
})

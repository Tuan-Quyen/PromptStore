import { describe, expect, it } from 'vitest'

// Canary (spec-1): `npm test` must never read .env; the fakes from vitest.config.ts win.
describe('test env isolation', () => {
  it('pins the fake VITE_* values, not the real project', () => {
    expect(import.meta.env.VITE_SUPABASE_URL).toBe('http://127.0.0.1:9')
    expect(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY).toBe('test-publishable-key')
    // sha256('admin@example.test'); the plain email must not exist in the client env at all.
    expect(import.meta.env.VITE_ADMIN_EMAIL_SHA256).toBe(
      'a5f52d14c3fc8186621560096e5d59e6244a40efd78c497223a37d64a98103e3',
    )
    expect(import.meta.env.VITE_ADMIN_EMAIL).toBeUndefined()
  })
})

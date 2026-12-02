import { describe, expect, it } from 'vitest'
import { BRIDGE_TOKEN_MIN_LENGTH } from '@shared/constants'

// Canary (spec-10): the `bridge` project pins fake BRIDGE_* values, so a shell export cannot leak in.
describe('bridge test env isolation', () => {
  it('pins the fake BRIDGE_* values', () => {
    expect(process.env.BRIDGE_TOKEN).toBe('test-bridge-token')
    expect(process.env.BRIDGE_PORT).toBe('8799')
    expect(process.env.BRIDGE_ALLOWED_ORIGIN).toBe('http://localhost:5199')
  })

  it('keeps the fake token unusable (shorter than the real minimum)', () => {
    expect(process.env.BRIDGE_TOKEN!.length).toBeLessThan(BRIDGE_TOKEN_MIN_LENGTH)
  })

  it('pins fake VITE_* values too', () => {
    expect(process.env.VITE_SUPABASE_URL).toBe('http://127.0.0.1:9')
  })
})

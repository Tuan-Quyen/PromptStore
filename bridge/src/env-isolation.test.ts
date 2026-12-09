import { describe, expect, it } from 'vitest'

// Canary (spec-10): the `bridge` project pins fake VITE_* values, so a shell export or .env cannot leak in.
// The bridge itself reads no env settings any more: its config is .data/bridge.json (tests use BRIDGE_CONFIG_PATH).
describe('bridge test env isolation', () => {
  it('pins fake VITE_* values', () => {
    expect(process.env.VITE_SUPABASE_URL).toBe('http://127.0.0.1:9')
  })
})

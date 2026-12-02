import { describe, expect, it } from 'vitest'
import { cn } from '@/lib/utils'
import { BRIDGE_TOKEN_MIN_LENGTH } from '@shared/constants'

// R4: both aliases resolve in Vitest (jsdom side); the bridge side is in bridge/src/env-isolation.test.ts.
describe('path aliases', () => {
  it('resolves @shared/* from src', () => {
    expect(BRIDGE_TOKEN_MIN_LENGTH).toBe(32)
  })

  it('resolves @/* from src', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4')
  })
})

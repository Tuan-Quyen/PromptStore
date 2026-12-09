import { describe, expect, it, vi } from 'vitest'
import { getBuildDefaults, readBuildDefaults } from './env'

const valid = {
  VITE_SUPABASE_URL: 'https://abc.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'anon',
}

describe('readBuildDefaults (UISET-AC8: build-time values are optional defaults)', () => {
  it('returns both values trimmed, and no admin value (UISET-AC8)', () => {
    expect(readBuildDefaults({ ...valid, VITE_SUPABASE_PUBLISHABLE_KEY: ' anon ' })).toEqual({
      supabaseUrl: 'https://abc.supabase.co',
      supabasePublishableKey: 'anon',
    })
  })

  it.each(['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'])('is null when %s is missing or blank', (key) => {
    expect(readBuildDefaults({ ...valid, [key]: undefined })).toBeNull()
    expect(readBuildDefaults({ ...valid, [key]: '   ' })).toBeNull()
  })

  it('is null for an empty source and for non-string values', () => {
    expect(readBuildDefaults({})).toBeNull()
    expect(readBuildDefaults({ ...valid, VITE_SUPABASE_URL: 42 })).toBeNull()
  })
})

describe('getBuildDefaults', () => {
  it('reads the fake VITE_* values pinned by vitest.config.ts', () => {
    expect(getBuildDefaults()).toEqual({
      supabaseUrl: 'http://127.0.0.1:9',
      supabasePublishableKey: 'test-publishable-key',
    })
  })

  it('reads at call time, so a blank value means no default (first run)', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    expect(getBuildDefaults()).toBeNull()
  })
})

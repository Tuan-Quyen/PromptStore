import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn(() => ({ marker: 'client' })) }))

describe('supabase client', () => {
  it('is built from the validated env with a persisted, auto-refreshed session (PROM-AC2)', async () => {
    const { supabase } = await import('./supabase')
    expect(supabase).toEqual({ marker: 'client' })
    expect(createClient).toHaveBeenCalledWith(
      'http://127.0.0.1:9',
      'test-publishable-key',
      expect.objectContaining({ auth: expect.objectContaining({ persistSession: true, autoRefreshToken: true }) }),
    )
  })
})

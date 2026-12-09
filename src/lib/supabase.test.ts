import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn(() => ({ marker: 'client' })) }))

beforeEach(() => {
  vi.resetModules()
  vi.mocked(createClient).mockClear()
  localStorage.clear()
})

describe('supabase client', () => {
  it('is built from the resolved build default with a persisted, auto-refreshed session (PROM-AC2)', async () => {
    const { supabase } = await import('./supabase')
    expect(supabase).toEqual({ marker: 'client' })
    expect(createClient).toHaveBeenCalledWith(
      'http://127.0.0.1:9',
      'test-publishable-key',
      expect.objectContaining({ auth: expect.objectContaining({ persistSession: true, autoRefreshToken: true }) }),
    )
  })

  it('prefers the connection saved in this browser (UISET-AC8)', async () => {
    localStorage.setItem(
      'promptstore.supabase',
      JSON.stringify({ url: 'https://abcd.supabase.co', publishableKey: 'sb_publishable_saved' }),
    )
    await import('./supabase')
    expect(createClient).toHaveBeenCalledWith('https://abcd.supabase.co', 'sb_publishable_saved', expect.anything())
  })

  it('throws at import when nothing is configured: the entry must show the connect screen first', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    await expect(import('./supabase')).rejects.toThrow(/not configured/i)
  })
})

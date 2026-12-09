import { screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// No mock of `@/lib/supabase` on purpose: it throws at import when nothing is configured, which is exactly
// what the entry must avoid by resolving the connection first (UISET-AC8).

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  document.body.innerHTML = '<div id="root"></div>'
  // The unit project has no BRIDGE_* and a fake Supabase URL: keep the health call off the network.
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 502 })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
})

describe('main.tsx entry', () => {
  it.each(['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'])(
    'with %s blank and nothing saved, shows the Connect screen, not the sign-in form (UISET-AC8)',
    async (key) => {
      vi.stubEnv(key, '')
      await import('./main')
      expect(await screen.findByRole('heading', { name: 'Connect to Supabase' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled()
      expect(screen.getByLabelText('Email')).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled()
      expect(screen.queryByText(/Configuration error/)).not.toBeInTheDocument()
    },
  )

  it('with no build default but a saved connection, renders the app (UISET-AC8)', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')
    localStorage.setItem(
      'promptstore.supabase',
      JSON.stringify({ url: 'http://127.0.0.1:9', publishableKey: 'sb_publishable_saved' }),
    )
    await import('./main')
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
  })

  it('a valid build default renders the app: signed out lands on the sign-in form', async () => {
    await import('./main')
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(screen.queryByRole('heading', { name: 'Connect to Supabase' })).not.toBeInTheDocument()
  })
})

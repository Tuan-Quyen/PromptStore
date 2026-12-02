import { screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// No mock of `@/lib/supabase` on purpose: it throws at import when the env is bad, which is exactly
// what the entry must avoid by checking the env first (PROM-E19).

beforeEach(() => {
  vi.resetModules()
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
  it.each([
    ['VITE_SUPABASE_URL', 'VITE_SUPABASE_URL'],
    ['VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY'],
    ['ADMIN_EMAIL', 'VITE_ADMIN_EMAIL_SHA256'],
  ])(
    'a missing %s shows the config-error screen naming it, with no sign-in form (PROM-E19)',
    async (name, key) => {
      vi.stubEnv(key, '')
      await import('./main')
      expect(await screen.findByRole('heading', { name: `Configuration error: ${name} is not set in .env` })).toBeInTheDocument()
      expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
    },
  )

  it('a valid env renders the app: signed out lands on the sign-in form', async () => {
    await import('./main')
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(screen.queryByText(/Configuration error/)).not.toBeInTheDocument()
  })
})

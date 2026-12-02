import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from './AuthProvider'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from './fakeSupabase'
import { useAuth } from './useAuth'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('./fakeSupabase')).fakeSupabase }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

function Probe() {
  const { status, user, error, signIn, signOut } = useAuth()
  return (
    <div>
      <p data-testid="status">{status}</p>
      <p data-testid="email">{user?.email ?? 'none'}</p>
      <p data-testid="error">{error ?? 'none'}</p>
      <button onClick={() => void signIn(' Admin@Example.test ', 'pw')}>in</button>
      <button onClick={() => void signOut()}>out</button>
    </div>
  )
}

const renderProbe = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  )
const status = () => screen.getByTestId('status').textContent
const authError = () => screen.getByTestId('error').textContent

beforeEach(() => {
  fakeSupabase.reset()
  vi.mocked(toast.error).mockClear()
})

describe('session restore (PROM-AC2)', () => {
  it('starts loading, then signedOut when nothing is persisted', async () => {
    renderProbe()
    expect(status()).toBe('loading')
    await waitFor(() => expect(status()).toBe('signedOut'))
  })

  it('restores a persisted admin session after reload', async () => {
    fakeSupabase.initialSession = makeSession('ADMIN@example.test')
    renderProbe()
    await waitFor(() => expect(status()).toBe('admin'))
    expect(screen.getByTestId('email').textContent).toBe('ADMIN@example.test')
  })

  it('refuses a persisted non-admin session: signed out, error set', async () => {
    fakeSupabase.initialSession = makeSession('other@example.test')
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    expect(authError()).toBe('not_allowed')
    await waitFor(() => expect(fakeSupabase.auth.signOut).toHaveBeenCalled())
  })

  it.each([undefined, ''])('fails closed for a session user with email %j', async (email) => {
    fakeSupabase.initialSession = makeSession(email)
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    expect(screen.getByTestId('email').textContent).toBe('none')
  })

  it('unsubscribes on unmount', async () => {
    const { unmount } = renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    unmount()
    expect(() => fakeSupabase.emit('SIGNED_IN', makeSession(ADMIN_EMAIL))).not.toThrow()
  })
})

describe('signIn', () => {
  it('admin (case-insensitive, trimmed email): becomes admin', async () => {
    fakeSupabase.auth.signInWithPassword.mockResolvedValue({
      data: { user: { id: 'user-1', email: ADMIN_EMAIL } },
      error: null,
    })
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    await userEvent.click(screen.getByText('in'))
    await waitFor(() => expect(status()).toBe('admin'))
    expect(fakeSupabase.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'Admin@Example.test', password: 'pw' })
  })

  it('non-admin (PROM-AC4): signed out at once, not_allowed, no data request', async () => {
    fakeSupabase.auth.signInWithPassword.mockResolvedValue({
      data: { user: { id: 'user-2', email: 'other@example.test' } },
      error: null,
    })
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    await userEvent.click(screen.getByText('in'))
    await waitFor(() => expect(authError()).toBe('not_allowed'))
    expect(status()).toBe('signedOut')
    expect(fakeSupabase.auth.signOut).toHaveBeenCalled()
    expect(fakeSupabase.from).not.toHaveBeenCalled()
    expect(fakeSupabase.rpc).not.toHaveBeenCalled()
  })

  it('non-admin SIGNED_IN event never reaches admin, even before signIn resolves', async () => {
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    // The hash check is async: the status never leaves signedOut while it runs, and the refusal follows it.
    await act(async () => fakeSupabase.emit('SIGNED_IN', makeSession('other@example.test')))
    expect(status()).toBe('signedOut')
    await waitFor(() => expect(authError()).toBe('not_allowed'))
  })

  it.each([
    ['invalid credentials', new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'), 'invalid_credentials'],
    ['network failure', new AuthRetryableFetchError('fetch failed', 0), 'network'],
    ['other failure', new AuthApiError('Too many requests', 429, 'over_request_rate_limit'), 'unknown'],
  ])('maps %s to %s (PROM-AC3)', async (_name, err, expected) => {
    fakeSupabase.auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: err })
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    await userEvent.click(screen.getByText('in'))
    await waitFor(() => expect(authError()).toBe(expected))
    expect(status()).toBe('signedOut')
  })
})

describe('signOut and expiry', () => {
  it('user sign out (PROM-AC6): signedOut, local scope, no expiry toast', async () => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderProbe()
    await waitFor(() => expect(status()).toBe('admin'))
    await userEvent.click(screen.getByText('out'))
    await waitFor(() => expect(status()).toBe('signedOut'))
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('sign out still clears the session when Supabase fails', async () => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderProbe()
    await waitFor(() => expect(status()).toBe('admin'))
    fakeSupabase.auth.signOut.mockResolvedValue({ error: new Error('offline') })
    await userEvent.click(screen.getByText('out'))
    await waitFor(() => expect(status()).toBe('signedOut'))
  })

  it('unprompted SIGNED_OUT while admin (refresh failed) shows the expired toast (PROM-AC7)', async () => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderProbe()
    await waitFor(() => expect(status()).toBe('admin'))
    act(() => fakeSupabase.emit('SIGNED_OUT', null))
    expect(status()).toBe('signedOut')
    expect(toast.error).toHaveBeenCalledWith('Session expired. Sign in again.')
  })

  it('stale-event guard (F4): a slow admin hash cannot overwrite a newer SIGNED_OUT', async () => {
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    const realDigest = crypto.subtle.digest.bind(crypto.subtle)
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const spy = vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
      await gate
      return realDigest(...args)
    })
    try {
      act(() => fakeSupabase.emit('SIGNED_IN', makeSession(ADMIN_EMAIL))) // hash pending
      act(() => fakeSupabase.emit('SIGNED_OUT', null)) // newer event, resolves at once
      expect(status()).toBe('signedOut')
      await act(async () => {
        release()
        await gate
      })
      await act(async () => {})
      expect(status()).toBe('signedOut')
    } finally {
      spy.mockRestore()
    }
  })

  it('signOut (F5) invalidates a pending admin hash so it cannot restore admin', async () => {
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    const realDigest = crypto.subtle.digest.bind(crypto.subtle)
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    fakeSupabase.auth.signOut.mockResolvedValue({ error: null }) // no SIGNED_OUT event: only signOut() itself must guard
    const spy = vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
      await gate
      return realDigest(...args)
    })
    try {
      act(() => fakeSupabase.emit('SIGNED_IN', makeSession(ADMIN_EMAIL))) // hash pending
      await userEvent.click(screen.getByText('out'))
      await act(async () => {
        release()
        await gate
      })
      await act(async () => {})
      expect(status()).toBe('signedOut')
    } finally {
      spy.mockRestore()
    }
  })

  it('a null session before any admin session is not an expiry', async () => {
    renderProbe()
    await waitFor(() => expect(status()).toBe('signedOut'))
    act(() => fakeSupabase.emit('SIGNED_OUT', null))
    expect(toast.error).not.toHaveBeenCalled()
  })
})

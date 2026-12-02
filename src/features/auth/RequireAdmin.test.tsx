import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from './AuthProvider'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from './fakeSupabase'
import { RequireAdmin } from './RequireAdmin'
import { useAuth } from './useAuth'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('./fakeSupabase')).fakeSupabase }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

function LoginSpy() {
  const { pathname, search } = useLocation()
  return <p data-testid="login">{`${pathname}${search}`}</p>
}

function SignOutButton() {
  const { signOut } = useAuth()
  return <button onClick={() => void signOut()}>sign out</button>
}

function renderAt(url: string) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/login" element={<LoginSpy />} />
          <Route element={<RequireAdmin />}>
            <Route path="/prompts/*" element={<><p>protected</p><SignOutButton /></>} />
            <Route path="/" element={<Outlet />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

beforeEach(() => fakeSupabase.reset())

describe('RequireAdmin', () => {
  it('renders nothing protected while the session is loading', async () => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderAt('/prompts')
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.queryByText('protected')).not.toBeInTheDocument()
    await screen.findByText('protected')
  })

  it('redirects a visitor to /login with the full path remembered (PROM-AC1)', async () => {
    renderAt('/prompts/abc?view=favorites#top')
    const login = await screen.findByTestId('login')
    expect(login.textContent).toBe(`/login?next=${encodeURIComponent('/prompts/abc?view=favorites#top')}`)
    expect(screen.queryByText('protected')).not.toBeInTheDocument()
  })

  it('remembers `/` as next', async () => {
    renderAt('/')
    expect((await screen.findByTestId('login')).textContent).toBe('/login?next=%2F')
  })

  it('lets the admin through', async () => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderAt('/prompts')
    expect(await screen.findByText('protected')).toBeInTheDocument()
  })

  it('redirects a non-admin session and shows nothing protected', async () => {
    fakeSupabase.initialSession = makeSession('other@example.test')
    renderAt('/prompts')
    await screen.findByTestId('login')
    expect(screen.queryByText('protected')).not.toBeInTheDocument()
  })

  it('after sign out the protected route redirects again (PROM-AC6)', async () => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderAt('/prompts')
    await userEvent.click(await screen.findByText('sign out'))
    await waitFor(() => expect(screen.getByTestId('login')).toBeInTheDocument())
    expect(screen.queryByText('protected')).not.toBeInTheDocument()
  })

  it('redirects when the session expires while the page is open (PROM-AC7)', async () => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderAt('/prompts/x')
    await screen.findByText('protected')
    act(() => fakeSupabase.emit('SIGNED_OUT', null))
    expect((await screen.findByTestId('login')).textContent).toBe('/login?next=%2Fprompts%2Fx')
  })
})

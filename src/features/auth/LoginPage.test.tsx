import { AuthApiError } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SUPABASE_STORAGE_KEY } from '@/lib/connection/supabaseConfig'
import { AuthProvider } from './AuthProvider'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from './fakeSupabase'
import { LoginPage } from './LoginPage'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('./fakeSupabase')).fakeSupabase }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${pathname}${search}`}</p>
}

function renderLogin(url = '/login') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
}

const adminUser = { id: 'user-1', email: ADMIN_EMAIL, app_metadata: { role: 'admin' } }

async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup()
  const emailInput = await screen.findByLabelText('Email')
  if (email) await user.type(emailInput, email)
  if (password) await user.type(screen.getByLabelText('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

const SAVED = { url: 'https://abcd.supabase.co', publishableKey: 'sb_publishable_abc' }
const fetchMock = vi.fn()

beforeEach(() => {
  fakeSupabase.reset()
  localStorage.clear()
  localStorage.setItem(SUPABASE_STORAGE_KEY, JSON.stringify(SAVED))
  fetchMock.mockReset()
  fetchMock.mockResolvedValue(new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('LoginPage form', () => {
  it('shows the title, labelled fields and no sign-up path (PROM-AC5)', async () => {
    renderLogin()
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveFocus()
    expect(screen.queryByText(/sign up|register|create account/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('toggles password visibility', async () => {
    renderLogin()
    const password = await screen.findByLabelText('Password')
    expect(password).toHaveAttribute('type', 'password')
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(password).toHaveAttribute('type', 'text')
    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(password).toHaveAttribute('type', 'password')
  })

  it('shows field errors and sends no request for empty input (PROM-AC3)', async () => {
    renderLogin()
    await fillAndSubmit('', '')
    expect(await screen.findByText('Enter your email')).toBeInTheDocument()
    expect(screen.getByText('Enter your password')).toBeInTheDocument()
    expect(fakeSupabase.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('rejects a malformed email without a request (PROM-AC3)', async () => {
    renderLogin()
    await fillAndSubmit('not-an-email', 'pw')
    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument()
    expect(fakeSupabase.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('wrong password: inline alert, email kept, password cleared, stays on /login (PROM-AC3)', async () => {
    fakeSupabase.auth.signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'),
    })
    renderLogin('/login?next=%2Fprompts%2Fx')
    await fillAndSubmit('admin@example.test', 'wrong')
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
    expect(screen.getByLabelText('Email')).toHaveValue('admin@example.test')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
  })

  it('shows the busy label while signing in', async () => {
    let finish: (v: unknown) => void = () => {}
    fakeSupabase.auth.signInWithPassword.mockReturnValue(new Promise((r) => (finish = r)))
    renderLogin()
    await fillAndSubmit('admin@example.test', 'pw')
    const busy = await screen.findByRole('button', { name: 'Signing in…' })
    expect(busy).toBeDisabled()
    finish({ data: { user: null }, error: new AuthApiError('x', 400, 'invalid_credentials') })
    await screen.findByRole('button', { name: 'Sign in' })
  })
})

describe('LoginPage outcomes', () => {
  it('admin sign-in goes to the remembered path (PROM-AC2)', async () => {
    fakeSupabase.auth.signInWithPassword.mockResolvedValue({ data: { user: adminUser }, error: null })
    renderLogin('/login?next=%2Fprompts%2Fx%3Fq%3D1')
    await fillAndSubmit('Admin@Example.test', 'pw')
    expect((await screen.findByTestId('where')).textContent).toBe('/prompts/x?q=1')
  })

  it('admin sign-in without next goes to /prompts (PROM-AC2)', async () => {
    fakeSupabase.auth.signInWithPassword.mockResolvedValue({ data: { user: adminUser }, error: null })
    renderLogin()
    await fillAndSubmit('admin@example.test', 'pw')
    expect((await screen.findByTestId('where')).textContent).toBe('/prompts')
  })

  it('admin sign-in with an unsafe next goes to /prompts (PROM-AC5)', async () => {
    fakeSupabase.auth.signInWithPassword.mockResolvedValue({ data: { user: adminUser }, error: null })
    renderLogin('/login?next=%2F%2Fevil.com')
    await fillAndSubmit('admin@example.test', 'pw')
    expect((await screen.findByTestId('where')).textContent).toBe('/prompts')
  })

  it('non-admin: signed out, "This account is not allowed", stays on /login, no data request (PROM-AC4)', async () => {
    fakeSupabase.auth.signInWithPassword.mockResolvedValue({
      data: { user: { id: 'user-2', email: 'other@example.test' } },
      error: null,
    })
    renderLogin()
    await fillAndSubmit('other@example.test', 'pw')
    expect(await screen.findByRole('alert')).toHaveTextContent('This account is not allowed')
    expect(screen.queryByTestId('where')).not.toBeInTheDocument()
    expect(fakeSupabase.auth.signOut).toHaveBeenCalled()
    expect(fakeSupabase.from).not.toHaveBeenCalled()
    expect(fakeSupabase.rpc).not.toHaveBeenCalled()
  })

  it('network failure shows the Supabase reachability message', async () => {
    fakeSupabase.auth.signInWithPassword.mockRejectedValue(new TypeError('Failed to fetch'))
    renderLogin()
    await fillAndSubmit('admin@example.test', 'pw')
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach Supabase. Check your connection and try again.")
  })
})

describe('LoginPage with a session (PROM-AC5)', () => {
  it.each([
    ['/login', '/prompts'],
    ['/login?next=%2Fprompts%2Fx', '/prompts/x'],
    ['/login?next=%2F', '/'],
    ['/login?next=%2F%2Fevil.com', '/prompts'],
    ['/login?next=%2F%5Cevil.com', '/prompts'],
    ['/login?next=https%3A%2F%2Fevil.com', '/prompts'],
    ['/login?next=javascript%3Aalert(1)', '/prompts'],
  ])('signed-in admin opening %s lands on %s with no form', async (url, target) => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderLogin(url)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(target))
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
  })

  it('shows neither form nor redirect while the session is loading', () => {
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    renderLogin()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
    expect(screen.queryByTestId('where')).not.toBeInTheDocument()
  })

  it('a restored non-admin session shows the form with the not-allowed alert', async () => {
    fakeSupabase.initialSession = makeSession('other@example.test')
    renderLogin()
    expect(await screen.findByRole('alert')).toHaveTextContent('This account is not allowed')
  })
})

describe('LoginPage Settings (UISET-AC7, UISET-AC8)', () => {
  it('shows the status chip, host and a Settings button below the card; probes once on open', async () => {
    renderLogin()
    expect(await screen.findByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('abcd.supabase.co')).toBeInTheDocument()
    const settings = screen.getByRole('button', { name: 'Settings' })
    const card = screen.getByRole('heading', { name: 'Sign in to Prompt Store' }).closest('[data-slot="card"]')!
    expect(card.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card).not.toContainElement(settings)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://abcd.supabase.co/auth/v1/settings')
    expect(screen.queryByText("Can't reach your Supabase project")).not.toBeInTheDocument()
  })

  it('Settings opens the editable Supabase dialog with no Bridge row', async () => {
    renderLogin()
    await userEvent.click(await screen.findByRole('button', { name: 'Settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Supabase connection' })
    expect(within(dialog).getByLabelText('Project URL')).toHaveValue(SAVED.url)
    expect(within(dialog).getByLabelText('Publishable key')).toHaveValue(SAVED.publishableKey)
    expect(screen.queryByText(/bridge/i)).not.toBeInTheDocument()
  })

  it('an unreachable project marks Settings and shows the alert; Open settings opens the dialog', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderLogin()
    expect(await screen.findByText("Can't reach your Supabase project")).toBeInTheDocument()
    expect(screen.getByText(/abcd\.supabase\.co didn't answer/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Settings.*needs attention/ })).toBeInTheDocument()
    // The sign-in form stays usable.
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Open settings' }))
    expect(await screen.findByRole('dialog', { name: 'Supabase connection' })).toBeInTheDocument()
  })

  it('a successful Connect saves the connection and reloads', async () => {
    const reload = vi.fn()
    const realLocation = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } })
    try {
      renderLogin()
      await userEvent.click(await screen.findByRole('button', { name: 'Settings' }))
      const url = await screen.findByLabelText('Project URL')
      await userEvent.clear(url)
      await userEvent.type(url, 'https://wxyz.supabase.co')
      await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      expect(JSON.parse(localStorage.getItem(SUPABASE_STORAGE_KEY)!).url).toBe('https://wxyz.supabase.co')
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation })
    }
  })
})

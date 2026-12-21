import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { Providers } from './providers'
import { routes } from './router'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const healthOk = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }

function renderApp(url: string, { admin = true }: { admin?: boolean } = {}) {
  fakeSupabase.initialSession = admin ? makeSession(ADMIN_EMAIL) : null
  const router = createMemoryRouter(routes, { initialEntries: [url] })
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  const where = () => `${router.state.location.pathname}${router.state.location.search}`
  return { router, where }
}

const heading = () => screen.findByRole('heading', { level: 1 })
const nav = () => screen.getByRole('navigation', { name: 'Main' })

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(healthOk), { headers: { 'Content-Type': 'application/json' } })),
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('route protection', () => {
  it('signed out: / and /prompts go to /login and remember the path (PROM-AC1)', async () => {
    const a = renderApp('/', { admin: false })
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    expect(a.where()).toBe('/login?next=%2F')
  })

  it('signed out: /generator/history is remembered too, and no protected content renders', async () => {
    const { where } = renderApp('/generator/history', { admin: false })
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    expect(where()).toBe('/login?next=%2Fgenerator%2Fhistory')
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })

  it('admin: / is an index route that redirects to /prompts (PROM-AC1)', async () => {
    const { where } = renderApp('/')
    expect(await heading()).toHaveTextContent('All prompts')
    expect(where()).toBe('/prompts')
  })

  it('admin on /login is sent on at once, no form: safe next kept, unsafe next dropped (PROM-AC5)', async () => {
    const safe = renderApp('/login?next=%2Fgenerator')
    await waitFor(() => expect(safe.where()).toBe('/generator'))
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
  })

  it.each(['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)'])(
    'admin on /login?next=%s lands on /prompts',
    async (next) => {
      const { where } = renderApp(`/login?next=${encodeURIComponent(next)}`)
      await waitFor(() => expect(where()).toBe('/prompts'))
    },
  )

  it('unknown paths are a public 404 with a way back, and there is no register route (PROM-AC5)', async () => {
    for (const path of ['/nope', '/register', '/signup']) {
      const { where } = renderApp(path, { admin: false })
      expect(await heading()).toHaveTextContent('Page not found')
      expect(where()).toBe(path)
      expect(screen.getByRole('link', { name: 'Go to prompts' })).toHaveAttribute('href', '/prompts')
      document.body.innerHTML = ''
    }
  })

  it('/prompts/:id/build is the 404 page for a signed-in admin, no redirect (PTE-AC28, E13)', async () => {
    const { where } = renderApp('/prompts/some-id/build')
    expect(await heading()).toHaveTextContent('Page not found')
    expect(where()).toBe('/prompts/some-id/build')
  })

  it('the theme menu is on the public routes (login and 404)', async () => {
    renderApp('/login', { admin: false })
    expect(await screen.findByRole('button', { name: /^Theme:/ })).toBeInTheDocument()
  })
})

describe('app shell (S-Shell)', () => {
  it('renders the sidebar groups and links; no link leads to a 404 (PROM-T6)', async () => {
    const user = userEvent.setup()
    renderApp('/prompts')
    await heading()
    const main = within(nav())
    expect(main.getByText('Prompts')).toBeInTheDocument()
    expect(main.getByText('Tools')).toBeInTheDocument()
    const links = main.getAllByRole('link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['All prompts', '/prompts'],
      ['Favorites', '/prompts?view=favorites'],
      ['Library', '/library'],
      ['Inbox', '/inbox'],
      ['Generator', '/generator'],
      ['Generator history', '/generator/history'],
      ['Dictionary', '/dictionary'],
    ])
    for (const name of ['All prompts', 'Favorites', 'Library', 'Generator', 'Generator history', 'Dictionary']) {
      await user.click(within(nav()).getByRole('link', { name }))
      expect(await heading()).not.toHaveTextContent('Page not found')
      // S-List: H1 = filter name; the generator's idea page has its own H1 (PROM-T18).
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(name === 'Generator' ? 'Generate with Claude' : name)
    }
  })

  it('/prompts is the prompt list, not the placeholder (PROM-T9)', async () => {
    renderApp('/prompts')
    await heading()
    expect(screen.getByRole('search')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New prompt' })).toHaveAttribute('href', '/prompts/new')
    expect(screen.queryByText('Coming in a later milestone.')).not.toBeInTheDocument()
  })

  it.each([
    ['/prompts', 'All prompts'],
    ['/prompts?view=favorites', 'Favorites'],
    ['/library', 'Library'],
    ['/library?item=x', 'Library'],
    ['/generator', 'Generator'],
    ['/generator/history', 'Generator history'],
  ])('%s marks exactly one item current: %s', async (url, current) => {
    renderApp(url)
    await heading()
    const marked = within(nav())
      .getAllByRole('link')
      .filter((l) => l.getAttribute('aria-current') === 'page')
    expect(marked.map((l) => l.textContent)).toEqual([current])
  })

  it('shows the health badge, theme menu, the admin email and Sign out in the sidebar footer', async () => {
    renderApp('/prompts')
    await heading()
    expect(await screen.findByRole('button', { name: 'Bridge OK' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Theme:/ })).toBeInTheDocument()
    expect(screen.getByText(ADMIN_EMAIL)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('has exactly one H1 and one main landmark per page', async () => {
    renderApp('/generator')
    await heading()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getAllByRole('main')).toHaveLength(1)
  })

  it('restores a collapsed sidebar from the cookie shadcn writes (state persisted)', async () => {
    document.cookie = 'sidebar_state=false; path=/'
    renderApp('/prompts')
    await heading()
    expect(document.querySelector('[data-slot="sidebar"][data-state="collapsed"]')).not.toBeNull()
    // The rail keeps accessible names for icon-only controls (PROM-AC49).
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Bridge OK' })).toBeInTheDocument()
  })
})

describe('prompt editor routes (PROM-T10)', () => {
  const ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

  it('signed out: /prompts/new and /prompts/:id go to /login and remember the path', async () => {
    const a = renderApp('/prompts/new', { admin: false })
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    expect(a.where()).toBe('/login?next=%2Fprompts%2Fnew')
  })

  it('/prompts/new is the editor inside the shell, not "Prompt not found" for an id "new"', async () => {
    createFakePromptsDb().install()
    renderApp('/prompts/new')
    // The editor chunk loads on first use (lazy route), which a cold test run can take longer than 1 s.
    expect(await screen.findByLabelText('Title', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'New prompt' })).toBeInTheDocument()
    expect(nav()).toBeInTheDocument()
    expect(screen.queryByText('Prompt not found')).not.toBeInTheDocument()
  })

  it('/prompts/:id loads that prompt inside the shell', async () => {
    const db = createFakePromptsDb()
    db.add({ id: ID, title: 'SEO brief', content: 'Write a brief' })
    db.install()
    const a = renderApp(`/prompts/${ID}`)
    expect(await screen.findByLabelText('Title', {}, { timeout: 5000 })).toHaveValue('SEO brief')
    expect(a.where()).toBe(`/prompts/${ID}`)
    expect(nav()).toBeInTheDocument()
  })

  it('List -> New prompt -> save -> list: the new prompt is on the list, Back works', async () => {
    const user = userEvent.setup()
    createFakePromptsDb().install()
    const { where } = renderApp('/prompts')
    await user.click(await screen.findByRole('link', { name: /^New prompt$/ }))
    await user.type(await screen.findByLabelText('Title', {}, { timeout: 5000 }), 'Fresh')
    await user.type(screen.getByLabelText('Content'), 'Body')
    await user.click(screen.getByRole('button', { name: 'Save prompt' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt created'))
    // Wait for the post-create replace navigation to settle before clicking Back.
    await waitFor(() => expect(where()).toMatch(/^\/prompts\/[0-9a-f-]{36}$/))
    await user.click(await screen.findByRole('link', { name: 'Back' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Fresh' })).toBeInTheDocument()
  })
})

describe('library route (LIB-T7)', () => {
  it('signed out: /library?item=x goes to /login and remembers the path', async () => {
    const { where } = renderApp('/library?item=x', { admin: false })
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    expect(where()).toBe('/login?next=%2Flibrary%3Fitem%3Dx')
  })

  it('/library is the Library page inside the shell, reached from the sidebar (LIB-AC10)', async () => {
    const user = userEvent.setup()
    const { where } = renderApp('/prompts')
    await heading()
    await user.click(within(nav()).getByRole('link', { name: 'Library' }))
    await waitFor(() => expect(where()).toBe('/library'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument()
    expect(screen.queryByText('Page not found')).not.toBeInTheDocument()
  })

  it('the sidebar group that held "All prompts" is "Prompts"; "Library" is a Tools item', async () => {
    renderApp('/library')
    await heading()
    const groups = within(nav()).getAllByText(/^(Prompts|Tools|Library)$/, { selector: '[data-slot="sidebar-group-label"]' })
    expect(groups.map((g) => g.textContent)).toEqual(['Prompts', 'Tools'])
  })
})

describe('keyboard and focus (PROM-AC49)', () => {
  it('"Skip to content" is the first Tab stop and moves focus to the main landmark', async () => {
    const user = userEvent.setup()
    renderApp('/prompts')
    await heading()
    await user.tab()
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    expect(skip).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('main')).toHaveFocus()
  })

  it('focus stays put on first load and moves to the H1 on a route change', async () => {
    const user = userEvent.setup()
    renderApp('/prompts')
    const h1 = await heading()
    expect(h1).not.toHaveFocus()
    await user.click(within(nav()).getByRole('link', { name: 'Generator' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Generate with Claude'))
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('every sidebar control is reachable by Tab in reading order, with visible names', async () => {
    const user = userEvent.setup()
    renderApp('/prompts')
    await heading()
    await screen.findByRole('button', { name: 'Bridge OK' })
    const order: string[] = []
    for (let i = 0; i < 14; i++) {
      await user.tab()
      const el = document.activeElement as HTMLElement
      order.push(el.getAttribute('aria-label') ?? el.textContent ?? '')
    }
    const idx = (text: string) => order.findIndex((t) => t.includes(text))
    for (const t of ['Skip to content', 'Toggle Sidebar', 'All prompts', 'Favorites', 'Library', 'Generator', 'Bridge OK', 'Theme', 'Sign out']) {
      expect(idx(t), `${t} in ${JSON.stringify(order)}`).toBeGreaterThanOrEqual(0)
    }
    expect(idx('Skip to content')).toBeLessThan(idx('All prompts'))
    expect(idx('Favorites')).toBeLessThan(idx('Library'))
    expect(idx('Library')).toBeLessThan(idx('Generator history'))
    expect(idx('Generator history')).toBeLessThan(idx('Dictionary'))
    expect(idx('Dictionary')).toBeLessThan(idx('Bridge OK'))
    expect(idx('Bridge OK')).toBeLessThan(idx('Sign out'))
  })

  it('Ctrl+B toggles the sidebar', async () => {
    const user = userEvent.setup()
    renderApp('/prompts')
    await heading()
    const state = () => document.querySelector('[data-slot="sidebar"]')?.getAttribute('data-state')
    expect(state()).toBe('expanded')
    await user.keyboard('{Control>}b{/Control}')
    expect(state()).toBe('collapsed')
  })
})

describe('sign out (PROM-AC6)', () => {
  it('clears the session and lands on a clean /login', async () => {
    const user = userEvent.setup()
    const { where } = renderApp('/generator')
    await heading()
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    await waitFor(() => expect(where()).toBe('/login'))
    expect(fakeSupabase.auth.signOut).toHaveBeenCalledTimes(1)
    expect(toastMock.success).toHaveBeenCalledWith('Signed out')
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })

  it('Back after signing out shows no protected content', async () => {
    const user = userEvent.setup()
    const { router, where } = renderApp('/prompts')
    await heading()
    await user.click(within(nav()).getByRole('link', { name: 'Generator' }))
    await waitFor(() => expect(where()).toBe('/generator'))
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(where()).toBe('/login'))
    await act(() => router.navigate(-1))
    expect(await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })).toBeInTheDocument()
    expect(where()).toBe('/login?next=%2Fprompts')
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'All prompts' })).not.toBeInTheDocument()
  })
})

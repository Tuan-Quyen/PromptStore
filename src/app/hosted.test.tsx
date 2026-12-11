import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Hosted build (ADR-0009): `__BRIDGE_ENABLED__` is false. `routes` and `NAV_GROUPS` read it at import, so every
// module is imported fresh after the stub, all in one batch so the mocked Supabase is the same instance.
vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const libraryRows = vi.hoisted(() => ({ current: [] as unknown[] }))
vi.mock('@/features/library/api', () => ({
  list: vi.fn(async () => libraryRows.current),
  listPage: vi.fn(async (args: unknown) => (await import('@/features/library/servePage')).servePage(libraryRows.current as never, args as never)),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() }, Toaster: () => null }))

async function load(bridge: boolean) {
  vi.stubGlobal('__BRIDGE_ENABLED__', bridge)
  vi.resetModules()
  const [{ routes }, { Providers }, auth, cats] = await Promise.all([
    import('./router'),
    import('./providers'),
    import('@/features/auth/fakeSupabase'),
    import('@/features/categories/fakeCategoriesDb'),
  ])
  auth.fakeSupabase.reset()
  cats.createFakeCategoriesDb().install()
  auth.fakeSupabase.initialSession = auth.makeSession(auth.ADMIN_EMAIL)
  return {
    render(url: string) {
      const router = createMemoryRouter(routes, { initialEntries: [url] })
      render(
        <Providers>
          <RouterProvider router={router} />
        </Providers>,
      )
      return { where: () => `${router.state.location.pathname}${router.state.location.search}` }
    },
  }
}

const nav = () => screen.getByRole('navigation', { name: 'Main' })
const fetchMock = vi.fn(async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }))

beforeEach(() => {
  libraryRows.current = []
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('hosted build: bridge features are off', () => {
  it('the sidebar has no Inbox, Generator or Generator history, and no bridge badge', async () => {
    const app = await load(false)
    app.render('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    const labels = within(nav()).getAllByRole('link').map((l) => l.textContent)
    expect(labels).toContain('Library')
    expect(labels).not.toContain('Inbox')
    expect(labels).not.toContain('Generator')
    expect(labels).not.toContain('Generator history')
    expect(screen.queryByText(/Bridge|Checking…/)).not.toBeInTheDocument()
  })

  it('makes no /api request (no health poll)', async () => {
    const app = await load(false)
    app.render('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    // The Supabase probe of Settings is not a bridge call; only /api requests are banned (UISET-T11).
    expect((fetchMock.mock.calls as unknown[][]).filter(([url]) => String(url).includes('/api/'))).toEqual([])
  })

  it('Settings lists Supabase only: no Bridge row, no Bridge dialog, no "Connect…" (UISET-AC9)', async () => {
    const app = await load(false)
    app.render('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    await userEvent.click(screen.getByRole('button', { name: /Settings/ }))
    expect(await screen.findByRole('button', { name: /Supabase/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Bridge/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Connect…/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: /Bridge/ })).not.toBeInTheDocument()
  })

  it.each(['/generator', '/generator/history', '/generator/some-session-id', '/inbox'])(
    '%s redirects to /prompts',
    async (url) => {
      const app = await load(false)
      const { where } = app.render(url)
      await waitFor(() => expect(where()).toBe('/prompts'))
      expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('All prompts')
    },
  )

  it('Library offers Add item but no Sync or Import from Claude, and no import hint', async () => {
    const app = await load(false)
    app.render('/library')
    expect(await screen.findByRole('heading', { name: 'Add your first item' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add item' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^sync/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /import/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/import/i)).not.toBeInTheDocument()
  })
})

describe('hosted build: Library rows', () => {
  it('an item shows no Not found warning, no Sync or Import, no Edit, and Add item works', async () => {
    libraryRows.current = [{ id: 'i1', type: 'skill', plugin: '', name: 'old-skill', description: null, transport: null }]
    const app = await load(false)
    app.render('/library?item=i1')
    expect((await screen.findAllByText('old-skill')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Not found on last sync')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^remove/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^sync/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /import/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add item' })).toBeInTheDocument()
  })
})

describe('dev build: bridge features stay on', () => {
  it('Settings lists the Bridge row (UISET-AC9 counterpart)', async () => {
    const app = await load(true)
    app.render('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    await userEvent.click(screen.getByRole('button', { name: /Settings/ }))
    expect(await screen.findByRole('button', { name: /^Bridge/ })).toBeInTheDocument()
  })

  it('shows Inbox, Generator, Generator history and the health badge', async () => {
    const app = await load(true)
    app.render('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    const labels = within(nav()).getAllByRole('link').map((l) => l.textContent)
    expect(labels).toEqual(expect.arrayContaining(['Inbox', 'Generator', 'Generator history']))
    expect(await screen.findByRole('button', { name: /Bridge|Checking/ })).toBeInTheDocument()
  })

  it('/generator renders the generator page, not a redirect', async () => {
    const app = await load(true)
    const { where } = app.render('/generator')
    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveTextContent('All prompts')
    expect(where()).toBe('/generator')
  })
})

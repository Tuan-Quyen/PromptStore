import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearBridgeConfig } from '@/lib/connection/bridgeConfig'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from '@/features/auth/fakeSupabase'
import { createFakeCategoriesDb, type FakeCategoriesDb } from '@/features/categories/fakeCategoriesDb'
import { Providers } from './providers'
import { routes } from './router'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() }, Toaster: () => null }))

const healthOk = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
let db: FakeCategoriesDb

function renderApp(url: string, { email = ADMIN_EMAIL as string | null, strict = false } = {}) {
  fakeSupabase.initialSession = email ? makeSession(email) : null
  const router = createMemoryRouter(routes, { initialEntries: [url] })
  const ui = (
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  )
  render(strict ? <StrictMode>{ui}</StrictMode> : ui)
  return { router, where: () => `${router.state.location.pathname}${router.state.location.search}` }
}

const nav = () => screen.getByRole('navigation', { name: 'Main' })
const current = () =>
  within(nav())
    .getAllByRole('link')
    .filter((l) => l.getAttribute('aria-current') === 'page')
    .map((l) => l.textContent)

beforeEach(() => {
  fakeSupabase.reset()
  db = createFakeCategoriesDb()
  db.install()
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(healthOk), { headers: { 'Content-Type': 'application/json' } })),
  )
})

describe('Categories group in the shell (PROM-T8)', () => {
  it('sits between Prompts and Tools, with the seeded categories as filter links', async () => {
    renderApp('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    const groupLabels = within(nav())
      .getAllByText(/^(Prompts|Categories|Tools)$/)
      .map((el) => el.textContent)
    expect(groupLabels).toEqual(['Prompts', 'Categories', 'Tools'])

    const links = within(nav()).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual([
      'All prompts',
      'Favorites',
      'Engineer',
      'Marketing',
      'Research',
      'Video',
      'Writing',
      'Other',
      'Library',
      'Inbox',
      'Generator',
      'Generator history',
      'Dictionary',
    ])
    const engineer = db.categories.find((c) => c.name === 'Engineer')!
    expect(within(nav()).getByRole('link', { name: 'Engineer' })).toHaveAttribute('href', `/prompts?category=${engineer.id}`)
    expect(screen.getByRole('button', { name: 'Add category' })).toBeEnabled()
  })

  it('calls the seed RPC once after the admin gate (StrictMode too), then lists (PROM-AC19)', async () => {
    renderApp('/prompts', { strict: true })
    await screen.findByRole('link', { name: 'Engineer' })
    // The prompt list reads the tags of its view once (chip counts); this double logs any prompts read as `count:undefined`.
    expect(db.calls.filter((c) => c !== 'count:undefined')).toEqual(['rpc', 'list'])
    expect(db.calls.filter((c) => c === 'count:undefined')).toHaveLength(1)
  })

  it.each([
    ['signed out', null],
    ['a non-admin account', 'someone@example.test'],
  ])('%s: no seed and no category request (PROM-AC4)', async (_label, email) => {
    renderApp('/prompts', { email })
    await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })
    expect(fakeSupabase.rpc).not.toHaveBeenCalled()
    expect(fakeSupabase.from).not.toHaveBeenCalled()
  })

  it('a category filter marks that category current and not All prompts (one aria-current)', async () => {
    const design = db.add('Design')
    db.add('Other', { is_system: true })
    renderApp(`/prompts?category=${design.id}`)
    await screen.findByRole('link', { name: 'Design' })
    expect(current()).toEqual(['Design'])
  })

  it('view=favorites with a stale category marks only Favorites', async () => {
    const design = db.add('Design')
    renderApp(`/prompts?view=favorites&category=${design.id}`)
    await screen.findByRole('link', { name: 'Design' })
    expect(current()).toEqual(['Favorites'])
  })

  it('clicking a category opens the prompt list filtered by it', async () => {
    const user = userEvent.setup()
    const { where } = renderApp('/prompts')
    const video = await screen.findByRole('link', { name: 'Video' })
    await user.click(video)
    const id = db.categories.find((c) => c.name === 'Video')!.id
    await waitFor(() => expect(where()).toBe(`/prompts?category=${id}`))
    expect(current()).toEqual(['Video'])
  })

  it('the sidebar footer has Settings with Supabase and Bridge rows (UISET-AC7)', async () => {
    const user = userEvent.setup()
    renderApp('/prompts')
    await user.click(await screen.findByRole('button', { name: /^Settings/ }))
    const menu = await screen.findByRole('dialog', { name: 'Settings' })
    expect(within(menu).getByRole('button', { name: /Supabase/ })).toBeInTheDocument()
    await waitFor(() => expect(within(menu).getByRole('button', { name: /Bridge/ })).toHaveTextContent('Connected'))
  })

  it('HealthBadge Connect… opens the Bridge dialog when the bridge is not connected (UISET-AC7)', async () => {
    clearBridgeConfig()
    const user = userEvent.setup()
    renderApp('/prompts')
    await user.click(await screen.findByRole('button', { name: 'Bridge not connected' }))
    await user.click(await screen.findByRole('button', { name: 'Connect…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Local bridge' })
    expect(within(dialog).getByLabelText('Address')).toHaveValue('http://127.0.0.1:8787')
  })
})

describe('Shell icons and hover ripple (UISET-AC4, AC5, AC6)', () => {
  const linkIcon = (name: string) => within(nav()).getByRole('link', { name }).querySelector('svg')!

  it('Favorites shows a heart, not a star, and keeps its accessible name', async () => {
    renderApp('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    expect(linkIcon('Favorites')).toHaveClass('lucide-heart')
    expect(nav().querySelector('.lucide-star')).toBeNull()
  })

  it('sidebar nav, category and Settings icons play once on hover/focus (icon-play-hover)', async () => {
    renderApp('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    for (const name of ['All prompts', 'Favorites', 'Library', 'Inbox', 'Generator', 'Engineer']) {
      expect(linkIcon(name), name).toHaveClass('icon-play-hover')
    }
    expect(screen.getByRole('button', { name: 'Settings' }).querySelector('svg')).toHaveClass('icon-play-hover')
  })

  it('Sign out icon plays on hover (icon-play-hover)', async () => {
    renderApp('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    expect(screen.getByRole('button', { name: 'Sign out' }).querySelector('svg')).toHaveClass('icon-play-hover')
  })

  it('collapsed rail stacks the bridge status and theme toggle', async () => {
    renderApp('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    const row = screen.getByRole('button', { name: /^Theme:/ }).parentElement!
    expect(row).toHaveClass('group-data-[collapsible=icon]:flex-col', 'group-data-[collapsible=icon]:items-center')
  })

  it('nav icons follow the colour map, and the active icon keeps its colour', async () => {
    renderApp('/prompts?view=favorites')
    await screen.findByRole('link', { name: 'Engineer' })
    const tone = (name: string) => within(nav()).getByRole('link', { name }).className
    expect(tone('All prompts')).toContain('[&>svg]:text-icon-blue')
    expect(tone('Favorites')).toContain('[&>svg]:text-icon-pink')
    expect(tone('Engineer')).toContain('[&>svg]:text-icon-amber')
    expect(tone('Library')).toContain('[&>svg]:text-icon-violet')
    expect(tone('Inbox')).toContain('[&>svg]:text-icon-teal')
    expect(tone('Generator')).toContain('[&>svg]:text-icon-green')
    expect(tone('Generator history')).toContain('[&>svg]:text-icon-green')
    // The kit paints an active icon primary; the colour class must replace it, not sit beside it.
    expect(tone('Favorites')).toContain('data-[active=true]:[&>svg]:text-icon-pink')
    expect(tone('Favorites')).not.toContain('[&>svg]:text-primary')
  })

  it('inactive nav items (and the Settings item) get a ripple layer; the active item does not', async () => {
    renderApp('/prompts?view=favorites')
    await screen.findByRole('link', { name: 'Engineer' })
    expect(within(nav()).getByRole('link', { name: 'Favorites' }).querySelector('[data-ripple-layer]')).toBeNull()
    expect(within(nav()).getByRole('link', { name: 'Library' }).querySelector('[data-ripple-layer]')).not.toBeNull()
    expect(within(nav()).getByRole('link', { name: 'Engineer' }).querySelector('[data-ripple-layer]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Settings' }).querySelector('[data-ripple-layer]')).not.toBeNull()
  })

  it('hovering a nav item with a mouse spreads a circle; reduced motion draws none', async () => {
    renderApp('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    const library = within(nav()).getByRole('link', { name: 'Library' })
    await userEvent.hover(library)
    expect(library.querySelectorAll('[data-ripple-circle]')).toHaveLength(1)
    await userEvent.unhover(library)

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
    const inbox = within(nav()).getByRole('link', { name: 'Inbox' })
    await userEvent.hover(inbox)
    expect(inbox.querySelectorAll('[data-ripple-circle]')).toHaveLength(0)
    vi.unstubAllGlobals()
  })
})

describe('Route transitions (UIMF-T3)', () => {
  it('wraps the routed page in the one `main-view` transition group, inside the focusable main', async () => {
    renderApp('/library')
    await screen.findByRole('link', { name: 'Engineer' })
    const wrapper = document.querySelector('[data-view-transition="main-view"]') as HTMLElement
    expect(wrapper.className).toContain('[view-transition-name:main-view]')
    expect(wrapper.parentElement).toBe(document.getElementById('main-content'))
    expect(nav().contains(wrapper)).toBe(false)
  })

  it('asks for a View Transition only when a link changes the path, not the query', async () => {
    const { router } = renderApp('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    const navigate = vi.spyOn(router, 'navigate')

    await userEvent.click(within(nav()).getByRole('link', { name: 'Favorites' }))
    expect(navigate).toHaveBeenLastCalledWith('/prompts?view=favorites', expect.objectContaining({ viewTransition: false }))
    await userEvent.click(within(nav()).getByRole('link', { name: 'Engineer' }))
    expect(navigate.mock.lastCall?.[1]).not.toMatchObject({ viewTransition: true }) // category link: same path

    await userEvent.click(within(nav()).getByRole('link', { name: 'Library' }))
    expect(navigate).toHaveBeenLastCalledWith('/library', expect.objectContaining({ viewTransition: true }))
  })

  it('still moves focus to the new page H1 after a route change', async () => {
    renderApp('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    await userEvent.click(within(nav()).getByRole('link', { name: 'Library' }))
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('#main-content h1')))
  })
})

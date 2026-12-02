import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
  return { where: () => `${router.state.location.pathname}${router.state.location.search}` }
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
    ])
    const engineer = db.categories.find((c) => c.name === 'Engineer')!
    expect(within(nav()).getByRole('link', { name: 'Engineer' })).toHaveAttribute('href', `/prompts?category=${engineer.id}`)
    expect(screen.getByRole('button', { name: 'Add category' })).toBeEnabled()
  })

  it('calls the seed RPC once after the admin gate (StrictMode too), then lists (PROM-AC19)', async () => {
    renderApp('/prompts', { strict: true })
    await screen.findByRole('link', { name: 'Engineer' })
    expect(db.calls).toEqual(['rpc', 'list'])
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
})

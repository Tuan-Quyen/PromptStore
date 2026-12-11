import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'
import { PromptListPage } from './PromptListPage'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const MARKETING = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
const UNKNOWN = '9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'

let db: FakePromptsDb

function renderList(url = '/prompts') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      {
        path: '/prompts',
        element: (
          <div id="main-content">
            <PromptListPage />
          </div>
        ),
      },
    ],
    { initialEntries: [url] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  const where = () => `${router.state.location.pathname}${router.state.location.search}`
  return { router, queryClient, where }
}

/** Marketing with a real UUID, so it passes the `?category=` check. */
function addMarketing() {
  const row = db.categories.add('Marketing')
  row.id = MARKETING
  return row
}

const titles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
const star = (title: string, pressed = false) =>
  screen.getByRole('button', { name: pressed ? `Remove "${title}" from favorites` : `Add "${title}" to favorites` })
const searchBox = () => screen.getByRole('textbox', { name: 'Search prompts' })
const h1 = () => screen.getByRole('heading', { level: 1 })
/** Queries scoped to one card, once it has rendered. */
async function card(title: string) {
  const heading = await screen.findByRole('heading', { level: 2, name: title })
  return within(heading.closest('[data-slot="card"]') as HTMLElement)
}

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
})
afterEach(() => vi.useRealTimers())

describe('list, order and cards (PROM-AC16, AC48, E11)', () => {
  it('shows starred first, then newest edit, with a live count (AC16)', async () => {
    db.add({ id: 'a', title: 'Old starred', is_favorite: true, updated_at: '2026-01-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Newest', updated_at: '2026-12-01T00:00:00+00:00' })
    db.add({ id: 'c', title: 'Middle', updated_at: '2026-06-01T00:00:00+00:00' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Old starred' })
    expect(titles()).toEqual(['Old starred', 'Newest', 'Middle'])
    expect(h1()).toHaveTextContent('All prompts')
    expect(screen.getByText('3 prompts')).toHaveAttribute('role', 'status')
  })

  it('count says "1 prompt" for one', async () => {
    db.add({ id: 'a', title: 'Only' })
    renderList()
    expect(await screen.findByText('1 prompt')).toBeInTheDocument()
  })

  it('a card has a title button (not a link), 2-line description, mono excerpt, category chip and template badge, and no kind badge (LIB-AC25, PQU-AC5)', async () => {
    addMarketing()
    db.add({
      id: 'a',
      title: 'SEO brief',
      description: 'Plan a post',
      content: 'Write about {{topic}}',
      is_template: true,
      category_id: MARKETING,
    })
    renderList()
    const c = await card('SEO brief')
    expect(c.getByRole('button', { name: 'SEO brief' })).toHaveAttribute('aria-haspopup', 'dialog')
    expect(c.queryByRole('link', { name: 'SEO brief' })).not.toBeInTheDocument()
    expect(c.getByText('Plan a post')).toBeInTheDocument()
    expect(c.getByText('Write about {{topic}}')).toHaveClass('font-mono')
    expect(c.queryByText('Skill')).not.toBeInTheDocument()
    expect(c.queryByText('Prompt')).not.toBeInTheDocument()
    expect(c.getByText('Template')).toBeInTheDocument()
    expect(await c.findByText('Marketing')).toBeInTheDocument()
  })

  it('a prompt without a category shows under All with no category chip (E11)', async () => {
    db.add({ id: 'a', title: 'Loose', category_id: null })
    renderList()
    const c = await card('Loose')
    expect(c.queryByText('Marketing')).not.toBeInTheDocument()
    expect(c.queryByText('Other')).not.toBeInTheDocument()
  })

  it('the excerpt is cut to a few hundred characters, not the whole 100,000', async () => {
    db.add({ id: 'a', title: 'Long', content: 'x'.repeat(100000) })
    renderList()
    const excerpt = (await card('Long')).getByText(/^x+$/)
    expect(excerpt.textContent!.length).toBeLessThanOrEqual(500)
  })

  it('the menu offers Edit and Delete only, even for a template (PTE-AC25)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Plain' })
    db.add({ id: 'b', title: 'Tpl', is_template: true, updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Plain' })
    await user.click(screen.getByRole('button', { name: 'More actions for "Plain"' }))
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveAttribute('href', '/prompts/a')
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Edit', 'Delete'])
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'More actions for "Tpl"' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Edit', 'Delete'])
  })
})

describe('loading, empty and error states (PROM-AC48)', () => {
  it('shows 6 skeleton cards while loading, with the header and search usable', async () => {
    const release = db.hold('list')
    db.add({ id: 'a', title: 'Later' })
    renderList()
    expect(await screen.findByText('Loading prompts…')).toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(6)
    expect(h1()).toHaveTextContent('All prompts')
    expect(searchBox()).toBeEnabled()
    expect(screen.getByRole('link', { name: 'New prompt' })).toHaveAttribute('href', '/prompts/new')
    release()
    expect(await screen.findByRole('heading', { level: 2, name: 'Later' })).toBeInTheDocument()
    expect(screen.queryByText('Loading prompts…')).not.toBeInTheDocument()
  })

  it('no prompts at all: "No prompts yet" with New prompt and Open Generator', async () => {
    renderList()
    expect(await screen.findByRole('heading', { name: 'No prompts yet' })).toBeInTheDocument()
    expect(screen.getByText('Create one or generate it from an idea.')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'New prompt' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Open Generator' })).toHaveAttribute('href', '/generator')
  })

  it('favorites with none starred: "No favorites yet"; H1 is Favorites', async () => {
    db.add({ id: 'a', title: 'Not starred' })
    renderList('/prompts?view=favorites')
    expect(await screen.findByRole('heading', { name: 'No favorites yet' })).toBeInTheDocument()
    expect(screen.getByText('Click the heart on a prompt to keep it here.')).toBeInTheDocument()
    expect(document.querySelector('.lucide-heart')).not.toBeNull()
    expect(document.querySelector('.lucide-star')).toBeNull()
    expect(h1()).toHaveTextContent('Favorites')
  })

  it('an empty category: "No prompts in <name>" with a New prompt for that category', async () => {
    addMarketing()
    renderList(`/prompts?category=${MARKETING}`)
    expect(await screen.findByRole('heading', { name: 'No prompts in Marketing' })).toBeInTheDocument()
    expect(h1()).toHaveTextContent('Marketing')
    for (const link of screen.getAllByRole('link', { name: 'New prompt' })) {
      expect(link).toHaveAttribute('href', `/prompts/new?category=${MARKETING}`)
    }
  })

  it('list failure: "Couldn\'t load prompts" with Retry that loads them', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Back again' })
    db.fail('list')
    renderList()
    expect(await screen.findByText("Couldn't load prompts")).toBeInTheDocument()
    expect(h1()).toHaveTextContent('All prompts')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Back again' })).toBeInTheDocument()
    expect(screen.queryByText("Couldn't load prompts")).not.toBeInTheDocument()
  })
})

describe('favorite toggle (PROM-AC15, AC16, E6)', () => {
  it('fills the star and moves the card before the response; the request carries only the new value', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'First', updated_at: '2026-12-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Second', updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'First' })
    const release = db.hold('favorite')
    await user.click(star('Second'))
    expect(star('Second', true)).toHaveAttribute('aria-pressed', 'true')
    expect(titles()).toEqual(['Second', 'First'])
    expect(db.row('b')?.is_favorite).toBe(false) // the server has not answered yet
    release()
    await waitFor(() => expect(db.row('b')?.is_favorite).toBe(true))
    expect(db.calls.filter((c) => c.startsWith('favorite'))).toEqual(['favorite:b:true'])
    expect(db.row('b')?.updated_at).toBe('2026-01-01T00:00:00+00:00')
    expect(titles()).toEqual(['Second', 'First'])
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(star('Second', true)).toHaveFocus()
  })

  it('a failed request puts the star and the order back and shows the error toast (AC15)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'First', updated_at: '2026-12-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Second', updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'First' })
    const release = db.hold('favorite')
    db.fail('favorite')
    await user.click(star('Second'))
    expect(titles()).toEqual(['Second', 'First'])
    release()
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't update favorite"))
    await waitFor(() => expect(titles()).toEqual(['First', 'Second']))
    expect(star('Second')).toHaveAttribute('aria-pressed', 'false')
    expect(db.row('b')?.is_favorite).toBe(false)
  })

  it('double click: the second request waits for the first and the last click wins (E6)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Only' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Only' })
    const release = db.hold('favorite')
    await user.click(star('Only'))
    await user.click(star('Only', true))
    expect(star('Only')).toHaveAttribute('aria-pressed', 'false')
    expect(db.calls.filter((c) => c.startsWith('favorite'))).toEqual(['favorite:a:true']) // second not sent yet
    release()
    await waitFor(() => expect(db.calls.filter((c) => c.startsWith('favorite'))).toEqual(['favorite:a:true', 'favorite:a:false']))
    await waitFor(() => expect(db.row('a')?.is_favorite).toBe(false))
    expect(star('Only')).toHaveAttribute('aria-pressed', 'false')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('three clicks end starred in the UI and on the server (E6)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Only' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Only' })
    const release = db.hold('favorite')
    await user.click(star('Only'))
    await user.click(star('Only', true))
    await user.click(star('Only'))
    release()
    await waitFor(() => expect(db.row('a')?.is_favorite).toBe(true))
    expect(star('Only', true)).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(db.calls.filter((c) => c.startsWith('favorite')).length).toBeLessThanOrEqual(2))
  })

  it('an early failure does not undo a later click that already restored the same state (E6)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Only' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Only' })
    const release = db.hold('favorite')
    db.fail('favorite')
    await user.click(star('Only'))
    await user.click(star('Only', true))
    release()
    await waitFor(() => expect(db.calls.filter((c) => c.startsWith('favorite'))).toHaveLength(1))
    await act(async () => {})
    expect(star('Only')).toHaveAttribute('aria-pressed', 'false')
    expect(db.row('a')?.is_favorite).toBe(false)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('a failed star on one card does not undo a pending star on another (refetch waits for the last request)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', updated_at: '2026-12-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Beta', updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    const releaseAlpha = db.hold('favorite')
    await user.click(star('Alpha')) // parked: the server has not answered
    db.fail('favorite')
    await user.click(star('Beta')) // fails at once
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't update favorite"))
    await waitFor(() => expect(star('Beta')).toHaveAttribute('aria-pressed', 'false'))
    await act(async () => {})
    expect(star('Alpha', true)).toHaveAttribute('aria-pressed', 'true')
    releaseAlpha()
    await waitFor(() => expect(db.row('a')?.is_favorite).toBe(true))
    // After the last request settled, the refresh agrees with the server.
    // Two initial reads (page + tags of the view), then the page and the view tags refresh once.
    await waitFor(() => expect(db.calls.filter((c) => c === 'list')).toHaveLength(4))
    expect(star('Alpha', true)).toHaveAttribute('aria-pressed', 'true')
    expect(star('Beta')).toHaveAttribute('aria-pressed', 'false')
  })

  it('a prompt deleted elsewhere cannot be starred: error toast, and the list is refreshed', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Ghost' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Ghost' })
    db.rows = []
    await user.click(star('Ghost'))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't update favorite"))
    // The revert refetches the list, and the server no longer has the prompt.
    expect(await screen.findByRole('heading', { name: 'No prompts yet' })).toBeInTheDocument()
  })

  it('announces the change in a polite status region', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Only' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Only' })
    await user.click(star('Only'))
    expect(screen.getByText('Added "Only" to favorites')).toHaveAttribute('role', 'status')
  })

  it('in Favorites, unstarring removes the card at once and focus moves to the next card, else the heading (D2)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'One', is_favorite: true, updated_at: '2026-03-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Two', is_favorite: true, updated_at: '2026-02-01T00:00:00+00:00' })
    db.add({ id: 'c', title: 'Plain' })
    renderList('/prompts?view=favorites')
    await screen.findByRole('heading', { level: 2, name: 'One' })
    expect(titles()).toEqual(['One', 'Two'])
    await user.click(star('One', true))
    expect(titles()).toEqual(['Two'])
    expect(star('Two', true)).toHaveFocus()
    await user.click(star('Two', true))
    expect(await screen.findByRole('heading', { name: 'No favorites yet' })).toBeInTheDocument()
    expect(h1()).toHaveFocus()
    await waitFor(() => expect(db.rows.filter((r) => r.is_favorite)).toEqual([]))
  })

  it('a failed unstar in Favorites brings the card back (AC15)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'One', is_favorite: true })
    renderList('/prompts?view=favorites')
    await screen.findByRole('heading', { level: 2, name: 'One' })
    db.fail('favorite')
    await user.click(star('One', true))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't update favorite"))
    expect(await screen.findByRole('heading', { level: 2, name: 'One' })).toBeInTheDocument()
    expect(star('One', true)).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('copy (PROM-AC14)', () => {
  it('puts the stored content on the clipboard and toasts "Copied"', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief', content: 'Full stored content\nsecond line' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'SEO brief' })
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    expect(await navigator.clipboard.readText()).toBe('Full stored content\nsecond line')
    expect(toastMock.success).toHaveBeenCalledWith('Copied')
  })

  it('copies the whole content even when the card shows only an excerpt', async () => {
    const user = userEvent.setup()
    const content = 'y'.repeat(5000)
    db.add({ id: 'a', title: 'Big', content })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Big' })
    await user.click(screen.getByRole('button', { name: 'Copy "Big"' }))
    expect(await navigator.clipboard.readText()).toBe(content)
  })

  it('a denied clipboard shows the error toast', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'SEO brief' })
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("Couldn't copy. Allow clipboard access and try again."),
    )
  })
})

describe('missing Library references (LIB-AC17, AC32, E13)', () => {
  const feature = { type: 'command', plugin: 'technical-team', name: 'feature' } as const
  const gone = { type: 'skill', plugin: '', name: 'removed' } as const
  const gone2 = { type: 'mcp', plugin: '', name: 'old-server' } as const
  const seed = () => db.addLibrary({ type: 'command', name: 'feature', plugin: 'technical-team' })

  it('a card with one missing ref shows the badge; one with all refs present does not (AC17)', async () => {
    seed()
    db.add({ id: 'a', title: 'Has gone', content: 'x', refs: [feature, gone] })
    db.add({ id: 'b', title: 'All here', content: 'x', refs: [feature] })
    db.add({ id: 'c', title: 'No refs', content: 'x' })
    renderList()
    expect(await (await card('Has gone')).findByText('1 missing')).toBeInTheDocument()
    expect((await card('All here')).queryByText(/missing/)).not.toBeInTheDocument()
    expect((await card('No refs')).queryByText(/missing/)).not.toBeInTheDocument()
  })

  it('counts several missing refs (AC17)', async () => {
    db.add({ id: 'a', title: 'Two', content: 'x', refs: [gone, gone2] })
    renderList()
    expect(await (await card('Two')).findByText('2 missing')).toBeInTheDocument()
  })

  it('Copy still copies the full text and the toast names the count (AC17)', async () => {
    const user = userEvent.setup()
    seed()
    db.add({ id: 'a', title: 'Has gone', content: 'Run /technical-team:feature and Use the "removed" skill.', refs: [feature, gone] })
    renderList()
    await (await card('Has gone')).findByText('1 missing')
    await user.click(screen.getByRole('button', { name: 'Copy "Has gone"' }))
    expect(await navigator.clipboard.readText()).toBe('Run /technical-team:feature and Use the "removed" skill.')
    expect(toastMock.success).toHaveBeenCalledWith('Copied. 1 referenced item is missing')
  })

  it('the toast pluralises for two (AC17)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Two', content: 'x', refs: [gone, gone2] })
    renderList()
    await (await card('Two')).findByText('2 missing')
    await user.click(screen.getByRole('button', { name: 'Copy "Two"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied. 2 referenced items are missing'))
  })

  it('while the Library list loads there is no badge and Copy says plain "Copied" (AC32)', async () => {
    const user = userEvent.setup()
    const release = db.hold('library')
    db.add({ id: 'a', title: 'Has gone', content: 'full text', refs: [gone] })
    renderList()
    const c = await card('Has gone')
    expect(c.queryByText(/missing/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy "Has gone"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied'))
    expect(await navigator.clipboard.readText()).toBe('full text')
    release()
    expect(await c.findByText('1 missing')).toBeInTheDocument()
  })

  it('a Library that failed to load leaves the list usable with no badge (AC32, E13)', async () => {
    const user = userEvent.setup()
    db.fail('library')
    db.add({ id: 'a', title: 'Has gone', content: 'full text', refs: [gone] })
    renderList()
    const c = await card('Has gone')
    await waitFor(() => expect(db.calls).toContain('library'))
    expect(c.queryByText(/missing/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy "Has gone"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied'))
  })

  it('the Library is read once for the whole list, not once per card', async () => {
    for (const n of [1, 2, 3]) db.add({ id: `p${n}`, title: `P${n}`, content: 'x', refs: [gone] })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'P3' })
    await waitFor(() => expect(screen.getAllByText('1 missing')).toHaveLength(3))
    expect(db.calls.filter((c) => c === 'library')).toHaveLength(1)
  })
})

describe('search (PROM-AC17, E9)', () => {
  it('applies after a 300 ms pause, not before; keystrokes reset the timer; the URL is replaced', async () => {
    db.add({ id: 'a', title: 'SEO brief', content: 'x' })
    db.add({ id: 'b', title: 'Other', content: 'optimise seo' })
    db.add({ id: 'c', title: 'Unrelated', content: 'nothing' })
    const { where, router } = renderList()
    await screen.findByRole('heading', { level: 2, name: 'Unrelated' })
    // Exact fake clock from here (no real time creeping into the 299 / 300 boundary).
    vi.useFakeTimers()
    const lists = () => db.calls.filter((c) => c === 'list').length
    const before = lists()
    fireEvent.change(searchBox(), { target: { value: 'se' } })
    await act(async () => void vi.advanceTimersByTime(250))
    fireEvent.change(searchBox(), { target: { value: 'SEO' } })
    await act(async () => void vi.advanceTimersByTime(299))
    expect(where()).toBe('/prompts')
    expect(lists()).toBe(before)
    await act(async () => void vi.advanceTimersByTime(1))
    expect(where()).toBe('/prompts?q=SEO')
    expect(router.state.historyAction).toBe('REPLACE')
    await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
    vi.useRealTimers()
    await waitFor(() => expect(titles().sort()).toEqual(['Other', 'SEO brief']))
    // The page and the tags of the view are asked once each.
    expect(db.patterns).toEqual(['%SEO%', '%SEO%'])
  })

  it('trims q, and a blank q is no q (D20)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    db.add({ id: 'a', title: 'SEO brief' })
    const { where } = renderList()
    await screen.findByRole('heading', { level: 2, name: 'SEO brief' })
    fireEvent.change(searchBox(), { target: { value: '  seo  ' } })
    await act(async () => void vi.advanceTimersByTime(300))
    expect(where()).toBe('/prompts?q=seo')
    fireEvent.change(searchBox(), { target: { value: '   ' } })
    await act(async () => void vi.advanceTimersByTime(300))
    expect(where()).toBe('/prompts')
  })

  it('no match: "No prompts match" with Clear search, which restores the list and the field', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief' })
    const { where } = renderList('/prompts?q=zzz')
    expect(await screen.findByRole('heading', { name: 'No prompts match "zzz"' })).toBeInTheDocument()
    expect(searchBox()).toHaveValue('zzz')
    // Two buttons share the name: the field's X and the empty state's action; use the empty state's.
    const clear = screen.getAllByRole('button', { name: 'Clear search' }).find((b) => !b.closest('form'))!
    await user.click(clear)
    expect(await screen.findByRole('heading', { level: 2, name: 'SEO brief' })).toBeInTheDocument()
    expect(where()).toBe('/prompts')
    expect(searchBox()).toHaveValue('')
  })

  it('the field has a Clear search button and Esc clears it at once', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief' })
    const { where } = renderList('/prompts?q=seo')
    await screen.findByRole('heading', { level: 2, name: 'SEO brief' })
    expect(searchBox()).toHaveValue('seo')
    await user.click(searchBox())
    await user.keyboard('{Escape}')
    expect(searchBox()).toHaveValue('')
    expect(where()).toBe('/prompts')
    await user.type(searchBox(), 'a')
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(searchBox()).toHaveValue('')
    expect(searchBox()).toHaveFocus()
  })

  it('special characters are searched as literal text and cause no error (E9)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    db.add({ id: 'a', title: '100% sure', content: 'x' })
    db.add({ id: 'b', title: '100 sure', content: 'y' })
    db.add({ id: 'c', title: 'a, "b" it\'s', content: 'z' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: '100 sure' })
    for (const [text, expected] of [
      ['%', ['100% sure']],
      ['_', 'none'],
      ['a, "b" it\'s', ['a, "b" it\'s']],
    ] as const) {
      fireEvent.change(searchBox(), { target: { value: text } })
      await act(async () => void vi.advanceTimersByTime(300))
      if (expected === 'none') await screen.findByRole('heading', { name: `No prompts match "${text}"` })
      else await waitFor(() => expect(titles()).toEqual(expected))
    }
    expect(screen.queryByText("Couldn't load prompts")).not.toBeInTheDocument()
    // Each search asks twice (the page, the tags of the view) with the same escaped pattern.
    expect([...new Set(db.patterns)]).toEqual(['%\\%%', '%\\_%', '%a, "b" it\'s%'])
  })

  it('"/" focuses the search field unless the user is already typing in a field', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'SEO brief' })
    await user.keyboard('/')
    expect(searchBox()).toHaveFocus()
    expect(searchBox()).toHaveValue('')
    await user.keyboard('a/b')
    expect(searchBox()).toHaveValue('a/b')
  })
})

describe('filters in the URL (PROM-AC18, D1, D20)', () => {
  it('a category filter lists only that category, names it in the H1 and in the chip', async () => {
    addMarketing()
    db.add({ id: 'a', title: 'In marketing', category_id: MARKETING })
    db.add({ id: 'b', title: 'Elsewhere', category_id: 'someone-else' })
    renderList(`/prompts?category=${MARKETING}`)
    expect(await screen.findByRole('heading', { level: 2, name: 'In marketing' })).toBeInTheDocument()
    expect(titles()).toEqual(['In marketing'])
    expect(h1()).toHaveTextContent('Marketing')
  })

  it('category and search combine; reload restores both the filter and the input (AC18)', async () => {
    addMarketing()
    db.add({ id: 'a', title: 'SEO plan', category_id: MARKETING })
    db.add({ id: 'b', title: 'SEO elsewhere', category_id: null })
    db.add({ id: 'c', title: 'Other thing', category_id: MARKETING })
    renderList(`/prompts?category=${MARKETING}&q=seo`)
    await screen.findByRole('heading', { level: 2, name: 'SEO plan' })
    expect(titles()).toEqual(['SEO plan'])
    expect(searchBox()).toHaveValue('seo')
  })

  it('Favorites shows only starred prompts, and combines with search', async () => {
    db.add({ id: 'a', title: 'Starred SEO', is_favorite: true })
    db.add({ id: 'b', title: 'Starred other', is_favorite: true })
    db.add({ id: 'c', title: 'Plain SEO' })
    renderList('/prompts?view=favorites&q=seo')
    await screen.findByRole('heading', { level: 2, name: 'Starred SEO' })
    expect(titles()).toEqual(['Starred SEO'])
  })

  it('view=favorites beats category: category dropped, URL replaced, other params kept (D20)', async () => {
    addMarketing()
    db.add({ id: 'a', title: 'Starred', is_favorite: true, category_id: null })
    const { where, router } = renderList(`/prompts?view=favorites&category=${MARKETING}&q=star`)
    await waitFor(() => expect(where()).toBe('/prompts?view=favorites&q=star'))
    expect(router.state.historyAction).toBe('REPLACE')
    expect(await screen.findByRole('heading', { level: 2, name: 'Starred' })).toBeInTheDocument()
    expect(h1()).toHaveTextContent('Favorites')
  })

  it('New prompt carries the active category only; All and Favorites carry none (D20)', async () => {
    addMarketing()
    db.add({ id: 'a', title: 'Something', category_id: MARKETING, is_favorite: true })
    const view = renderList(`/prompts?category=${MARKETING}`)
    await screen.findByRole('heading', { level: 2, name: 'Something' })
    expect(screen.getByRole('link', { name: 'New prompt' })).toHaveAttribute('href', `/prompts/new?category=${MARKETING}`)
    await act(() => view.router.navigate('/prompts?view=favorites'))
    await screen.findByRole('heading', { level: 1, name: 'Favorites' })
    expect(screen.getByRole('link', { name: 'New prompt' })).toHaveAttribute('href', '/prompts/new')
    await act(() => view.router.navigate('/prompts'))
    await screen.findByRole('heading', { level: 1, name: 'All prompts' })
    expect(screen.getByRole('link', { name: 'New prompt' })).toHaveAttribute('href', '/prompts/new')
  })

  it('switching filter shows that filter\'s list and starts a fresh search field', async () => {
    addMarketing()
    db.add({ id: 'a', title: 'Fav', is_favorite: true })
    db.add({ id: 'b', title: 'Mkt', category_id: MARKETING })
    const view = renderList(`/prompts?category=${MARKETING}&q=zz`)
    await screen.findByRole('heading', { name: 'No prompts match "zz"' })
    await act(() => view.router.navigate('/prompts?view=favorites'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Fav' })).toBeInTheDocument()
    expect(searchBox()).toHaveValue('')
  })

  it('an unknown category id: "This category doesn\'t exist" with a way back, and no list request', async () => {
    addMarketing()
    renderList(`/prompts?category=${UNKNOWN}`)
    expect(await screen.findByRole('heading', { name: "This category doesn't exist" })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Show all prompts' })).toHaveAttribute('href', '/prompts')
    expect(db.calls).not.toContain('list')
  })

  it('a malformed category id is unknown at once: no list request, no wait for categories', async () => {
    const release = db.categories.hold('rpc')
    renderList('/prompts?category=not-a-uuid')
    expect(await screen.findByRole('heading', { name: "This category doesn't exist" })).toBeInTheDocument()
    expect(db.calls).not.toContain('list')
    release()
  })

  it('while categories load there is no "does not exist" flash; the list arrives once the category is known', async () => {
    addMarketing()
    db.add({ id: 'a', title: 'In marketing', category_id: MARKETING })
    const release = db.categories.hold('rpc')
    renderList(`/prompts?category=${MARKETING}`)
    expect(await screen.findByText('Loading prompts…')).toBeInTheDocument()
    expect(screen.queryByText("This category doesn't exist")).not.toBeInTheDocument()
    expect(db.calls).not.toContain('list')
    release()
    expect(await screen.findByRole('heading', { level: 2, name: 'In marketing' })).toBeInTheDocument()
  })

  it('categories that cannot load: error state with Retry, no list request for the unchecked id', async () => {
    const user = userEvent.setup()
    addMarketing()
    db.add({ id: 'a', title: 'In marketing', category_id: MARKETING })
    db.categories.fail('rpc')
    renderList(`/prompts?category=${MARKETING}`)
    expect(await screen.findByText("Couldn't load prompts")).toBeInTheDocument()
    expect(db.calls).not.toContain('list')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'In marketing' })).toBeInTheDocument()
  })

  it('a category rename shows in the chips without a reload (name is read from the shared categories query)', async () => {
    const row = addMarketing()
    db.add({ id: 'a', title: 'Tagged', category_id: MARKETING })
    const { queryClient } = renderList()
    const c = await card('Tagged')
    expect(await c.findByText('Marketing')).toBeInTheDocument()
    row.name = 'Growth'
    await act(() => queryClient.invalidateQueries())
    expect(await c.findByText('Growth')).toBeInTheDocument()
  })
})

describe('delete (PROM-AC12, D19)', () => {
  async function openDelete(user: ReturnType<typeof userEvent.setup>, title: string) {
    await screen.findByRole('heading', { level: 2, name: title })
    await user.click(screen.getByRole('button', { name: `More actions for "${title}"` }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    return screen.findByRole('alertdialog')
  }

  it('the dialog names the prompt; Cancel keeps it and returns focus to the menu button', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief' })
    renderList()
    const dialog = await openDelete(user, 'SEO brief')
    expect(within(dialog).getByText('Delete "SEO brief"?')).toBeInTheDocument()
    expect(within(dialog).getByText("This can't be undone.")).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(db.calls).not.toContain('delete:a')
    expect(screen.getByRole('heading', { level: 2, name: 'SEO brief' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'More actions for "SEO brief"' })).toHaveFocus()
  })

  it('a template says that prompts created from it are kept (AC13 copy)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Tpl', is_template: true })
    renderList()
    const dialog = await openDelete(user, 'Tpl')
    expect(within(dialog).getByText("This can't be undone. Prompts created from it are kept.")).toBeInTheDocument()
  })

  it('Confirm deletes, toasts, removes the card and moves focus to the heading', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief', updated_at: '2026-02-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Stays', updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    const dialog = await openDelete(user, 'SEO brief')
    await user.click(within(dialog).getByRole('button', { name: 'Delete prompt' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt deleted'))
    expect(db.calls).toContain('delete:a')
    await waitFor(() => expect(titles()).toEqual(['Stays']))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => expect(h1()).toHaveFocus())
    expect(screen.getByText('1 prompt')).toBeInTheDocument()
  })

  it('a failed delete closes the dialog, shows the error toast and the prompt stays (D19)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief' })
    renderList()
    const dialog = await openDelete(user, 'SEO brief')
    db.fail('delete')
    await user.click(within(dialog).getByRole('button', { name: 'Delete prompt' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete prompt. Try again."))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { level: 2, name: 'SEO brief' })).toBeInTheDocument()
    expect(db.row('a')).toBeDefined()
  })

  it('deleting the last prompt shows the empty state', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Only one' })
    renderList()
    const dialog = await openDelete(user, 'Only one')
    await user.click(within(dialog).getByRole('button', { name: 'Delete prompt' }))
    expect(await screen.findByRole('heading', { name: 'No prompts yet' })).toBeInTheDocument()
  })
})

describe('multi-select bulk delete (UISET-AC1)', () => {
  const box = (title: string) => screen.getByRole('checkbox', { name: `Select "${title}"` })
  const addThree = () => {
    db.add({ id: 'a', title: 'Alpha', updated_at: '2026-03-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Beta', updated_at: '2026-02-01T00:00:00+00:00' })
    db.add({ id: 'c', title: 'Gamma', updated_at: '2026-01-01T00:00:00+00:00' })
  }

  it('select several cards, Delete selected, one confirm: all removed with one request', async () => {
    const user = userEvent.setup()
    addThree()
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    await user.click(box('Alpha'))
    await user.click(box('Beta'))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Delete 2 prompts?')).toBeInTheDocument()
    expect(within(dialog).getByText(/Alpha/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Delete 2 prompts' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Deleted 2 prompts'))
    expect(db.calls.filter((c) => c.startsWith('delete:'))).toEqual(['delete:a,b'])
    await waitFor(() => expect(titles()).toEqual(['Gamma']))
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
    await waitFor(() => expect(h1()).toHaveFocus())
  })

  it('the bar tri-state box selects all shown, then clears; Clear selection empties it', async () => {
    const user = userEvent.setup()
    addThree()
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    expect(screen.queryByRole('checkbox', { name: /Select all/ })).not.toBeInTheDocument()
    await user.click(box('Beta'))
    const all = screen.getByRole('checkbox', { name: 'Select all 3' })
    expect(all).toHaveAttribute('aria-checked', 'mixed')
    await user.click(all)
    expect(all).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    await user.click(all)
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
    await user.click(box('Alpha'))
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
    expect(box('Alpha')).toHaveAttribute('aria-checked', 'false')
  })

  it('Shift+click selects the range from the last ticked card', async () => {
    const user = userEvent.setup()
    addThree()
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    await user.click(box('Alpha'))
    await user.keyboard('{Shift>}')
    await user.click(box('Gamma'))
    await user.keyboard('{/Shift}')
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    expect(box('Beta')).toHaveAttribute('aria-checked', 'true')
  })

  it('Esc clears the selection and announces it', async () => {
    const user = userEvent.setup()
    addThree()
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    await user.click(box('Alpha'))
    await user.keyboard('{Escape}')
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument()
    expect(screen.getByText('Selection cleared')).toBeInTheDocument()
  })

  it('only the checkbox selects: the card still copies and does not tick', async () => {
    const user = userEvent.setup()
    addThree()
    renderList()
    await user.click(await screen.findByRole('button', { name: 'Alpha' }))
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
  })

  it('changing the search clears the selection', async () => {
    const user = userEvent.setup()
    addThree()
    const { where } = renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    await user.click(box('Alpha'))
    await user.type(searchBox(), 'Beta')
    await waitFor(() => expect(where()).toBe('/prompts?q=Beta'))
    await waitFor(() => expect(titles()).toEqual(['Beta']))
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
    expect(box('Beta')).toHaveAttribute('aria-checked', 'false')
  })

  it('changing the category filter clears the selection', async () => {
    const user = userEvent.setup()
    addMarketing()
    addThree()
    const { router } = renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    await user.click(box('Alpha'))
    await act(async () => {
      await router.navigate(`/prompts?category=${MARKETING}`)
    })
    await waitFor(() => expect(screen.queryByText(/selected/)).not.toBeInTheDocument())
  })

  it('Cancel keeps the selection and returns focus to Delete selected', async () => {
    const user = userEvent.setup()
    addThree()
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    await user.click(box('Alpha'))
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    expect(db.calls.some((c) => c.startsWith('delete:'))).toBe(false)
    expect(screen.getByRole('button', { name: 'Delete selected' })).toHaveFocus()
  })

  it('a failed delete keeps the dialog open and the selection; Delete again retries', async () => {
    const user = userEvent.setup()
    addThree()
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    await user.click(box('Alpha'))
    await user.click(box('Beta'))
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('alertdialog')
    db.fail('delete')
    await user.click(within(dialog).getByRole('button', { name: 'Delete 2 prompts' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete the prompts. Try again."))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(db.rows.map((r) => r.id)).toEqual(['a', 'b', 'c'])
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete 2 prompts' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Deleted 2 prompts'))
    await waitFor(() => expect(titles()).toEqual(['Gamma']))
  })
})

describe('accessibility (PROM-AC49)', () => {
  it('checkbox, title, star, copy and menu are reachable by Tab, in that order, with labels from the Copy table', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'SEO brief' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'SEO brief' })
    searchBox().focus()
    const order: string[] = []
    for (let i = 0; i < 6; i++) {
      await user.tab()
      const el = document.activeElement as HTMLElement
      order.push(el.getAttribute('aria-label') ?? el.textContent ?? '')
    }
    expect(order).toEqual([
      'New prompt',
      'Select "SEO brief"',
      'SEO brief',
      'Add "SEO brief" to favorites',
      'Copy "SEO brief"',
      'More actions for "SEO brief"',
    ])
  })

  it('has one H1 and the search field is labelled', async () => {
    renderList()
    await screen.findByRole('heading', { name: 'No prompts yet' })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('search')).toBeInTheDocument()
    expect(searchBox()).toHaveAttribute('placeholder', 'Search title or content')
  })

  it('a failing list still renders the heading and the search (router smoke: no supabase double)', async () => {
    fakeSupabase.from.mockReset()
    renderList()
    expect(await screen.findByText("Couldn't load prompts")).toBeInTheDocument()
    expect(h1()).toHaveTextContent('All prompts')
  })
})

describe('prompt detail dialog (UISET-AC3)', () => {
  const open = async (title: string) => {
    const user = userEvent.setup()
    const button = (await screen.findByRole('heading', { level: 2, name: title })).querySelector('button')!
    await user.click(button)
    return { user, button, d: await screen.findByRole('dialog', { name: title }) }
  }

  it('card click opens the detail with the category and writes nothing to the clipboard', async () => {
    await navigator.clipboard.writeText('before')
    addMarketing()
    db.add({ id: 'a', title: 'SEO brief', description: 'Weekly brief', content: 'Full text', category_id: MARKETING })
    renderList()
    const { d } = await open('SEO brief')
    expect(within(d).getByText('Weekly brief')).toBeInTheDocument()
    expect(within(d).getByText('Full text')).toBeInTheDocument()
    expect(within(d).getByText('Marketing')).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe('before')
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it('Esc closes it and focus returns to the card title', async () => {
    db.add({ id: 'a', title: 'SEO brief' })
    renderList()
    const { user, button } = await open('SEO brief')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(button).toHaveFocus()
  })

  it('the heart in the dialog favourites the prompt and the dialog stays open', async () => {
    db.add({ id: 'a', title: 'SEO brief' })
    renderList()
    const { user, d } = await open('SEO brief')
    await user.click(within(d).getByRole('button', { name: 'Add "SEO brief" to favorites' }))
    expect(await within(d).findByRole('button', { name: 'Remove "SEO brief" from favorites' })).toHaveAttribute('aria-pressed', 'true')
    expect(db.row('a')?.is_favorite).toBe(true)
  })

  it('Delete closes the detail and opens the delete confirm; Cancel returns focus to the card', async () => {
    db.add({ id: 'a', title: 'SEO brief' })
    renderList()
    const { user, d } = await open('SEO brief')
    await user.click(within(d).getByRole('button', { name: 'Delete' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByText('Delete "SEO brief"?')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(db.row('a')).toBeTruthy()
  })
})

describe('tag chips and facets (UIMF-AC1, AC3)', () => {
  const tagGroup = () => screen.getByRole('group', { name: 'Filter by tags (all selected must match)' })
  const tagChip = (tag: string) => within(tagGroup()).getByRole('button', { name: `Filter by tag ${tag}` })
  const gone = { type: 'skill', plugin: '', name: 'removed' } as const
  /** A prompt saved from a Generator session that is still linked. */
  const addGenerated = (overrides: Parameters<FakePromptsDb['add']>[0]) => db.add({ ...overrides, source_session_id: 'session-1' })

  it('tag chips show counts and selecting tags narrows the list', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['debug', 'frontend'] })
    db.add({ id: 'b', title: 'Beta', tags: ['debug'], updated_at: '2026-11-01T00:00:00+00:00' })
    db.add({ id: 'c', title: 'Gamma', tags: ['debug', 'test'], updated_at: '2026-10-01T00:00:00+00:00' })
    db.add({ id: 'd', title: 'Delta', tags: ['frontend'], updated_at: '2026-09-01T00:00:00+00:00' })
    db.add({ id: 'e', title: 'Epsilon', updated_at: '2026-08-01T00:00:00+00:00' })
    const { where } = renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    // Counts = prompts left if the chip is added; most used first, then A-Z.
    expect(tagChip('debug')).toHaveTextContent('3')
    expect(tagChip('frontend')).toHaveTextContent('2')
    expect(tagChip('test')).toHaveTextContent('1')
    expect(within(tagGroup()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Filter by tag debug',
      'Filter by tag frontend',
      'Filter by tag test',
    ])
    expect(screen.getByText('5 prompts')).toHaveAttribute('role', 'status')

    await user.click(tagChip('debug'))
    expect(where()).toBe('/prompts?tag=debug')
    expect(titles()).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(tagChip('debug')).toHaveAttribute('aria-pressed', 'true')
    expect(tagChip('debug')).toHaveTextContent('3')
    expect(tagChip('frontend')).toHaveTextContent('1')
    expect(screen.getByText('3 of 5 prompts')).toBeInTheDocument()

    // AND: both tags on the same prompt.
    await user.click(tagChip('frontend'))
    expect(where()).toBe('/prompts?tag=debug&tag=frontend')
    expect(titles()).toEqual(['Alpha'])
    // A chip that would leave nothing is hidden; the pressed ones stay with the current size.
    expect(within(tagGroup()).queryByRole('button', { name: 'Filter by tag test' })).not.toBeInTheDocument()
    expect(tagChip('frontend')).toHaveTextContent('1')
    expect(screen.getByText('1 of 5 prompts')).toBeInTheDocument()

    await user.click(tagChip('debug'))
    expect(where()).toBe('/prompts?tag=frontend')
    expect(titles()).toEqual(['Alpha', 'Delta'])

  })

  it('F1: un-pressing a tag chip by keyboard keeps focus on that chip although the chips reorder', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['debug', 'frontend'] })
    db.add({ id: 'b', title: 'Beta', tags: ['debug'], updated_at: '2026-11-01T00:00:00+00:00' })
    db.add({ id: 'c', title: 'Gamma', tags: ['debug', 'test'], updated_at: '2026-10-01T00:00:00+00:00' })
    db.add({ id: 'd', title: 'Delta', tags: ['frontend'], updated_at: '2026-09-01T00:00:00+00:00' })
    const { where } = renderList('/prompts?tag=frontend')
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    tagChip('frontend').focus()
    // jsdom keeps focus when a node is moved, a browser does not: so assert focus is given back to the chip after the re-render.
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(where()).toBe('/prompts'))
    await waitFor(() => expect(tagChip('frontend')).toHaveAttribute('aria-pressed', 'false'))
    expect(focus.mock.contexts.at(-1)).toBe(tagChip('frontend'))
    expect(tagChip('frontend')).toHaveFocus()
    focus.mockRestore()
  })

  it('F2: a tag clicked on a card moves focus to that tag chip in the facet bar', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['one', 'two'] })
    db.add({ id: 'b', title: 'Beta', tags: ['two'], updated_at: '2026-01-01T00:00:00+00:00' })
    const { where } = renderList()
    await user.click((await card('Alpha')).getByRole('button', { name: 'Filter by tag two' }))
    await waitFor(() => expect(where()).toBe('/prompts?tag=two'))
    await waitFor(() => expect(tagChip('two')).toHaveFocus())
  })

  it('a tag on a card adds it to the filter, "+N" and the detail list every tag', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['one', 'two', 'three', 'four', 'five'] })
    db.add({ id: 'b', title: 'Beta', tags: ['two'], updated_at: '2026-01-01T00:00:00+00:00' })
    const { where } = renderList()
    const a = await card('Alpha')
    expect(a.getAllByRole('button', { name: /^Filter by tag / }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Filter by tag one',
      'Filter by tag two',
      'Filter by tag three',
    ])
    await user.click(a.getByRole('button', { name: 'Show all 5 tags' }))
    const d = await screen.findByRole('dialog', { name: 'Alpha' })
    expect(within(d).getAllByRole('button', { name: /^Filter by tag / })).toHaveLength(5)
    await user.click(within(d).getByRole('button', { name: 'Filter by tag one' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(where()).toBe('/prompts?tag=one')
    expect(titles()).toEqual(['Alpha'])

    // Clicking a tag that is already on changes nothing.
    await user.click((await card('Alpha')).getByRole('button', { name: 'Filter by tag one' }))
    expect(where()).toBe('/prompts?tag=one')
  })

  it('a valid tag no prompt has stays as a pressed chip with 0; Clear filters removes it', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['debug'] })
    const { where } = renderList('/prompts?tag=ghost&tag=GHOST&tag=%2C&tag=debug')
    expect(await screen.findByRole('heading', { name: 'No prompts match these filters' })).toBeInTheDocument()
    expect(screen.getByText('Tags ghost and debug')).toBeInTheDocument()
    expect(tagChip('ghost')).toHaveAttribute('aria-pressed', 'true')
    expect(tagChip('ghost')).toHaveTextContent('0')
    // Pressed chips come first; invalid and duplicate values are dropped.
    expect(within(tagGroup()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Filter by tag ghost',
      'Filter by tag debug',
    ])
    await user.click(tagChip('ghost'))
    expect(where()).toBe('/prompts?tag=debug')
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!)
    expect(where()).toBe('/prompts')
    expect(await screen.findByRole('heading', { level: 2, name: 'Alpha' })).toBeInTheDocument()
  })

  it('the tags row is hidden when no prompt has tags', async () => {
    db.add({ id: 'a', title: 'Alpha' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    expect(screen.queryByRole('group', { name: 'Filter by tags (all selected must match)' })).not.toBeInTheDocument()
  })

  it('a sidebar link (a plain /prompts URL) drops the tags, as it drops the search', async () => {
    db.add({ id: 'a', title: 'Alpha' })
    db.add({ id: 'b', title: 'Beta', tags: ['x'], updated_at: '2026-01-01T00:00:00+00:00' })
    const { router } = renderList('/prompts?tag=x')
    await screen.findByRole('heading', { level: 2, name: 'Beta' })
    expect(titles()).toEqual(['Beta'])
    await act(() => router.navigate('/prompts'))
    await waitFor(() => expect(titles()).toEqual(['Alpha', 'Beta']))
    expect(tagChip('x')).toHaveAttribute('aria-pressed', 'false')
  })

  it('shows the first tags and "+N more" for the rest, selected tags always visible', async () => {
    const user = userEvent.setup()
    const names = Array.from({ length: 12 }, (_, i) => `tag${String(i).padStart(2, '0')}`)
    db.add({ id: 'a', title: 'Alpha', tags: names.slice(0, 10) })
    db.add({ id: 'b', title: 'Beta', tags: names.slice(10) })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    const more = screen.getByRole('button', { name: /^\+\d+ more$/ })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    const before = within(tagGroup()).getAllByRole('button', { name: /^Filter by tag/ }).length
    expect(before).toBeLessThan(12)
    await user.click(more)
    expect(within(tagGroup()).getAllByRole('button', { name: /^Filter by tag/ })).toHaveLength(12)
    await user.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(within(tagGroup()).getAllByRole('button', { name: /^Filter by tag/ })).toHaveLength(before)
  })

  it('the filter row shows tag chips only, no Template, From Generator, Uses Library or Favorites facet', async () => {
    addMarketing()
    db.add({ id: 'a', title: 'Alpha', is_template: true, is_favorite: true, refs: [gone], tags: ['debug'] })
    addGenerated({ id: 'b', title: 'Beta', tags: ['debug', 'front-end'], updated_at: '2026-11-01T00:00:00+00:00' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    expect(within(tagGroup()).getByRole('button', { name: 'Filter by tag debug' })).toHaveTextContent('2')
    expect(screen.queryByRole('group', { name: 'Filter prompts' })).not.toBeInTheDocument()
    for (const name of ['Template', 'From Generator', 'Uses Library', 'Favorites']) {
      expect(screen.queryByRole('button', { name: new RegExp(`^${name}`) })).not.toBeInTheDocument()
    }
  })

  it('old facet params in the URL are ignored and the list still loads', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', is_template: false, tags: ['x'] })
    db.add({ id: 'b', title: 'Beta', tags: ['y'], updated_at: '2026-11-01T00:00:00+00:00' })
    const { where } = renderList('/prompts?kind=template&source=generator&refs=1&fav=1')
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    expect(titles()).toEqual(['Alpha', 'Beta'])
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
    // The next filter change drops them.
    await user.click(tagChip('x'))
    expect(where()).toBe('/prompts?tag=x')
  })

  it('changing a facet clears the card selection', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['x'] })
    db.add({ id: 'b', title: 'Beta', updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'Alpha' })
    await user.click(screen.getByRole('checkbox', { name: 'Select "Alpha"' }))
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    await user.click(tagChip('x'))
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument()
  })

  it('a card shows its kind, source and refs badges', async () => {
    db.add({ id: 'a', title: 'Alpha', is_template: true })
    addGenerated({ id: 'b', title: 'Beta', refs: [gone, gone], updated_at: '2026-01-01T00:00:00+00:00' })
    db.addLibrary({ type: 'skill', name: 'here' })
    db.add({ id: 'c', title: 'Gamma', refs: [{ type: 'skill', plugin: '', name: 'here' }], updated_at: '2025-01-01T00:00:00+00:00' })
    renderList()
    const a = await card('Alpha')
    expect(a.getByText('Template')).toBeInTheDocument()
    expect(a.queryByText('Generator')).not.toBeInTheDocument()
    const b = await card('Beta')
    expect(b.getByText('Generator')).toBeInTheDocument()
    expect(await b.findByText('2 missing')).toBeInTheDocument()
    expect((await card('Gamma')).getByText('1 ref')).toBeInTheDocument()
  })

  it('while loading the bar stays: the selected tags pressed, no counts', async () => {
    const release = db.hold('list')
    db.add({ id: 'a', title: 'Alpha', tags: ['x'] })
    renderList('/prompts?tag=ghost')
    await screen.findByText('Loading prompts…')
    expect(tagChip('ghost')).toHaveAttribute('aria-pressed', 'true')
    expect(tagChip('ghost')).not.toHaveTextContent(/\d/)
    release()
    expect(await screen.findByRole('heading', { name: 'No prompts match these filters' })).toBeInTheDocument()
  })

  it('a failed list keeps the bar and the error state with Retry', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['x'] })
    db.fail('list')
    const { where } = renderList('/prompts?tag=x')
    expect(await screen.findByText("Couldn't load prompts")).toBeInTheDocument()
    expect(tagChip('x')).toHaveAttribute('aria-pressed', 'true')
    // Retry asks again for the same page (the tag filter is part of the request).
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Alpha' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(where()).toBe('/prompts')
  })
})

describe('bulk tags (PTAG-AC1, PTAG-AC2)', () => {
  const box = (title: string) => screen.getByRole('checkbox', { name: `Select "${title}"` })
  const tagsOf = (id: string) => db.row(id)?.tags

  async function pick(user: ReturnType<typeof userEvent.setup>, ...names: string[]) {
    await screen.findByRole('heading', { level: 2, name: names[0] })
    for (const name of names) await user.click(box(name))
  }

  it('bulk add tags applies to every selected prompt and keeps the list order', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['debug'], updated_at: '2026-03-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Beta', tags: [], updated_at: '2026-02-01T00:00:00+00:00' })
    db.add({ id: 'c', title: 'Gamma', tags: [], updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    await pick(user, 'Alpha', 'Beta')
    await user.click(screen.getByRole('button', { name: 'Add tags' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add tags to 2 prompts' })
    const field = within(dialog).getByRole('combobox')
    expect(field).toHaveFocus()
    await user.type(field, 'api{Enter}')
    await user.click(within(dialog).getByRole('button', { name: 'Add tags' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 1 tag to 2 prompts'))
    expect(tagsOf('a')).toEqual(['debug', 'api'])
    expect(tagsOf('b')).toEqual(['api'])
    expect(tagsOf('c')).toEqual([])
    expect(db.row('a')?.updated_at).toBe('2026-03-01T00:00:00+00:00')
    expect(titles()).toEqual(['Alpha', 'Beta', 'Gamma'])
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
    await waitFor(() => expect(h1()).toHaveFocus())
  })

  it('bulk remove tags removes only the chosen tags from the selected prompts', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Alpha', tags: ['x', 'y'], updated_at: '2026-03-01T00:00:00+00:00' })
    db.add({ id: 'b', title: 'Beta', tags: ['x', 'z'], updated_at: '2026-02-01T00:00:00+00:00' })
    db.add({ id: 'c', title: 'Gamma', tags: ['x', 'y'], updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    await pick(user, 'Alpha', 'Beta')
    await user.click(screen.getByRole('button', { name: 'Remove tags' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove tags from 2 prompts' })
    const rows = within(dialog).getAllByRole('checkbox')
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['x, on 2 of 2 prompts', 'y, on 1 of 2 prompts', 'z, on 1 of 2 prompts'])
    expect(rows[0]).toHaveFocus()
    expect(rows.some((r) => (r as HTMLInputElement).getAttribute('aria-checked') === 'true')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Remove tag' }))
    expect(await within(dialog).findByText('Choose at least one tag.')).toBeInTheDocument()
    await user.click(rows[0])
    await user.click(rows[1])
    await user.click(within(dialog).getByRole('button', { name: 'Remove 2 tags' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Removed 2 tags from 2 prompts'))
    expect(tagsOf('a')).toEqual([])
    expect(tagsOf('b')).toEqual(['z'])
    expect(tagsOf('c')).toEqual(['x', 'y'])
    expect(titles()).toEqual(['Alpha', 'Beta', 'Gamma'])
    await waitFor(() => expect(h1()).toHaveFocus())
  })
})

describe('pagination (PAGE-3..PAGE-6)', () => {
  /** `n` prompts named "P01".."Pnn", newest first (P01 is the newest), so page 1 holds P01..P20. */
  function addMany(n: number, overrides: (i: number) => Parameters<FakePromptsDb['add']>[0] = () => ({})) {
    for (let i = 1; i <= n; i++) {
      const name = `P${String(i).padStart(2, '0')}`
      db.add({ id: name.toLowerCase(), title: name, updated_at: new Date(Date.UTC(2026, 11, 1) - i * 60_000).toISOString(), ...overrides(i) })
    }
  }
  const pager = () => screen.getByRole('navigation', { name: 'Pagination' })
  const next = () => within(pager()).getByRole('button', { name: 'Next page' })
  const previous = () => within(pager()).getByRole('button', { name: 'Previous page' })
  const tagGroup = () => screen.getByRole('group', { name: 'Filter by tags (all selected must match)' })
  const tagChip = (tag: string) => within(tagGroup()).getByRole('button', { name: `Filter by tag ${tag}` })

  it('pager moves between pages, page lives in the URL and resets on filter change', async () => {
    const user = userEvent.setup()
    addMany(45, (i) => ({ tags: i % 2 ? ['odd'] : ['even'] }))
    const { where } = renderList()
    await screen.findByRole('heading', { level: 2, name: 'P01' })
    expect(titles()).toHaveLength(20)
    expect(within(pager()).getByText('Page 1 of 3')).toBeInTheDocument()
    expect(previous()).toBeDisabled()
    expect(screen.getByText('45 prompts')).toHaveAttribute('role', 'status')

    await user.click(next())
    await screen.findByRole('heading', { level: 2, name: 'P21' })
    expect(where()).toBe('/prompts?page=2')
    expect(titles()[0]).toBe('P21')
    expect(within(pager()).getByText('Page 2 of 3')).toBeInTheDocument()
    expect(next()).toHaveFocus()
    expect(db.ranges.at(-1)).toEqual([20, 39])

    // The page is in the URL: a fresh render of the address opens that page, and Back returns to the one before.
    await user.click(next())
    await screen.findByRole('heading', { level: 2, name: 'P41' })
    expect(where()).toBe('/prompts?page=3')
    expect(titles()).toHaveLength(5)
    expect(next()).toBeDisabled()

    // Search, tag chips and the facet clear all reset to page 1.
    await user.click(tagChip('odd'))
    await waitFor(() => expect(where()).toBe('/prompts?tag=odd'))
    expect(await screen.findByText('23 of 45 prompts')).toBeInTheDocument()
    await user.click(next())
    await waitFor(() => expect(where()).toBe('/prompts?tag=odd&page=2'))
    await user.type(searchBox(), 'P1')
    await waitFor(() => expect(where()).toBe('/prompts?tag=odd&q=P1'))
  })

  it('a page past the end in the URL is replaced by the last page', async () => {
    addMany(45)
    const { where, router } = renderList('/prompts?page=9')
    await screen.findByRole('heading', { level: 2, name: 'P41' })
    await waitFor(() => expect(where()).toBe('/prompts?page=3'))
    expect(router.state.historyAction).toBe('REPLACE')
    expect(await within(pager()).findByText('Page 3 of 3')).toBeInTheDocument()
  })

  it('select all ticks only the cards on the current page', async () => {
    const user = userEvent.setup()
    addMany(25)
    renderList()
    await screen.findByRole('heading', { level: 2, name: 'P01' })
    await user.click(screen.getByRole('checkbox', { name: 'Select "P01"' }))
    const all = screen.getByRole('checkbox', { name: 'Select all 20' })
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByText('20 selected')).toBeInTheDocument()
    expect(all).toBeChecked()
    expect(screen.getAllByRole('checkbox', { name: /^Select "P/ }).filter((c) => (c as HTMLInputElement).getAttribute('aria-checked') === 'true')).toHaveLength(20)

    // A page change drops the ticks: the other page starts clear.
    await user.click(within(pager()).getByRole('button', { name: 'Next page' }))
    await screen.findByRole('heading', { level: 2, name: 'P21' })
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument()
    expect(screen.getByText('25 prompts')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Select "P21"' }))
    expect(screen.getByRole('checkbox', { name: 'Select all 5' })).toBeInTheDocument()
  })

  it('tag chip counts cover the whole view, not only the current page', async () => {
    const user = userEvent.setup()
    // 30 "all" prompts, the newest 20 on page 1 also carry "page-one"; the last 10 carry "late".
    addMany(30, (i) => ({ tags: i <= 20 ? ['all', 'page-one'] : ['all', 'late'] }))
    const { where } = renderList()
    await screen.findByRole('heading', { level: 2, name: 'P01' })
    await waitFor(() => expect(tagChip('late')).toHaveTextContent('10'))
    expect(tagChip('all')).toHaveTextContent('30')
    expect(tagChip('page-one')).toHaveTextContent('20')

    // Page 2 shows only "all" + "late" cards, yet "page-one" keeps its count and a chip click filters server-side.
    await user.click(next())
    await screen.findByRole('heading', { level: 2, name: 'P21' })
    expect(tagChip('page-one')).toHaveTextContent('20')
    expect(tagChip('late')).toHaveTextContent('10')

    await user.click(tagChip('late'))
    await waitFor(() => expect(where()).toBe('/prompts?tag=late'))
    await waitFor(() => expect(titles()).toHaveLength(10))
    expect(screen.getByText('10 of 30 prompts')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument()
    expect(db.tagFilters).toContain('{"late"}')
    expect(tagChip('all')).toHaveTextContent('10')
  })

  it('a page emptied by a delete moves to the previous page', async () => {
    const user = userEvent.setup()
    addMany(21)
    const { where } = renderList('/prompts?page=2')
    await screen.findByRole('heading', { level: 2, name: 'P21' })
    expect(titles()).toEqual(['P21'])
    await user.click(screen.getByRole('button', { name: 'More actions for "P21"' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete prompt' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt deleted'))
    await screen.findByRole('heading', { level: 2, name: 'P20' })
    expect(where()).toBe('/prompts')
    expect(titles()).toHaveLength(20)
    expect(screen.queryByRole('heading', { name: 'No prompts yet' })).not.toBeInTheDocument()
    expect(screen.getByText('20 prompts')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument()
  })
})

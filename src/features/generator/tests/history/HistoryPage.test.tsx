import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Providers } from '@/app/providers'
import { routes } from '@/app/router'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { createFakeHistoryDb, type FakeHistoryDb } from './fakeHistoryDb'

// The real routes, pages and generator api with Supabase patched at `supabase.from` (fakeHistoryDb).

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const SLOW = { timeout: 8000 } // the session page is a lazy chunk
const healthOk = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
const AT = '2026-12-01T10:00:00.000Z'

let db: FakeHistoryDb

function renderApp(url: string) {
  fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
  const router = createMemoryRouter(routes, { initialEntries: [url] })
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  return { router, where: () => router.state.location.pathname }
}

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  createFakePromptsDb().install()
  db = createFakeHistoryDb()
  db.install()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(healthOk), { headers: { 'Content-Type': 'application/json' } })),
  )
})
afterEach(() => vi.unstubAllGlobals())

const table = () => screen.findByRole('table', { name: 'Generator sessions' }, SLOW)
const rowLinks = async () =>
  within(await table())
    .getAllByRole('link')
    .filter((l) => l.hasAttribute('data-session-link'))
const linkTexts = async () => (await rowLinks()).map((l) => l.textContent)

async function openDelete(user: ReturnType<typeof userEvent.setup>, excerpt: string) {
  await user.click(await screen.findByRole('button', { name: `More actions for session "${excerpt}"` }, SLOW))
  await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
}
const confirmButton = async () =>
  within(await screen.findByRole('alertdialog')).getByRole('button', { name: /^(Delete session|Deleting…)$/ })

describe('list (PROM-AC60)', () => {
  it('shows sessions newest first with status (no Type column, LIB-AC26), relative time plus absolute time, and a live count', async () => {
    db.add({ intent: 'Older idea A', status: 'ready', updated_at: '2026-11-30T10:00:00+00:00' })
    const b = db.add({
      intent: 'Newer idea B',
      status: 'generating',
      updated_at: '2026-12-01T10:00:00+00:00',
    })
    renderApp('/generator/history')

    expect(await linkTexts()).toEqual(['Newer idea B', 'Older idea A'])
    expect(db.calls[0]).toBe('list:100')
    const rows = within(await table()).getAllByRole('row').slice(1)
    expect(within(rows[0]).queryByText('MCP config')).not.toBeInTheDocument()
    expect(within(rows[0]).getByText('Generating')).toBeInTheDocument()
    expect(within(rows[1]).queryByText('Prompt')).not.toBeInTheDocument()
    expect(within(rows[1]).getByText('Ready')).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Idea',
      'Status',
      'Updated',
      'Actions',
    ])
    const time = rows[0].querySelector('time')
    expect(time).toHaveAttribute('datetime', b.updated_at)
    expect(time?.getAttribute('title')).toBeTruthy()
    expect(time?.textContent).not.toBe('')
    expect(screen.getByText('2 sessions')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Generator history')
    expect(screen.getByRole('link', { name: 'New generator session' })).toHaveAttribute('href', '/generator')
  })

  it('cuts the idea at 100 characters with an ellipsis and leaves exactly 100 alone', async () => {
    db.add({ intent: 'x'.repeat(101), updated_at: '2026-12-01T11:00:00+00:00' })
    db.add({ intent: 'y'.repeat(100), updated_at: '2026-12-01T10:00:00+00:00' })
    renderApp('/generator/history')
    expect(await linkTexts()).toEqual([`${'x'.repeat(100)}…`, 'y'.repeat(100)])
  })
})

describe('states (PROM-AC62)', () => {
  it('loading: 6 skeleton rows, then the table', async () => {
    db.add()
    renderApp('/generator/history')
    await screen.findByRole('heading', { level: 1, name: 'Generator history' }, SLOW)
    expect(document.querySelectorAll('#main-content [data-slot="skeleton"]')).toHaveLength(6)
    await table()
  })

  it('empty: "No sessions yet" with one New generator session link', async () => {
    renderApp('/generator/history')
    expect(await screen.findByText('No sessions yet', {}, SLOW)).toBeInTheDocument()
    expect(screen.getByText('Sessions appear here after you generate a prompt.')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'New generator session' })).toHaveLength(1)
  })

  it('error: "Couldn\'t load sessions", and Retry loads the list', async () => {
    const user = userEvent.setup()
    db.add({ intent: 'Survivor' })
    db.fail('list')
    renderApp('/generator/history')
    expect(await screen.findByText("Couldn't load sessions", {}, SLOW)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await linkTexts()).toEqual(['Survivor'])
  })
})

describe('open (PROM-AC61, AC64)', () => {
  it('the idea link goes to /generator/:id and the session page loads there', async () => {
    const user = userEvent.setup()
    const row = db.add({
      intent: 'Open me',
      // A session saved before the clarify step was removed: its last reply is a clarify response.
      messages: [
        { role: 'user', step: 'clarify', payload: {}, at: AT },
        { role: 'assistant', step: 'clarify', payload: { summary: 'Summary of round 1', assumptions: [], questions: [] }, at: AT },
      ],
    })
    const { where } = renderApp('/generator/history')
    const [link] = await rowLinks()
    expect(link).toHaveAttribute('href', `/generator/${row.id}`)
    await user.click(link)
    expect(await screen.findByRole('button', { name: 'Generate' }, SLOW)).toBeInTheDocument()
    expect(screen.getByText('Open me')).toBeInTheDocument()
    expect(where()).toBe(`/generator/${row.id}`)
  })

  it('the row menu has Open (to the session) and Delete', async () => {
    const user = userEvent.setup()
    const row = db.add({ intent: 'Menu idea' })
    renderApp('/generator/history')
    await user.click(await screen.findByRole('button', { name: 'More actions for session "Menu idea"' }, SLOW))
    expect(await screen.findByRole('menuitem', { name: 'Open' })).toHaveAttribute('href', `/generator/${row.id}`)
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
  })

  it('a link to a session that no longer exists shows "Session not found" (AC64)', async () => {
    renderApp(`/generator/${crypto.randomUUID()}`)
    expect(await screen.findByText('Session not found', {}, SLOW)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to history' })).toHaveAttribute('href', '/generator/history')
  })
})

describe('delete (PROM-AC63, E22)', () => {
  it('names the idea; Cancel keeps the row and deletes nothing', async () => {
    const user = userEvent.setup()
    db.add({ intent: 'Keep me' })
    renderApp('/generator/history')
    await openDelete(user, 'Keep me')
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Delete session "Keep me"?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(await linkTexts()).toEqual(['Keep me'])
    expect(db.calls.some((c) => c.startsWith('delete'))).toBe(false)
    await waitFor(() => expect(screen.getByRole('button', { name: 'More actions for session "Keep me"' })).toHaveFocus())
  })

  it('Confirm deletes, toasts, removes the row, updates the count and focuses the next row link', async () => {
    const user = userEvent.setup()
    const first = db.add({ intent: 'First', updated_at: '2026-12-01T12:00:00+00:00' })
    db.add({ intent: 'Second', updated_at: '2026-12-01T11:00:00+00:00' })
    renderApp('/generator/history')
    await openDelete(user, 'First')
    await user.click(await confirmButton())

    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Session deleted'))
    expect(db.calls).toContain(`delete:${first.id}`)
    expect(await linkTexts()).toEqual(['Second'])
    expect(screen.getByText('1 session')).toHaveAttribute('role', 'status')
    await waitFor(() => expect(screen.getByRole('link', { name: 'Second' })).toHaveFocus())
  })

  it('deleting the last row shows the empty state and focuses the H1', async () => {
    const user = userEvent.setup()
    db.add({ intent: 'Only one' })
    renderApp('/generator/history')
    await openDelete(user, 'Only one')
    await user.click(await confirmButton())
    expect(await screen.findByText('No sessions yet')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus())
  })

  it('Confirm and Cancel are disabled while deleting', async () => {
    const user = userEvent.setup()
    db.add({ intent: 'Slow one' })
    const release = db.holdDeletes()
    renderApp('/generator/history')
    await openDelete(user, 'Slow one')
    await user.click(await confirmButton())
    expect(await confirmButton()).toBeDisabled()
    expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    release()
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Session deleted'))
  })

  it('a failed delete shows an error toast and the row stays', async () => {
    const user = userEvent.setup()
    db.add({ intent: 'Stays' })
    db.fail('delete')
    renderApp('/generator/history')
    await openDelete(user, 'Stays')
    await user.click(await confirmButton())
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete session. Try again."))
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(await linkTexts()).toEqual(['Stays'])
    expect(db.rows).toHaveLength(1)
  })

  it('a session already deleted elsewhere (zero rows) is the same success (E22)', async () => {
    const user = userEvent.setup()
    const row = db.add({ intent: 'Gone elsewhere' })
    renderApp('/generator/history')
    await openDelete(user, 'Gone elsewhere')
    db.rows = db.rows.filter((r) => r.id !== row.id) // another tab removed it
    await user.click(await confirmButton())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Session deleted'))
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(await screen.findByText('No sessions yet')).toBeInTheDocument()
  })
})

describe('entry link (PROM-AC60)', () => {
  it('"History" on /generator is a keyboard-reachable link to the history page', async () => {
    const user = userEvent.setup()
    const { where } = renderApp('/generator')
    const link = await screen.findByRole('link', { name: 'History' }, SLOW)
    expect(link).toHaveAttribute('href', '/generator/history')
    expect(link).not.toHaveAttribute('tabindex', '-1')
    link.focus()
    expect(link).toHaveFocus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(where()).toBe('/generator/history'))
  })
})

describe('row icons play on hover (VIVID-T2)', () => {
  it('the ellipsis and the Open and Delete menu icons carry icon-play-hover', async () => {
    const user = userEvent.setup()
    db.add({ intent: 'Hover idea' })
    renderApp('/generator/history')
    const trigger = await screen.findByRole('button', { name: 'More actions for session "Hover idea"' }, SLOW)
    expect(trigger.querySelector('svg')).toHaveClass('icon-play-hover')
    await user.click(trigger)
    for (const name of ['Open', 'Delete']) {
      expect((await screen.findByRole('menuitem', { name })).querySelector('svg'), name).toHaveClass('icon-play-hover')
    }
  })
})

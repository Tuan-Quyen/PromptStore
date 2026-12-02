import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { list } from '@/features/library/api'
import type { LibraryRow } from '@/features/library'
import { createSession } from '../../api'
import { IdeaPage } from '../../IdeaPage'

vi.mock('../../api', () => ({ createSession: vi.fn() }))
const createMock = vi.mocked(createSession)
// Patched at the Supabase boundary of the Library feature; the real hook, picker and cmdk run.
vi.mock('@/features/library/api', () => ({ list: vi.fn(), removeItem: vi.fn(), syncLibrary: vi.fn() }))
const listMock = vi.mocked(list)

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const healthy = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
const missing = { bridge: 'ok', claude: { available: false, version: null } }

const SESSION_ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

let n = 0
const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow => ({
  id: `id-${n++}`,
  plugin: '',
  marketplace: '',
  description: null,
  transport: null,
  details: {},
  missing: false,
  last_seen_at: '2026-12-02T10:00:00Z',
  ...over,
})
const tt = { plugin: 'technical-team', marketplace: 'mk' }
const library = (): LibraryRow[] => [
  row({ type: 'plugin', name: 'technical-team', ...tt }),
  row({ type: 'command', name: 'feature', ...tt, description: 'Run the feature pipeline' }),
  row({ type: 'mcp', name: 'github', description: 'GitHub server' }),
  row({ type: 'skill', name: 'old-skill', description: 'Gone', missing: true }),
]
const FEATURE = { type: 'command', plugin: 'technical-team', name: 'feature', description: 'Run the feature pipeline' }
const GITHUB = { type: 'mcp', plugin: '', name: 'github', description: 'GitHub server' }

function renderIdea() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/generator', element: <IdeaPage /> },
      { path: '/generator/:id', element: <h1>Session</h1> },
    ],
    { initialEntries: ['/generator'] },
  )
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const analyze = () => screen.getByRole('button', { name: /^Analyze idea$|^Analyzing…$/ })
const idea = () => screen.getByLabelText('Your idea') as HTMLTextAreaElement
const addButton = () => screen.getByRole('button', { name: 'Add Library items' })
/** Health arrives asynchronously; wait until the gate opens. */
const ready = () => waitFor(() => expect(analyze()).toBeEnabled())

/** Opens the multi picker, toggles the given rows, and presses Done. */
async function pick(user: ReturnType<typeof userEvent.setup>, ...names: RegExp[]) {
  await waitFor(() => expect(addButton()).toBeEnabled())
  await user.click(addButton())
  const dialog = await screen.findByRole('dialog', { name: 'Choose Library items' })
  for (const name of names) await user.click(await within(dialog).findByRole('option', { name }))
  await user.click(within(dialog).getByRole('button', { name: 'Done' }))
}

beforeEach(() => {
  createMock.mockReset()
  listMock.mockReset()
  listMock.mockResolvedValue(library())
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json(healthy))))
})
afterEach(() => vi.unstubAllGlobals())

describe('IdeaPage validation (PROM-AC30, LIB-AC21)', () => {
  it('has no output type choice and no item selected', async () => {
    renderIdea()
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(screen.queryByText('Output type')).not.toBeInTheDocument()
    expect(screen.getByText('No items selected.')).toBeInTheDocument()
    expect(screen.getByText('0 / 4,000')).toBeInTheDocument()
    await ready()
  })

  it('empty idea: field error, no create call', async () => {
    const user = userEvent.setup()
    renderIdea()
    await ready()
    await user.click(analyze())
    expect(await screen.findByText('Describe your idea')).toBeInTheDocument()
    expect(createMock).not.toHaveBeenCalled()
  })

  it('whitespace-only idea counts as empty', async () => {
    const user = userEvent.setup()
    renderIdea()
    await ready()
    await user.type(idea(), '   ')
    await user.click(analyze())
    expect(await screen.findByText('Describe your idea')).toBeInTheDocument()
    expect(createMock).not.toHaveBeenCalled()
  })

  it('4001 characters: field error, no create call; 4000 is accepted', async () => {
    const user = userEvent.setup()
    createMock.mockResolvedValue({ id: SESSION_ID } as Awaited<ReturnType<typeof createSession>>)
    renderIdea()
    await ready()
    fireEvent.change(idea(), { target: { value: 'a'.repeat(4001) } })
    expect(screen.getByText('4,001 / 4,000')).toBeInTheDocument()
    await user.click(analyze())
    expect(await screen.findByText('Use 4,000 characters or fewer')).toBeInTheDocument()
    expect(createMock).not.toHaveBeenCalled()

    fireEvent.change(idea(), { target: { value: 'a'.repeat(4000) } })
    await user.click(analyze())
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1))
  })
})

describe('IdeaPage Library items (LIB-AC21)', () => {
  it('chooses items in the picker, shows them as removable chips, and removes them', async () => {
    const user = userEvent.setup()
    renderIdea()
    await pick(user, /feature/, /github/)
    const chips = await screen.findByRole('list', { name: 'Selected Library items' })
    expect(within(chips).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByText('No items selected.')).not.toBeInTheDocument()

    await user.click(within(chips).getByRole('button', { name: /Remove reference "github"/ }))
    expect(within(chips).getAllByRole('listitem')).toHaveLength(1)
    await user.click(within(chips).getByRole('button', { name: /Remove reference "feature"/ }))
    expect(screen.getByText('No items selected.')).toBeInTheDocument()
  })

  it('a missing item is listed but cannot be chosen (E10)', async () => {
    const user = userEvent.setup()
    renderIdea()
    await waitFor(() => expect(addButton()).toBeEnabled())
    await user.click(addButton())
    const dialog = await screen.findByRole('dialog', { name: 'Choose Library items' })
    const gone = await within(dialog).findByRole('option', { name: /old-skill/ })
    expect(gone).toHaveAttribute('aria-disabled', 'true')
    expect(within(dialog).getByText('Not found on last sync')).toBeInTheDocument()
  })

  it('Cancel in the picker keeps the earlier selection', async () => {
    const user = userEvent.setup()
    renderIdea()
    await pick(user, /github/)
    await user.click(addButton())
    const dialog = await screen.findByRole('dialog', { name: 'Choose Library items' })
    await user.click(await within(dialog).findByRole('option', { name: /feature/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    const chips = await screen.findByRole('list', { name: 'Selected Library items' })
    expect(within(chips).getAllByRole('listitem')).toHaveLength(1)
  })

  it('while the Library loads: the button is disabled with "Loading Library…"', () => {
    listMock.mockReturnValue(new Promise(() => {}))
    renderIdea()
    expect(addButton()).toBeDisabled()
    expect(screen.getByText('Loading Library…')).toBeInTheDocument()
  })

  it('Library load error: alert, button disabled, generating without items still works (E13)', async () => {
    const user = userEvent.setup()
    listMock.mockRejectedValueOnce(new Error('network'))
    createMock.mockResolvedValue({ id: SESSION_ID } as Awaited<ReturnType<typeof createSession>>)
    renderIdea()
    expect(await screen.findByText("Couldn't load the Library. You can still generate without items.")).toBeInTheDocument()
    expect(addButton()).toBeDisabled()
    await ready()
    await user.type(idea(), 'No items today')
    await user.click(analyze())
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ intent: 'No items today', libraryItems: [] }))
  })

  it('Retry after a load error enables the picker', async () => {
    const user = userEvent.setup()
    listMock.mockRejectedValueOnce(new Error('network'))
    renderIdea()
    await user.click(await screen.findByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(addButton()).toBeEnabled())
    expect(screen.queryByText(/Couldn't load the Library/)).not.toBeInTheDocument()
  })

  it('empty Library: hint with a link to Library', async () => {
    listMock.mockResolvedValue([])
    renderIdea()
    expect(await screen.findByText(/Nothing synced yet\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Library' })).toHaveAttribute('href', '/library')
  })
})

describe('IdeaPage submit (PROM-AC29, LIB-AC21)', () => {
  it('creates the session with the trimmed idea and the chosen items, shows Analyzing…, then opens it with autostart', async () => {
    const user = userEvent.setup()
    let resolve!: (v: Awaited<ReturnType<typeof createSession>>) => void
    createMock.mockReturnValue(new Promise((r) => (resolve = r)))
    const router = renderIdea()
    await ready()
    await user.type(idea(), '  Review my pull requests  ')
    await pick(user, /feature/, /github/)
    await user.click(analyze())

    await waitFor(() => expect(analyze()).toBeDisabled())
    expect(analyze()).toHaveTextContent('Analyzing…')
    expect(createMock).toHaveBeenCalledWith({ intent: 'Review my pull requests', libraryItems: [FEATURE, GITHUB] })

    resolve({ id: SESSION_ID } as Awaited<ReturnType<typeof createSession>>)
    expect(await screen.findByRole('heading', { name: 'Session' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/generator/${SESSION_ID}`)
    expect(router.state.location.state).toEqual({ autostart: true })
  })

  it('zero items is allowed: the session is created with an empty list', async () => {
    const user = userEvent.setup()
    createMock.mockResolvedValue({ id: SESSION_ID } as Awaited<ReturnType<typeof createSession>>)
    renderIdea()
    await ready()
    await user.type(idea(), 'Just an idea')
    await user.click(analyze())
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ intent: 'Just an idea', libraryItems: [] }))
  })

  it('create failure: alert, input and items kept, button enabled again', async () => {
    const user = userEvent.setup()
    createMock.mockRejectedValue(new Error('network'))
    const router = renderIdea()
    await ready()
    await user.type(idea(), 'Review my pull requests')
    await pick(user, /github/)
    await user.click(analyze())

    expect(await screen.findByText("Couldn't start the session. Try again.")).toBeInTheDocument()
    expect(idea()).toHaveValue('Review my pull requests')
    expect(within(screen.getByRole('list', { name: 'Selected Library items' })).getAllByRole('listitem')).toHaveLength(1)
    expect(analyze()).toBeEnabled()
    expect(analyze()).toHaveTextContent('Analyze idea')
    expect(router.state.location.pathname).toBe('/generator')
  })
})

describe('IdeaPage health gate (PROM-AC46, D7)', () => {
  it('Claude CLI missing: Analyze disabled with the visible reason', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json(missing))))
    renderIdea()
    expect(await screen.findByText('Claude CLI missing')).toBeInTheDocument()
    expect(screen.getByText('Install the Claude CLI (see README), then check again.')).toBeInTheDocument()
    expect(analyze()).toBeDisabled()
    expect(analyze()).toHaveAccessibleDescription('Install the Claude CLI (see README), then check again.')
  })

  it('unreachable bridge: Analyze disabled with the reason', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))))
    renderIdea()
    // The real health query retries an unreachable bridge once after 1 s.
    expect(await screen.findByText('Bridge unreachable', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(analyze()).toBeDisabled()
  })

  it('while checking: Analyze disabled with the hint', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    renderIdea()
    expect(screen.getByText('Checking the bridge…')).toBeInTheDocument()
    expect(analyze()).toBeDisabled()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyScan, scanOfRows } from '@/features/library/fakeScan'
import type { LibraryRow } from '@/features/library'
import type { Dictionary } from '@shared/dictionary'
import { loadDictionary } from '@/features/dictionary/api'
import { scanLibrary } from '@/lib/bridge'
import { createSession } from '../../api'
import { IdeaPage } from '../../IdeaPage'

vi.mock('../../api', () => ({ createSession: vi.fn() }))
const createMock = vi.mocked(createSession)
// Patched at the bridge boundary of the Library (the scan); the real hook, picker and cmdk run.
vi.mock('@/lib/bridge', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/bridge')>()), scanLibrary: vi.fn() }))
const listMock = vi.mocked(scanLibrary)
// Patched at the dictionary's read boundary; the real query, pickers and cmdk run.
vi.mock('@/features/dictionary/api', () => ({ loadDictionary: vi.fn() }))
const loadMock = vi.mocked(loadDictionary)

const kw = (keyword: string) => ({ keyword, meaning: `Nghĩa của ${keyword}`, note: 'Ghi chú' })
const domain = (slug: string, name: string, keywords: string[]) => ({ slug, name, group: 'Technical' as const, core: [], sections: [{ name: 'All', keywords: keywords.map(kw) }] })
const DICT: Dictionary = {
  domains: [
    domain('core-technical', 'Core technical', ['Cache', 'Index']),
    domain('databases', 'Databases', ['Redis', 'PostgreSQL', 'Cache']),
    domain('back-end', 'Back-end', ['REST']),
  ],
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const healthy = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
const missing = { bridge: 'ok', claude: { available: false, version: null } }

const SESSION_ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

let n = 0
const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow => ({
  id: `id-${n++}`,
  plugin: '',
  description: null,
  disabled: false,
  ...over,
})
const tt = { plugin: 'technical-team' }
const library = (): LibraryRow[] => [
  row({ type: 'skill', name: 'github', description: 'GitHub server' }),
  row({ type: 'command', name: 'feature', ...tt, description: 'Run the feature pipeline' }),
  row({ type: 'skill', name: 'feature-dev', ...tt, description: 'Build a feature' }),
  row({ type: 'mcp', name: 'postgres' }),
  row({ type: 'skill', name: 'cleanup', plugin: 'old-tools', disabled: true }),
]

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

const analyze = () => screen.getByRole('button', { name: /^Generate$|^Generating…$/ })
const idea = () => screen.getByLabelText('Your idea') as HTMLTextAreaElement
/** Health arrives asynchronously; wait until the gate opens. */
const ready = () => waitFor(() => expect(analyze()).toBeEnabled())

beforeEach(() => {
  createMock.mockReset()
  listMock.mockReset()
  listMock.mockResolvedValue(scanOfRows(library()))
  loadMock.mockReset()
  loadMock.mockResolvedValue(DICT)
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json(healthy))))
})
afterEach(() => vi.unstubAllGlobals())

describe('IdeaPage validation (PROM-AC30)', () => {
  it('has no output type choice', async () => {
    renderIdea()
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(screen.queryByText('Output type')).not.toBeInTheDocument()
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

describe('IdeaPage keeps no Library catalog (DICT)', () => {
  it('says nothing about Claude checking the whole Library and has no Library picker', async () => {
    renderIdea()
    expect(screen.getByText('Write one idea. Claude turns it into a professional prompt.')).toBeInTheDocument()
    expect(screen.queryByText(/Claude checks what is installed/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Your Library is empty/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add Library items' })).not.toBeInTheDocument()
    await ready()
  })
})

describe('IdeaPage is only the idea and Generate (DICT)', () => {
  it('an idea alone is enough: no keyword or link picker', async () => {
    const user = userEvent.setup()
    createMock.mockResolvedValue({ id: SESSION_ID } as Awaited<ReturnType<typeof createSession>>)
    const router = renderIdea()
    await ready()
    expect(screen.queryByRole('region', { name: /Keywords|From your Library|Sent with your idea/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add a keyword|Link an item|Check again|Retry|Clear keywords/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/dictionary|keyword|installed|Library|Sent with/i)).not.toBeInTheDocument()
    expect(screen.getByText('Use your own words, in any language. No technical terms needed.')).toBeInTheDocument()
    expect(idea()).toHaveAttribute('placeholder', 'e.g. an app to sell cakes online')

    await user.type(idea(), 'làm app bán bánh online')
    await user.click(analyze())
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ intent: 'làm app bán bánh online' }))
    await waitFor(() => expect(router.state.location.state).toEqual({ autostart: true }))
  })

  it('the dictionary or the scan failing is never shown and never blocks Generate', async () => {
    const user = userEvent.setup()
    loadMock.mockRejectedValue(new Error('network'))
    listMock.mockRejectedValue(new Error('network'))
    createMock.mockResolvedValue({ id: SESSION_ID } as Awaited<ReturnType<typeof createSession>>)
    const router = renderIdea()
    await ready()
    await user.type(idea(), 'Use PostgreSQL')
    await user.click(analyze())
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ intent: 'Use PostgreSQL' }))
    await waitFor(() => expect(router.state.location.state).toEqual({ autostart: true }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('an unseeded dictionary and an empty Library say nothing either', async () => {
    loadMock.mockResolvedValue({ domains: [] })
    listMock.mockResolvedValue(emptyScan())
    renderIdea()
    await ready()
    expect(screen.queryByText(/empty|Nothing installed|No keywords/i)).not.toBeInTheDocument()
  })
})

describe('IdeaPage submit (PROM-AC29)', () => {
  it('creates the session with the trimmed idea only, shows Generating…, then opens it with autostart', async () => {
    const user = userEvent.setup()
    let resolve!: (v: Awaited<ReturnType<typeof createSession>>) => void
    createMock.mockReturnValue(new Promise((r) => (resolve = r)))
    const router = renderIdea()
    await ready()
    await user.type(idea(), '  Review my pull requests  ')
    await user.click(analyze())

    await waitFor(() => expect(analyze()).toBeDisabled())
    expect(analyze()).toHaveTextContent('Generating…')
    expect(createMock).toHaveBeenCalledWith({ intent: 'Review my pull requests' })

    resolve({ id: SESSION_ID } as Awaited<ReturnType<typeof createSession>>)
    expect(await screen.findByRole('heading', { name: 'Session' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/generator/${SESSION_ID}`)
    expect(router.state.location.state).toEqual({ autostart: true })
  })

  it('an idea alone is enough: no items are sent with the session', async () => {
    const user = userEvent.setup()
    createMock.mockResolvedValue({ id: SESSION_ID } as Awaited<ReturnType<typeof createSession>>)
    renderIdea()
    await ready()
    await user.type(idea(), 'Just an idea')
    await user.click(analyze())
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ intent: 'Just an idea' }))
  })

  it('create failure: alert, input kept, button enabled again', async () => {
    const user = userEvent.setup()
    createMock.mockRejectedValue(new Error('network'))
    const router = renderIdea()
    await ready()
    await user.type(idea(), 'Review my pull requests')
    await user.click(analyze())

    expect(await screen.findByText("Couldn't start the session. Try again.")).toBeInTheDocument()
    expect(idea()).toHaveValue('Review my pull requests')
    expect(analyze()).toBeEnabled()
    expect(analyze()).toHaveTextContent('Generate')
    expect(router.state.location.pathname).toBe('/generator')
  })
})

describe('IdeaPage health gate (PROM-AC46, D7)', () => {
  it('Claude CLI missing: Generate disabled with the visible reason', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json(missing))))
    renderIdea()
    expect(await screen.findByText('Claude CLI missing')).toBeInTheDocument()
    expect(screen.getByText('Install the Claude CLI (see README), then check again.')).toBeInTheDocument()
    expect(analyze()).toBeDisabled()
    expect(analyze()).toHaveAccessibleDescription('Install the Claude CLI (see README), then check again.')
  })

  it('unreachable bridge: Generate disabled with the reason', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))))
    renderIdea()
    // The real health query retries an unreachable bridge once after 1 s.
    expect(await screen.findByText('Bridge unreachable', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(analyze()).toBeDisabled()
  })

  it('while checking: Generate disabled with the hint', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    renderIdea()
    expect(screen.getByText('Checking the bridge…')).toBeInTheDocument()
    expect(analyze()).toBeDisabled()
  })
})

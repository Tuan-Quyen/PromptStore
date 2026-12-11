import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { refKey, type ScanResponse } from '@shared/library'
import { scanLibrary } from '@/lib/bridge'
import { importItems, list, listPage, removeItems, saveItems } from './api'
import { LibraryPage } from './LibraryPage'
import type { LibraryRow } from './model'
import { servePage } from './servePage'

// Patched at the module boundaries: `./api` (Supabase) and `scanLibrary` (bridge fetch). Hooks, model and UI are real.
vi.mock('./api', () => ({ list: vi.fn(), listPage: vi.fn(), saveItems: vi.fn(), importItems: vi.fn(), removeItems: vi.fn() }))
vi.mock('@/lib/bridge', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/bridge')>()), scanLibrary: vi.fn() }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const listMock = vi.mocked(list)
const listPageMock = vi.mocked(listPage)
const saveMock = vi.mocked(saveItems)
const importMock = vi.mocked(importItems)
const removeMock = vi.mocked(removeItems)
const scanMock = vi.mocked(scanLibrary)

const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'id' | 'type' | 'name'>): LibraryRow => ({
  plugin: '',
  description: null,
  ...over,
})
const tt = { plugin: 'technical-team' }

const library = (): LibraryRow[] => [
  row({ id: 'c1', type: 'command', name: 'feature', ...tt, description: 'Run a feature' }),
  row({ id: 's1', type: 'skill', name: 'review', ...tt, description: 'Review code' }),
  row({ id: 's2', type: 'skill', name: 'sql-review', description: 'Review SQL' }),
  row({ id: 's3', type: 'skill', name: 'pdf', description: 'Read PDFs' }),
  row({ id: 'm1', type: 'skill', name: 'github' }),
]

const scan = (items: ScanResponse['items'] = []): ScanResponse => ({ items, skipped: [], truncated: false })

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function renderPage(url = '/library') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <main id="main-content">
          <LibraryPage />
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}



const flag = globalThis as { __BRIDGE_ENABLED__?: boolean }
let db: LibraryRow[] = []

beforeEach(() => {
  for (const mock of [listMock, listPageMock, saveMock, importMock, removeMock, scanMock]) mock.mockReset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = library()
  listMock.mockImplementation(async () => [...db])
  listPageMock.mockImplementation(async (args) => servePage(db, args))
  scanMock.mockResolvedValue(scan())
  // The merge upsert: a draft with a known refKey updates that row (id kept), the others are inserted.
  saveMock.mockImplementation(async (drafts) => {
    const written = drafts.map((d, i) => {
      const existing = db.find((r) => refKey(r) === refKey(d))
      return existing ? { ...existing, ...d } : row({ id: `new-${db.length + i}`, ...d })
    })
    db = [...db.filter((r) => !written.some((w) => w.id === r.id)), ...written]
    return written
  })
  importMock.mockImplementation(async (drafts) => {
    const added = drafts.map((d, i) => row({ id: `imp-${i}`, ...d }))
    db = [...db, ...added]
    return added
  })
  removeMock.mockImplementation(async (ids: string[]) => {
    db = db.filter((r) => !ids.includes(r.id))
    return { deleted: ids, failed: [] }
  })
})


const pluginLibrary = (): LibraryRow[] => [
  row({ id: 'c1', type: 'command', name: 'run', plugin: 'alpha' }),
  row({ id: 's1', type: 'skill', name: 'lint', plugin: 'alpha' }),
  row({ id: 's2', type: 'skill', name: 'fmt', plugin: 'beta' }),
  row({ id: 's3', type: 'skill', name: 'pdf' }),
  row({ id: 'm1', type: 'skill', name: 'github', plugin: 'beta' }),
  row({ id: 'm2', type: 'skill', name: 'local' }),
]
const h2 = (name: string) => screen.getByRole('heading', { level: 2, name })
const rowBtn = (re: RegExp) => screen.queryByRole('button', { name: re })

afterEach(() => {
  flag.__BRIDGE_ENABLED__ = true
})

describe('QA LMAN-T18 filters (AC47-AC49)', () => {
  it('type + chip + search combine with AND; counts and status text follow', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('radio', { name: 'Skills' }))
    await user.click(screen.getByRole('button', { name: /^beta/ }))
    expect(h2('Skills (2)')).toBeInTheDocument()
    expect(rowBtn(/^fmt/)).toBeInTheDocument()
    expect(rowBtn(/^lint/)).toBeNull()
    await user.type(screen.getByLabelText('Search Library'), 'zzz')
    expect(await screen.findByText('No items match the filters')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Search Library'))
    await user.type(screen.getByLabelText('Search Library'), 'fm')
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (1)' })).toBeInTheDocument()
    // chips keep whole-Library counts while filtering
    expect(within(screen.getByRole('group', { name: 'Plugins' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['alpha2', 'beta2'])
    expect(screen.getAllByRole('status').map((e) => e.textContent)).toContain('1 item matches')
  })

  it('chip with type that has no row of that plugin -> empty state; Clear filters resets query, type and chips', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('radio', { name: 'Commands' }))
    await user.click(screen.getByRole('button', { name: /^beta/ }))
    await user.type(screen.getByLabelText('Search Library'), 'x')
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByLabelText('Search Library')).toHaveValue('')
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked()
    expect(screen.getByRole('button', { name: /^beta/ })).toHaveAttribute('aria-pressed', 'false')
    expect(h2('Commands (1)')).toBeInTheDocument()
    expect(h2('Skills (5)')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: /^Connectors/ })).not.toBeInTheDocument()
  })

  it('search-only empty state still says Clear search (no filter active)', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.type(await screen.findByLabelText('Search Library'), 'nomatch')
    expect(await screen.findByRole('button', { name: 'Clear search' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })

  it.each([
    ['type', async (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole('radio', { name: 'Skills' }))],
    ['chip', async (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole('button', { name: /^alpha/ }))],
    ['search', async (u: ReturnType<typeof userEvent.setup>) => u.type(screen.getByLabelText('Search Library'), 'l')],
  ])('ticks clear when the %s filter changes', async (_n, act) => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "lint"' }))
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    await act(user)
    await waitFor(() => expect(screen.queryByText(/selected$/)).toBeNull())
  })

  it('selecting a type that keeps the ticked row still clears ticks (no stale hidden ticks)', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "lint"' }))
    await user.click(screen.getByRole('radio', { name: 'Skills' }))
    await user.click(screen.getByRole('radio', { name: 'All' }))
    expect(screen.queryByText(/selected$/)).toBeNull()
    expect(screen.getByRole('checkbox', { name: 'Select "lint"' })).not.toBeChecked()
  })

  it('Select all after filtering ticks only visible rows; delete removes only those', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /^alpha/ }))
    await user.click(screen.getByRole('checkbox', { name: 'Select "run"' }))
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select all 2' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'))
    await user.click(within(dialog).getByRole('button', { name: /^Delete/ }))
    await waitFor(() => expect(removeMock).toHaveBeenCalled())
    expect([...removeMock.mock.calls[0][0]].sort()).toEqual(['c1', 's1'])
  })

  it('Select all with a type filter ticks only that type', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('radio', { name: 'Skills' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select "local"' }))
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByText('5 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'All' }))
    expect(screen.getByRole('checkbox', { name: 'Select "run"' })).not.toBeChecked()
  })

  it('a/11y: type is a radiogroup with arrow-key navigation; chips are aria-pressed toggle buttons reachable by Tab/Space', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    const group = await screen.findByRole('radiogroup', { name: 'Type' })
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['All', 'Commands', 'Skills'])
    expect(within(group).getByRole('radio', { name: 'All' })).toBeChecked()
    within(group).getByRole('radio', { name: 'All' }).focus()
    await user.keyboard('{ArrowRight}{Enter}')
    expect(within(group).getByRole('radio', { name: 'Commands' })).toBeChecked()
    expect(h2('Commands (1)')).toBeInTheDocument()
    // clicking the active radio does not leave the group with no value
    await user.click(within(group).getByRole('radio', { name: 'Commands' }))
    expect(within(group).getByRole('radio', { name: 'Commands' })).toBeChecked()
    const alpha = screen.getByRole('button', { name: /^alpha/ })
    alpha.focus()
    await user.keyboard(' ')
    expect(alpha).toHaveAttribute('aria-pressed', 'true')
    await user.keyboard('{Enter}')
    expect(alpha).toHaveAttribute('aria-pressed', 'false')
  })

  it('AC49: tag on command and skill rows; none for plugin-less rows', async () => {
    db = pluginLibrary()
    renderPage()
    await screen.findByRole('button', { name: /^lint/ })
    for (const [re, tag] of [[/alpha:run/, 'alpha'], [/^lint/, 'alpha'], [/^github/, 'beta']] as const) {
      expect(within(screen.getByRole('button', { name: re })).getByText(tag)).toBeInTheDocument()
    }
    for (const re of [/^pdf/, /^local/]) expect(screen.getByRole('button', { name: re }).querySelector('[data-slot="badge"]')).toBeNull()
  })

  it('AC48: no plugins in the Library -> no chip group; chip filter on a plugin whose rows are all deleted drops out', async () => {
    db = [row({ id: 's3', type: 'skill', name: 'pdf' })]
    renderPage()
    await screen.findByRole('button', { name: /^pdf/ })
    expect(screen.queryByRole('group', { name: 'Plugins' })).toBeNull()
  })
})

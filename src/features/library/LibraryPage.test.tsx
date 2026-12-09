import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScanResponse } from '@shared/library'
import { BridgeError, scanLibrary } from '@/lib/bridge'
import { list, removeItems, syncLibrary } from './api'
import { LibraryPage } from './LibraryPage'
import type { LibraryRow } from './model'

// Patched at the module boundaries: `./api` (Supabase) and `scanLibrary` (bridge fetch). Hooks, model and UI are real.
vi.mock('./api', () => ({ list: vi.fn(), removeItems: vi.fn(), syncLibrary: vi.fn() }))
vi.mock('@/lib/bridge', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/bridge')>()), scanLibrary: vi.fn() }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const listMock = vi.mocked(list)
const removeMock = vi.mocked(removeItems)
const syncMock = vi.mocked(syncLibrary)
const scanMock = vi.mocked(scanLibrary)

let n = 0
const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow => ({
  id: `id-${n++}`,
  plugin: '',
  marketplace: '',
  description: null,
  transport: null,
  details: {},
  missing: false,
  last_seen_at: new Date().toISOString(),
  ...over,
})
const tt = { plugin: 'technical-team', marketplace: 'mk' }

const library = (): LibraryRow[] => [
  row({
    id: 'p1',
    type: 'plugin',
    name: 'technical-team',
    ...tt,
    description: 'Team plugin',
    details: {
      origin: 'C:\\Users\\a\\.claude\\plugins\\cache\\technical-team',
      source: 'installed',
      version: '1.3.0',
      lastUpdated: '2026-12-01T08:00:00Z',
      scopes: [
        { scope: 'user', projectPath: null },
        { scope: 'project', projectPath: 'D:\\code\\AI\\VideoAIMaker' },
      ],
    },
  }),
  row({ id: 'c1', type: 'command', name: 'feature', ...tt, description: 'Run a feature', details: { origin: 'C:\\origin' } }),
  row({ id: 's1', type: 'skill', name: 'review', ...tt, description: 'Review code', details: { origin: 'C:\\origin' } }),
  row({ id: 's2', type: 'skill', name: 'sql-review', description: 'Review SQL', details: { origin: 'C:\\skills\\sql-review', source: 'user' } }),
  row({ id: 's3', type: 'skill', name: 'pdf', description: 'Read PDFs', details: { origin: 'C:\\skills\\synced\\pdf', source: 'synced' } }),
  row({ id: 'm1', type: 'mcp', name: 'github', transport: 'http', description: null, details: { origin: 'C:\\.claude.json', source: 'user', projects: [] } }),
  row({ id: 'm2', type: 'mcp', name: 'db', transport: 'stdio', ...tt, description: 'Database', details: { origin: 'C:\\origin', source: 'plugin', projects: [] } }),
  row({ id: 'old', type: 'skill', name: 'old-skill', description: 'Gone', missing: true, details: { origin: 'C:\\skills\\old-skill' } }),
]

const scan = (over: Partial<ScanResponse> = {}): ScanResponse => ({ items: [], skipped: [], truncated: false, ...over })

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

const where = () => screen.getByTestId('where').textContent

beforeEach(() => {
  for (const mock of [listMock, removeMock, syncMock, scanMock]) mock.mockReset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  listMock.mockResolvedValue(library())
  scanMock.mockResolvedValue(scan())
  syncMock.mockResolvedValue({ upserted: 8, markedMissing: 0 })
})

describe('list and search (LIB-AC10)', () => {
  it('shows Skills, Plugins and Connectors with counts and the last sync time', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (3)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Plugins (1)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Connectors (1)' })).toBeInTheDocument()
    expect(screen.getByText('just now').tagName).toBe('TIME')
    // The plugin's own connector `db` lives under the plugin, not in Connectors.
    expect(screen.queryByRole('button', { name: /^db/ })).not.toBeInTheDocument()
  })

  it('search "REV" is case-insensitive, keeps the plugin with matching children expanded, hides the rest', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.type(await screen.findByLabelText('Search Library'), 'REV')
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (1)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Plugins (1)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Connectors (0)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^sql-review/ })).toBeInTheDocument()
    const nested = screen.getByRole('list', { name: 'Items of technical-team' })
    expect(within(nested).getAllByRole('button', { name: /^(command|skill|MCP)/ })).toHaveLength(1)
    expect(within(nested).getByRole('button', { name: /^skill.*review/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^pdf/ })).not.toBeInTheDocument()
    expect(screen.getByText('2 items match')).toHaveAttribute('aria-live', 'polite')
  })

  it('a search with no match says so and Clear search restores the list', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.type(await screen.findByLabelText('Search Library'), 'zzz')
    expect(screen.getByText('No items match "zzz"')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (3)' })).toBeInTheDocument()
  })

  it('"/" focuses the search field, but not while typing in it', async () => {
    const user = userEvent.setup()
    renderPage()
    const input = await screen.findByLabelText('Search Library')
    await user.keyboard('/')
    expect(input).toHaveFocus()
    expect(input).toHaveValue('')
    await user.keyboard('a/b')
    expect(input).toHaveValue('a/b')
  })

  it('the chevron expands a plugin to its commands, skills and connectors', async () => {
    const user = userEvent.setup()
    renderPage()
    const toggle = await screen.findByRole('button', { name: 'Show commands and skills of technical-team' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const nested = screen.getByRole('list', { name: 'Items of technical-team' })
    expect(within(nested).getAllByRole('button', { name: /^(command|skill|MCP)/ }).map((b) => b.textContent)).toEqual([
      expect.stringContaining('/technical-team:feature'),
      expect.stringContaining('review'),
      expect.stringContaining('db'),
    ])
  })

  it('rows show the transport, "from plugin", the missing badge and "No description"', async () => {
    const user = userEvent.setup()
    renderPage()
    const github = await screen.findByRole('button', { name: /^github/ })
    expect(within(github).getByText('http')).toBeInTheDocument()
    expect(within(github).getByText('No description')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /^old-skill/ })).getByText('Not found on last sync')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show commands and skills of technical-team' }))
    expect(within(screen.getByRole('button', { name: /^MCP server.*db/ })).getByText('from plugin technical-team')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /^technical-team/ })).getByText('Project')).toBeInTheDocument()
  })
})

describe('states', () => {
  it('empty: "Nothing synced yet" with one Sync button, the header one hidden (LIB-AC11)', async () => {
    listMock.mockResolvedValue([])
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Nothing synced yet' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Sync' })).toHaveLength(1)
    expect(screen.getByText('Never synced')).toBeInTheDocument()
    expect(screen.queryByLabelText('Search Library')).not.toBeInTheDocument()
  })

  it('loading shows 3 sections of skeleton rows', async () => {
    listMock.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(await screen.findByLabelText('Loading the Library')).toHaveAttribute('aria-busy', 'true')
    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBe(3 + 3 * 3)
  })

  it('a failed load is an error with Retry, then the list (LIB-E13)', async () => {
    const user = userEvent.setup()
    listMock.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    expect(await screen.findByText("Couldn't load the Library")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (3)' })).toBeInTheDocument()
  })
})

describe('Sync (LIB-AC1, AC7, AC8, AC31, E11)', () => {
  it('runs the scan, saves it, toasts the count and refreshes the list', async () => {
    const user = userEvent.setup()
    listMock.mockResolvedValueOnce([]).mockResolvedValue(library())
    renderPage()
    await screen.findByRole('heading', { name: 'Nothing synced yet' })
    await user.click(screen.getByRole('button', { name: 'Sync' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (3)' })).toBeInTheDocument()
    expect(scanMock).toHaveBeenCalledTimes(1)
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(toastMock.success).toHaveBeenCalledWith('Library synced: 8 items')
    expect(screen.getByText(/Last synced/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows "Syncing…" disabled while it runs and starts one run only (LIB-E11)', async () => {
    const user = userEvent.setup()
    let finish: (value: ScanResponse) => void = () => {}
    scanMock.mockReturnValue(new Promise<ScanResponse>((resolve) => (finish = resolve)))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Sync' }))
    const busy = await screen.findByRole('button', { name: 'Syncing…' })
    expect(busy).toBeDisabled()
    expect(busy).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText(/Reading ~\/\.claude…/)).toBeInTheDocument()
    await user.click(busy)
    expect(scanMock).toHaveBeenCalledTimes(1)
    // The list stays usable while syncing.
    expect(screen.getByRole('button', { name: /^sql-review/ })).toBeEnabled()
    finish(scan())
    expect(await screen.findByRole('button', { name: 'Sync' })).toBeEnabled()
  })

  it('names skipped sources in a warning that stays (LIB-AC7)', async () => {
    const user = userEvent.setup()
    scanMock.mockResolvedValue(
      scan({ skipped: [{ name: 'broken', reason: 'unreadable', scope: { kind: 'plugin', marketplace: 'mk', plugin: 'broken' } }] }),
    )
    syncMock.mockResolvedValue({ upserted: 12, markedMissing: 0 })
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Sync' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Synced 12, skipped 1: broken (unreadable)')
    expect(toastMock.success).toHaveBeenCalledWith('Library synced: 12 items')
  })

  it('names a missing extra folder (LIB-AC31) and the item cap (LIB-E7)', async () => {
    const user = userEvent.setup()
    scanMock.mockResolvedValue(
      scan({ truncated: true, skipped: [{ name: 'D:\\nope', reason: 'not_found', scope: { kind: 'extra_dirs' } }] }),
    )
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Sync' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Skipped 1 extra folder: D:\\nope (not found)')
    expect(alert).toHaveTextContent('Stopped at 500 items. Too many items.')
    expect(alert).not.toHaveTextContent(/Synced \d+, skipped/)
  })

  it('a bridge failure is an error Alert with "Sync again", the list unchanged (LIB-AC8)', async () => {
    const user = userEvent.setup()
    scanMock.mockRejectedValueOnce(new BridgeError('unreachable', 502, 'Bridge unreachable'))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Sync' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Bridge unreachable')
    expect(alert).toHaveTextContent('Start it with npm run dev, then sync again.')
    expect(syncMock).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (3)' })).toBeInTheDocument()
    await user.click(within(alert).getByRole('button', { name: 'Sync again' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledTimes(1)
  })

  it('a failed save is an error toast, not an Alert (LIB-E14)', async () => {
    const user = userEvent.setup()
    syncMock.mockRejectedValueOnce(new Error('rpc failed'))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Sync' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't save the sync. Sync again to finish."))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('detail pane and URL (LIB-AC12, AC30)', () => {
  it('selecting a row puts ?item= in the URL and shows its detail', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /^sql-review/ }))
    expect(where()).toBe('/library?item=s2')
    const detail = screen.getByRole('article')
    expect(within(detail).getByRole('heading', { level: 2, name: 'sql-review' })).toBeInTheDocument()
    expect(within(detail).getByText('Use the "sql-review" skill.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^sql-review/ })).toHaveAttribute('aria-current', 'true')
  })

  it('opens a linked item and expands its plugin; a plugin shows version, scopes and origin', async () => {
    renderPage('/library?item=p1')
    const detail = await screen.findByRole('article')
    expect(within(detail).getByText('1.3.0')).toBeInTheDocument()
    expect(within(detail).getByText('User')).toBeInTheDocument()
    expect(within(detail).getByText('Project: D:\\code\\AI\\VideoAIMaker')).toBeInTheDocument()
    expect(within(detail).getByText('C:\\Users\\a\\.claude\\plugins\\cache\\technical-team')).toBeInTheDocument()
    expect(within(detail).getByRole('button', { name: /\/technical-team:feature/ })).toBeInTheDocument()
  })

  it('a stale ?item shows "Item not found" and Clear selection removes it', async () => {
    const user = userEvent.setup()
    renderPage('/library?item=gone')
    expect(await screen.findByRole('heading', { name: 'Item not found' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(where()).toBe('/library')
    expect(screen.getByText('Select an item to see its details.')).toBeInTheDocument()
  })
})

const flag = globalThis as { __BRIDGE_ENABLED__?: boolean }
afterEach(() => {
  flag.__BRIDGE_ENABLED__ = true
})

describe('delete a missing item from the detail (UISET-AC2)', () => {
  it('confirm deletes it, toasts, refreshes the list and clears the selection', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['old'], failed: [] })
    renderPage('/library?item=old')
    await user.click(await screen.findByRole('button', { name: 'Delete from Library' }))
    listMock.mockResolvedValue(library().filter((r) => r.id !== 'old'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete "old-skill" from the Library?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['old'], {}))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^old-skill/ })).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledWith('Deleted from Library')
    expect(where()).toBe('/library')
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (2)' })).toBeInTheDocument()
  })
})

describe('row delete and multi-select (UISET-AC2)', () => {
  it('the trash on a row opens one confirm, deletes that row and refreshes the list', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s3'], failed: [] })
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Delete "pdf" from the Library' }))
    listMock.mockResolvedValue(library().filter((r) => r.id !== 's3'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete "pdf" from the Library?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['s3'], {}))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^pdf/ })).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledWith('Deleted from Library')
  })

  it('deleting the open row clears the open detail', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s3'], failed: [] })
    renderPage('/library?item=s3')
    await user.click(await screen.findByRole('button', { name: 'Delete "pdf" from the Library' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(where()).toBe('/library'))
  })

  it('ticking rows shows the bar; Delete selected opens ONE confirm for all and deletes them in one call', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s2', 'm1'], failed: [] })
    renderPage()
    expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "sql-review"' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select "github"' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete 2 items from the Library?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete 2 items' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledTimes(1))
    expect(removeMock).toHaveBeenCalledWith(['s2', 'm1'], {})
    expect(toastMock.success).toHaveBeenCalledWith('Deleted 2 items from the Library')
    await waitFor(() => expect(screen.queryByText('2 selected')).not.toBeInTheDocument())
  })

  it('a ticked plugin ticks and locks its children, and the delete gathers their ids', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['p1', 'c1', 's1', 'm2'], failed: [] })
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "technical-team"' }))
    const nested = screen.getByRole('list', { name: 'Items of technical-team' })
    for (const box of within(nested).getAllByRole('checkbox')) {
      expect(box).toBeChecked()
      expect(box).toBeDisabled()
    }
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('The plugin takes 3 commands, skills and connectors with it.')
    await user.click(within(dialog).getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['p1', 'c1', 's1', 'm2'], { p1: ['c1', 's1', 'm2'] }))
  })

  it('select-all in the bar ticks every top-level row; Clear selection empties it', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "pdf"' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select all 5' }))
    expect(screen.getByText('5 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByText('5 selected')).not.toBeInTheDocument()
  })

  it('select-all with some rows already ticked, a child among them, ticks every top-level row (F10)', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /Show commands and skills of technical-team/ }))
    await user.click(screen.getByRole('checkbox', { name: 'Select "feature"' }))
    for (const name of ['pdf', 'sql-review', 'old-skill', 'github']) await user.click(screen.getByRole('checkbox', { name: `Select "${name}"` }))
    expect(screen.getByText('5 selected')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select all 5' })).not.toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Select all 5' }))
    for (const name of ['pdf', 'sql-review', 'old-skill', 'github', 'technical-team']) {
      expect(screen.getByRole('checkbox', { name: `Select "${name}"` })).toBeChecked()
    }
    expect(screen.getByRole('checkbox', { name: 'Select all 5' })).toBeChecked()
  })

  it('select-all with every top-level row ticked clears the selection (F10)', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "pdf"' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select all 5' }))
    expect(screen.getByRole('checkbox', { name: 'Select all 5' })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Select all 5' }))
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument()
  })

  it('Shift+click ticks the range of rows between the last click and this one (F6)', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "old-skill"' }))
    await user.keyboard('{Shift>}')
    await user.click(screen.getByRole('checkbox', { name: 'Select "sql-review"' }))
    await user.keyboard('{/Shift}')
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select "pdf"' })).toBeChecked()
    // Shift+click on a ticked end unticks the range.
    await user.keyboard('{Shift>}')
    await user.click(screen.getByRole('checkbox', { name: 'Select "old-skill"' }))
    await user.keyboard('{/Shift}')
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument()
  })

  it('bridge build: while a Sync runs, the row trash and the boxes are locked (F6)', async () => {
    const user = userEvent.setup()
    scanMock.mockReturnValue(new Promise(() => {}))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Sync' }))
    expect(await screen.findByText(/Reading ~\/\.claude/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete "pdf" from the Library' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Select "pdf"' })).toBeDisabled()
  })

  it('after deleting a row, focus goes to the next row\'s trash, else its section heading (F6, FL5)', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['old'], failed: [] })
    renderPage()
    const skills = await screen.findByRole('region', { name: /^Skills/ })
    const trashes = within(skills).getAllByRole('button', { name: /^Delete ".*" from the Library$/ })
    expect(trashes).toHaveLength(3)
    // Row order in the section: old-skill, pdf, sql-review.
    await user.click(trashes[0]!)
    listMock.mockResolvedValue(library().filter((r) => r.id !== 'old'))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete "pdf" from the Library' })).toHaveFocus())
  })

  it('after deleting the last row of a section, focus goes to that section heading (F6, FL5)', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['m1'], failed: [] })
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Delete "github" from the Library' }))
    listMock.mockResolvedValue(library().filter((r) => r.id !== 'm1'))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: /^Connectors/ })).toHaveFocus())
  })

  it('cancelling the confirm returns focus to the trash; a bulk delete ends on the page heading (F6)', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s3'], failed: [] })
    renderPage()
    const trash = await screen.findByRole('button', { name: 'Delete "pdf" from the Library' })
    await user.click(trash)
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(trash).toHaveFocus())
    await user.click(screen.getByRole('checkbox', { name: 'Select "pdf"' }))
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    listMock.mockResolvedValue(library().filter((r) => r.id !== 's3'))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toHaveFocus())
  })

  it('a new search drops the selection', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "pdf"' }))
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search Library'), 'sql')
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument()
  })

  it('a partial failure removes the deleted rows from the selection; the failed one stays ticked', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s2'], failed: ['m1'] })
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "sql-review"' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select "github"' }))
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    listMock.mockResolvedValue(library().filter((r) => r.id !== 's2'))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete 2 items' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    // The dialog is modal: the page behind it is hidden from the role queries.
    const hidden = { hidden: true }
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Select "sql-review"', ...hidden })).not.toBeInTheDocument())
    expect(screen.getByRole('checkbox', { name: 'Select "github"', ...hidden })).toBeChecked()
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    expect(screen.getByRole('alertdialog', { name: 'Delete "github" from the Library?' })).toBeInTheDocument()
  })

  it('bridge build: Delete selected waits while a Sync runs', async () => {
    const user = userEvent.setup()
    scanMock.mockReturnValue(new Promise(() => {}))
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "pdf"' }))
    await user.click(screen.getByRole('button', { name: 'Sync' }))
    expect(await screen.findByText('Wait for Sync to finish.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete selected' })).toBeDisabled()
  })

  it('hosted build: no Sync, but rows still delete, with the hosted copy', async () => {
    flag.__BRIDGE_ENABLED__ = false
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByRole('checkbox', { name: 'Select "pdf"' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sync' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete "pdf" from the Library' }))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('it comes back only after a Sync from the local app')
  })
})

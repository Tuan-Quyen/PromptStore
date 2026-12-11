import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  argument_hint: null,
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


const USER = [{ scope: 'user' as const, path: null, missing: false }]

/** A dropped loose file, as the browser hands it to `webkitGetAsEntry`. */
const dropFile = (name: string, text: string) => ({
  dataTransfer: {
    types: ['Files'],
    files: [],
    items: [
      {
        kind: 'file',
        webkitGetAsEntry: () => ({ isFile: true, isDirectory: false, name, fullPath: `/${name}`, file: (ok: (f: File) => void) => ok(new File([text], name)) }),
      },
    ],
  },
})
const skillMd = (name: string, description: string, hint?: string) =>
  `---\nname: ${name}\ndescription: ${description}\n${hint ? `argument-hint: ${hint}\n` : ''}---\nBody`

const where = () => screen.getByTestId('where').textContent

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

afterEach(() => {
  flag.__BRIDGE_ENABLED__ = true
})

const confirmDelete = async (user: ReturnType<typeof userEvent.setup>, name = 'Delete from Library') =>
  user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name }))

describe('acceptance (LMAN-AC1, AC3, AC6, AC9, AC12, AC16, AC18)', () => {
  it('user adds a skill by dropping its file, re-drops it to update the description, and deletes it', async () => {
    const user = userEvent.setup()
    db = []
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Add your first item' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add item' }))
    let dialog = await screen.findByRole('dialog', { name: 'Add item' })
    await user.click(within(dialog).getByRole('radio', { name: 'Skill' }))
    fireEvent.drop(within(dialog).getByRole('group', { name: 'Drop zone' }), dropFile('sql-review.md', skillMd('sql-review', 'Review SQL', '<query>')))
    expect(await within(dialog).findByRole('checkbox', { name: 'Skill sql-review' })).toBeChecked()
    expect(within(dialog).getByText('New')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add 1 item' }))
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1))
    expect(saveMock).toHaveBeenLastCalledWith([{ type: 'skill', plugin: '', name: 'sql-review', description: 'Review SQL', argument_hint: '<query>' }])
    expect(toastMock.success).toHaveBeenLastCalledWith('Added 1, updated 0')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add item' })).not.toBeInTheDocument())
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (1)' })).toBeInTheDocument()

    // Re-drop the same skill with a new description: an Update that keeps the row (and its id).
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    dialog = await screen.findByRole('dialog', { name: 'Add item' })
    await user.click(within(dialog).getByRole('radio', { name: 'Skill' }))
    fireEvent.drop(within(dialog).getByRole('group', { name: 'Drop zone' }), dropFile('sql-review.md', skillMd('sql-review', 'Review SQL, v2', '<query> [--fix]')))
    await within(dialog).findByRole('checkbox', { name: 'Skill sql-review' })
    expect(within(dialog).getByText('Update')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add 1 item' }))
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(2))
    expect(saveMock).toHaveBeenLastCalledWith([
      { type: 'skill', plugin: '', name: 'sql-review', description: 'Review SQL, v2', argument_hint: '<query> [--fix]' },
    ])
    expect(db[0]?.argument_hint).toBe('<query> [--fix]')
    expect(toastMock.success).toHaveBeenLastCalledWith('Added 0, updated 1')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add item' })).not.toBeInTheDocument())
    expect(db).toHaveLength(1)
    await user.click(await screen.findByRole('button', { name: /^sql-review/ }))
    expect(await within(screen.getByTestId('library-detail-pane')).findByText('Review SQL, v2')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Delete "sql-review" from the Library' }))
    await confirmDelete(user)
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['new-0']))
    expect(toastMock.success).toHaveBeenCalledWith('Deleted from Library')
    expect(await screen.findByRole('heading', { name: 'Add your first item' })).toBeInTheDocument()
  })

  it('Import from Claude copies only the ticked items, once', async () => {
    const user = userEvent.setup()
    scanMock.mockResolvedValue(
      scan([
        { type: 'command', plugin: 'acme', name: 'ship', description: 'Ship it', origins: USER, disabled: false },
        { type: 'skill', plugin: '', name: 'fresh', description: 'A new skill', origins: USER, disabled: false },
        { type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs', origins: USER, disabled: false },
      ]),
    )
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Import from Claude' }))
    const dialog = await screen.findByRole('dialog', { name: 'Import from Claude' })
    await within(dialog).findByRole('checkbox', { name: 'Skill fresh' })
    // An item already in the Library is shown but cannot be ticked.
    expect(within(dialog).getByRole('checkbox', { name: 'Skill pdf' })).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Skill fresh' }))
    await user.click(within(dialog).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(importMock).toHaveBeenCalledTimes(1))
    expect(importMock).toHaveBeenCalledWith([{ type: 'skill', plugin: '', name: 'fresh', description: 'A new skill' }])
    expect(scanMock).toHaveBeenCalledTimes(1)
    expect(toastMock.success).toHaveBeenCalledWith('Imported 1 item')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Import from Claude' })).not.toBeInTheDocument())
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (5)' })).toBeInTheDocument()
    expect(importMock).toHaveBeenCalledTimes(1)
  })

  it('without a bridge the Library works and the import button is hidden', async () => {
    flag.__BRIDGE_ENABLED__ = false
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (4)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add item' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Import from Claude' })).not.toBeInTheDocument()
    expect(scanMock).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add item' })
    await user.click(within(dialog).getByRole('radio', { name: 'Skill' }))
    fireEvent.drop(within(dialog).getByRole('group', { name: 'Drop zone' }), dropFile('fresh.md', skillMd('fresh', 'A new skill')))
    await user.click(await within(dialog).findByRole('button', { name: 'Add 1 item' }))
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole('button', { name: /^fresh/ })).toBeInTheDocument()
    expect(scanMock).not.toHaveBeenCalled()
  })
})

describe('list and search (LMAN-AC19)', () => {
  it('shows Commands and Skills with counts, and no sync line or Sync button', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 2, name: 'Commands (1)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (4)' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: /^Connectors/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /sync/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/synced|Not found/i)).not.toBeInTheDocument()
  })

  it('search "REV" is case-insensitive and hides the rest', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.type(await screen.findByLabelText('Search Library'), 'REV')
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (2)' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: /^Commands/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^sql-review/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^pdf/ })).not.toBeInTheDocument()
    expect(screen.getByText('2 items match')).toHaveAttribute('aria-live', 'polite')
  })

  it('a search with no match says so and Clear search restores the list', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.type(await screen.findByLabelText('Search Library'), 'zzz')
    expect(await screen.findByText('No items match "zzz"')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (4)' })).toBeInTheDocument()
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
})

const pluginLibrary = (): LibraryRow[] => [
  row({ id: 'c1', type: 'command', name: 'run', plugin: 'alpha' }),
  row({ id: 's1', type: 'skill', name: 'lint', plugin: 'alpha' }),
  row({ id: 's2', type: 'skill', name: 'fmt', plugin: 'beta' }),
  row({ id: 's3', type: 'skill', name: 'pdf' }),
  row({ id: 'm1', type: 'skill', name: 'github', plugin: 'beta' }),
  row({ id: 'm2', type: 'skill', name: 'local' }),
]

describe('LNOMCP', () => {
  it('type filter has no MCP option and list has no MCP section', async () => {
    db = pluginLibrary()
    renderPage()
    const group = await screen.findByRole('radiogroup', { name: 'Type' })
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['All', 'Commands', 'Skills'])
    expect(screen.queryByRole('heading', { level: 2, name: /^Connectors/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/mcp|connector/i)).not.toBeInTheDocument()
  })
})

describe('type filter, plugin chips and plugin tag (LMAN-AC47, AC48, AC49)', () => {
  it('type filter shows only that type\'s section; All shows both; counts follow; search still applies (LMAN-AC47)', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    const group = await screen.findByRole('radiogroup', { name: 'Type' })
    await user.click(within(group).getByRole('radio', { name: 'Skills' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (5)' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: /^Commands/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: /^Connectors/ })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Search Library'), 'pdf')
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (1)' })).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Search Library'))
    await user.click(within(group).getByRole('radio', { name: 'All' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Commands (1)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (5)' })).toBeInTheDocument()
  })

  it('plugin chips list every plugin sorted with counts, filter as multi-select toggles, and clear the selection (LMAN-AC48)', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    const chips = await screen.findByRole('group', { name: 'Plugins' })
    expect(within(chips).getAllByRole('button').map((b) => b.textContent)).toEqual(['alpha2', 'beta2'])
    const alpha = within(chips).getByRole('button', { name: /^alpha/ })
    const beta = within(chips).getByRole('button', { name: /^beta/ })
    expect(alpha).toHaveAttribute('aria-pressed', 'false')
    await user.click(alpha)
    expect(alpha).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { level: 2, name: 'Commands (1)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (1)' })).toBeInTheDocument()
    await user.click(beta)
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (3)' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^pdf/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Select "lint"' }))
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    await user.click(alpha)
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument()
    await user.click(beta)
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (5)' })).toBeInTheDocument()
  })

  it('plugin chips use the shared chip pattern: selected classes, aria-pressed, count text not faded (UIMF-T12)', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    const chips = await screen.findByRole('group', { name: 'Plugins' })
    const alpha = within(chips).getByRole('button', { name: /^alpha/ })
    for (const cls of ['data-[state=on]:border-primary', 'data-[state=on]:bg-primary/10', 'data-[state=on]:font-semibold', 'bg-control']) {
      expect(alpha.className).toContain(cls)
    }
    expect(alpha).toHaveAttribute('aria-pressed', 'false')
    await user.click(alpha)
    expect(alpha).toHaveAttribute('aria-pressed', 'true')
    expect(alpha).toHaveAttribute('data-state', 'on')
    const count = within(alpha).getByText('2')
    expect(count).toBeVisible()
    expect(count.className).toContain('text-muted-foreground')
    expect(count.className).not.toContain('opacity')
    const skills = screen.getByRole('radio', { name: 'Skills' })
    expect(skills.className).toContain('data-[state=on]:border-primary')
    expect(skills.className).toContain('data-[state=on]:font-semibold')
  })

  it('a filter that matches nothing offers Clear filters (LMAN-AC48)', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('radio', { name: 'Commands' }))
    await user.click(screen.getByRole('button', { name: /^beta/ }))
    expect(screen.getByText('No items match the filters')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (5)' })).toBeInTheDocument()
  })

  it('deleting the last rows of a selected plugin drops that chip filter instead of leaving a stale one (LMAN-AC48)', async () => {
    db = pluginLibrary()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /^alpha/ }))
    await user.click(screen.getByRole('checkbox', { name: 'Select "run"' }))
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    await user.click(screen.getByRole('button', { name: /Delete selected/ }))
    await confirmDelete(user, 'Delete 2 items')
    await waitFor(() => expect(screen.queryByRole('button', { name: /^alpha/ })).not.toBeInTheDocument())
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (4)' })).toBeInTheDocument()
    expect(screen.queryByText('No items match the filters')).not.toBeInTheDocument()
  })

  it('a row with a plugin shows the plugin tag in the list, a row without shows none (LMAN-AC49)', async () => {
    db = pluginLibrary()
    renderPage()
    const lint = await screen.findByRole('button', { name: /^lint/ })
    expect(within(lint).getByText('alpha')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /^github/ })).getByText('beta')).toBeInTheDocument()
    const pdf = screen.getByRole('button', { name: /^pdf/ })
    expect(pdf.querySelector('[data-slot="badge"]')).toBeNull()
  })
})

describe('states', () => {
  it('empty (bridge build): "Add your first item" with Add item, Import from Claude and the import hint', async () => {
    db = []
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Add your first item' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Add item' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Import from Claude' })).toHaveLength(1)
    expect(screen.getByText(/import/i, { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Search Library')).not.toBeInTheDocument()
  })

  it('empty (hosted build): Add item only, no import button or hint', async () => {
    flag.__BRIDGE_ENABLED__ = false
    db = []
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Add your first item' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add item' })).toBeInTheDocument()
    expect(screen.queryByText(/import/i)).not.toBeInTheDocument()
  })

  it('loading shows 3 sections of skeleton rows', async () => {
    listMock.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(await screen.findByLabelText('Loading the Library')).toHaveAttribute('aria-busy', 'true')
    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBe(3 + 3 * 3)
  })

  it('a failed load is an error with Retry, then the list', async () => {
    const user = userEvent.setup()
    listMock.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    expect(await screen.findByText("Couldn't load the Library")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Skills (4)' })).toBeInTheDocument()
  })
})

describe('detail pane and URL', () => {
  it('selecting a row puts ?item= in the URL and shows its detail', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /^sql-review/ }))
    expect(where()).toBe('/library?item=s2')
    expect(within(screen.getByRole('article')).getByRole('heading', { level: 2, name: 'sql-review' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^sql-review/ })).toHaveAttribute('aria-current', 'true')
  })

  it('a stale ?item shows "Item not found" and Clear selection removes it', async () => {
    const user = userEvent.setup()
    renderPage('/library?item=gone')
    expect(await screen.findByRole('heading', { name: 'Item not found' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(where()).toBe('/library')
    expect(screen.getByText('Select an item to see its details.')).toBeInTheDocument()
  })

  it('the detail has no Edit button: items change by dropping them again', async () => {
    renderPage('/library?item=s3')
    expect(await screen.findByRole('heading', { level: 2, name: 'pdf' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })
})

describe('row delete and multi-select', () => {
  it('the trash on a row opens one confirm, deletes that row and refreshes the list', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Delete "pdf" from the Library' }))
    await confirmDelete(user)
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['s3']))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^pdf/ })).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledWith('Deleted from Library')
  })

  it('deleting the open row clears the open detail', async () => {
    const user = userEvent.setup()
    renderPage('/library?item=s3')
    await user.click(await screen.findByRole('button', { name: 'Delete "pdf" from the Library' }))
    await confirmDelete(user)
    await waitFor(() => expect(where()).toBe('/library'))
  })

  it('ticking rows shows the bar; Delete selected opens ONE confirm for all and deletes them in one call', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(screen.queryByRole('button', { name: 'Delete selected' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "sql-review"' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select "github"' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete 2 items from the Library?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete 2 items' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledTimes(1))
    expect(removeMock).toHaveBeenCalledWith(['s2', 'm1'])
    expect(toastMock.success).toHaveBeenCalledWith('Deleted 2 items from the Library')
    await waitFor(() => expect(screen.queryByText('2 selected')).not.toBeInTheDocument())
  })

  it('the "Select all" button ticks every row; Clear selection empties it', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "pdf"' }))
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByText('5 selected')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Select all' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByText('5 selected')).not.toBeInTheDocument()
  })

  it('the bar checkbox with every row ticked clears the selection', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "pdf"' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select all 5' }))
    expect(screen.getByRole('checkbox', { name: 'Select all 5' })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Select all 5' }))
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument()
  })

  it('Shift+click ticks the range of rows between the last click and this one', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "pdf"' }))
    await user.keyboard('{Shift>}')
    await user.click(screen.getByRole('checkbox', { name: 'Select "sql-review"' }))
    await user.keyboard('{/Shift}')
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Select "review"' })).toBeChecked()
    // Shift+click on a ticked end unticks the range.
    await user.keyboard('{Shift>}')
    await user.click(screen.getByRole('checkbox', { name: 'Select "pdf"' }))
    await user.keyboard('{/Shift}')
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument()
  })

  it("after deleting a row, focus goes to the next row's trash, else its section heading", async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Delete "pdf" from the Library' }))
    await confirmDelete(user)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete "review" from the Library' })).toHaveFocus())

    await user.click(screen.getByRole('button', { name: 'Delete "sql-review" from the Library' }))
    await confirmDelete(user)
    await waitFor(() => expect(screen.getByRole('heading', { name: /^Skills/ })).toHaveFocus())
  })

  it('cancelling the confirm returns focus to the trash; a bulk delete ends on the page heading', async () => {
    const user = userEvent.setup()
    renderPage()
    const trash = await screen.findByRole('button', { name: 'Delete "pdf" from the Library' })
    await user.click(trash)
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(trash).toHaveFocus())
    await user.click(screen.getByRole('checkbox', { name: 'Select "pdf"' }))
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    await confirmDelete(user)
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toHaveFocus())
  })

  it('a new search drops the selection', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "pdf"' }))
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search Library'), 'sql')
    await waitFor(() => expect(screen.queryByText('1 selected')).not.toBeInTheDocument())
  })

  it('a partial failure removes the deleted rows from the selection; the failed one stays ticked', async () => {
    const user = userEvent.setup()
    removeMock.mockImplementation(async () => {
      db = db.filter((r) => r.id !== 's2')
      return { deleted: ['s2'], failed: ['m1'] }
    })
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Select "sql-review"' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select "github"' }))
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete 2 items' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    // The dialog is modal: the page behind it is hidden from the role queries.
    const hidden = { hidden: true }
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Select "sql-review"', ...hidden })).not.toBeInTheDocument())
    expect(screen.getByRole('checkbox', { name: 'Select "github"', ...hidden })).toBeChecked()
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    expect(screen.getByRole('alertdialog', { name: 'Delete "github" from the Library?' })).toBeInTheDocument()
  })
})

/** 5 commands + 40 skills = 45 rows = 3 pages: page 1 holds the 5 commands and 15 skills, page 2 skills 16-35, page 3 skills 36-40. */
const bigLibrary = (): LibraryRow[] => [
  ...Array.from({ length: 5 }, (_, i) => row({ id: `c${i + 1}`, type: 'command', name: `cmd-${String(i + 1).padStart(2, '0')}`, ...tt })),
  ...Array.from({ length: 40 }, (_, i) => row({ id: `k${i + 1}`, type: 'skill', name: `skl-${String(i + 1).padStart(2, '0')}` })),
]
const pager = () => screen.getByRole('navigation', { name: 'Pagination' })
const skillRows = () => screen.queryAllByRole('checkbox', { name: /^Select "skl-/ })

describe('pagination (PAGE-8, PAGE-9)', () => {
  it('one pager below the merged Commands and Skills list moves between pages', async () => {
    const user = userEvent.setup()
    db = bigLibrary()
    renderPage()
    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument()
    expect(screen.getAllByRole('navigation', { name: 'Pagination' })).toHaveLength(1)
    // Below the merged list: after the Skills section, inside the list pane.
    const skills = screen.getByRole('heading', { level: 2, name: /^Skills/ }).closest('section')!
    expect(skills.compareDocumentPosition(pager()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('library-list-pane')).toContainElement(pager())
    expect(listPageMock).toHaveBeenLastCalledWith({ q: '', type: 'all', plugins: [], page: 1 })

    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument()
    expect(listPageMock).toHaveBeenLastCalledWith({ q: '', type: 'all', plugins: [], page: 2 })
    expect(await screen.findByRole('button', { name: /^skl-16/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByText('Page 3 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Previous page' }))
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument()

    // A changed filter goes back to page 1.
    await user.click(screen.getByRole('radio', { name: 'Skills' }))
    expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument()
    expect(listPageMock).toHaveBeenLastCalledWith({ q: '', type: 'skill', plugins: [], page: 1 })

    // So does a new search, once it has settled (300 ms).
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search Library'), 'skl-1')
    await waitFor(() => expect(listPageMock).toHaveBeenLastCalledWith({ q: 'skl-1', type: 'skill', plugins: [], page: 1 }))
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument()
  })

  it('sections show only the rows on the page with total counts in their headings', async () => {
    const user = userEvent.setup()
    db = bigLibrary()
    renderPage()
    expect(await screen.findByRole('heading', { level: 2, name: 'Commands (5)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (40)' })).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox', { name: /^Select "cmd-/ })).toHaveLength(5)
    expect(skillRows()).toHaveLength(15)

    // Select all ticks the rows of this page only, and a page change drops the ticks.
    await user.click(screen.getByRole('checkbox', { name: 'Select "cmd-01"' }))
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByText('20 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/selected$/)).not.toBeInTheDocument())

    // Page 2 has skills only: the Commands section is not shown, the Skills heading keeps the total.
    expect(screen.queryByRole('heading', { level: 2, name: /^Commands/ })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (40)' })).toBeInTheDocument()
    expect(skillRows()).toHaveLength(20)
    await user.click(screen.getByRole('checkbox', { name: 'Select "skl-16"' }))
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByText('20 selected')).toBeInTheDocument()
  })
})

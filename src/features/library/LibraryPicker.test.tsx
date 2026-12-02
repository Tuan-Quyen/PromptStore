import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryItemInput } from '@shared/library'
import { list } from './api'
import { LibraryPicker } from './LibraryPicker'
import type { LibraryRow } from './model'

// Patched at the Supabase boundary (`./api`); the real hook, model and cmdk run.
vi.mock('./api', () => ({ list: vi.fn(), removeItem: vi.fn(), syncLibrary: vi.fn() }))
const listMock = vi.mocked(list)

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
  row({ type: 'plugin', name: 'technical-team', ...tt, description: 'Team plugin' }),
  row({ type: 'command', name: 'feature', ...tt, description: 'Run the feature pipeline' }),
  row({ type: 'skill', name: 'review', ...tt, description: 'Review code' }),
  row({ type: 'skill', name: 'sql-review', description: 'Review SQL' }),
  row({ type: 'mcp', name: 'github', description: 'GitHub server' }),
  row({ type: 'skill', name: 'old-skill', description: 'Gone', missing: true }),
]

function wrap(children: React.ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  )
}

function renderSingle(extra: { canInsert?: (text: string) => boolean } = {}) {
  const onOpenChange = vi.fn()
  const onPick = vi.fn()
  render(wrap(<LibraryPicker mode="single" open onOpenChange={onOpenChange} onPick={onPick} {...extra} />))
  return { onOpenChange, onPick }
}

function renderMulti(selected?: LibraryItemInput[]) {
  const onOpenChange = vi.fn()
  const onDone = vi.fn()
  render(wrap(<LibraryPicker mode="multi" open onOpenChange={onOpenChange} onDone={onDone} selected={selected} />))
  return { onOpenChange, onDone }
}

beforeEach(() => {
  listMock.mockReset()
  listMock.mockResolvedValue(library())
})

describe('LibraryPicker single (LIB-AC13-AC15)', () => {
  it('titles the dialog, focuses search and groups items', async () => {
    renderSingle()
    expect(await screen.findByRole('dialog', { name: 'Insert from Library' })).toBeInTheDocument()
    expect(await screen.findByLabelText('Search Library items')).toHaveFocus()
    expect(screen.getByText('technical-team plugin')).toBeInTheDocument()
    expect(screen.getByText('Skills')).toBeInTheDocument()
    expect(screen.getByText('MCP connectors')).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Team plugin/ })).not.toBeInTheDocument()
  })

  it.each([
    ['feature', { type: 'command', plugin: 'technical-team', name: 'feature' }],
    ['review code', { type: 'skill', plugin: 'technical-team', name: 'review' }],
    ['sql-review', { type: 'skill', plugin: '', name: 'sql-review' }],
    ['github', { type: 'mcp', plugin: '', name: 'github' }],
  ])('typing "%s" then Enter calls onPick with the item and closes', async (query, expected) => {
    const { onPick, onOpenChange } = renderSingle()
    await userEvent.type(await screen.findByLabelText('Search Library items'), query)
    await userEvent.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledOnce()
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining(expected))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('footer shows the text the highlighted item inserts', async () => {
    renderSingle()
    const search = await screen.findByLabelText('Search Library items')
    await userEvent.type(search, 'github')
    await waitFor(() => expect(screen.getByText('Inserts: Use the "github" MCP server.')).toBeInTheDocument())
    await userEvent.clear(search)
    await userEvent.type(search, 'sql-review')
    await waitFor(() => expect(screen.getByText('Inserts: Use the "sql-review" skill.')).toBeInTheDocument())
  })

  it('click picks', async () => {
    const { onPick } = renderSingle()
    await userEvent.click(await screen.findByRole('option', { name: /github/ }))
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'github', description: 'GitHub server' }))
  })

  it('arrow keys move the highlight', async () => {
    const { onPick } = renderSingle()
    const search = await screen.findByLabelText('Search Library items')
    await userEvent.type(search, 'review')
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(1))
    const first = screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')
    await userEvent.keyboard('{ArrowDown}')
    const second = screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')
    expect(second).not.toBe(first)
    await userEvent.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledOnce()
  })

  it('search also matches the plugin name and the description', async () => {
    renderSingle()
    const search = await screen.findByLabelText('Search Library items')
    await userEvent.type(search, 'technical')
    await waitFor(() => {
      expect(screen.getByRole('option', { name: /feature/ })).toBeInTheDocument()
      expect(screen.getByRole('option', { name: /review/ })).toBeInTheDocument()
      expect(screen.queryByRole('option', { name: /github/ })).not.toBeInTheDocument()
    })
    await userEvent.clear(search)
    await userEvent.type(search, 'GitHub server')
    await waitFor(() => expect(screen.getByRole('option', { name: /github/ })).toBeInTheDocument())
  })

  it('no match shows the query', async () => {
    renderSingle()
    await userEvent.type(await screen.findByLabelText('Search Library items'), 'zzzq')
    expect(await screen.findByText('No items match "zzzq"')).toBeInTheDocument()
  })

  it('a missing item is listed, disabled, and cannot be picked (E10)', async () => {
    const { onPick } = renderSingle()
    const option = await screen.findByRole('option', { name: /old-skill/ })
    expect(option).toHaveAttribute('aria-disabled', 'true')
    expect(within(option).getByText('Not found on last sync')).toBeInTheDocument()
    await userEvent.click(option)
    expect(onPick).not.toHaveBeenCalled()
  })

  it('too long (E9): nothing inserted, picker stays open, message shown', async () => {
    const canInsert = vi.fn(() => false)
    const { onPick, onOpenChange } = renderSingle({ canInsert })
    await userEvent.type(await screen.findByLabelText('Search Library items'), 'github')
    await userEvent.keyboard('{Enter}')
    expect(canInsert).toHaveBeenCalledWith('Use the "github" MCP server.')
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't insert. Use 100,000 characters or fewer.")
    expect(onPick).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('Esc closes', async () => {
    const { onOpenChange } = renderSingle()
    await screen.findByLabelText('Search Library items')
    await userEvent.keyboard('{Escape}')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('names the marketplace in the heading when two plugins share a name (E6)', async () => {
    listMock.mockResolvedValue([
      row({ type: 'plugin', name: 'p', plugin: 'p', marketplace: 'a' }),
      row({ type: 'command', name: 'c1', plugin: 'p', marketplace: 'a' }),
      row({ type: 'plugin', name: 'p', plugin: 'p', marketplace: 'b' }),
      row({ type: 'command', name: 'c2', plugin: 'p', marketplace: 'b' }),
    ])
    renderSingle()
    expect(await screen.findByText('p plugin @a')).toBeInTheDocument()
    expect(screen.getByText('p plugin @b')).toBeInTheDocument()
  })
})

describe('LibraryPicker states (LIB-E13)', () => {
  it('loading: skeleton rows, no list', () => {
    listMock.mockReturnValue(new Promise(() => {}))
    renderSingle()
    expect(screen.getByLabelText('Loading Library')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('option')).not.toBeInTheDocument()
  })

  it('error: message and Retry reloads; Close still works', async () => {
    listMock.mockRejectedValueOnce(new Error('boom'))
    const { onOpenChange } = renderSingle()
    expect(await screen.findByText("Couldn't load the Library")).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('option', { name: /github/ })).toBeInTheDocument()
    expect(listMock).toHaveBeenCalledTimes(2)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('empty Library: "Nothing synced yet" with a link to /library', async () => {
    listMock.mockResolvedValue([])
    renderSingle()
    expect(await screen.findByText('Nothing synced yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Library' })).toHaveAttribute('href', '/library')
  })
})

describe('LibraryPicker multi (LIB-AC21)', () => {
  it('titles the dialog, toggles items and Done returns them with descriptions', async () => {
    const { onDone, onOpenChange } = renderMulti()
    expect(await screen.findByRole('dialog', { name: 'Choose Library items' })).toBeInTheDocument()
    expect(screen.getByText('0 of 10 selected')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('option', { name: /github/ }))
    await userEvent.click(screen.getByRole('option', { name: /sql-review/ }))
    expect(screen.getByText('2 of 10 selected')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('option', { name: /sql-review/ }))
    expect(screen.getByText('1 of 10 selected')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onDone).toHaveBeenCalledWith([{ type: 'mcp', plugin: '', name: 'github', description: 'GitHub server' }])
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('0 selected is allowed', async () => {
    const { onDone } = renderMulti()
    await screen.findByRole('option', { name: /github/ })
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onDone).toHaveBeenCalledWith([])
  })

  it('Cancel returns nothing', async () => {
    const { onDone, onOpenChange } = renderMulti()
    await userEvent.click(await screen.findByRole('option', { name: /github/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onDone).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('starts from the given selection', async () => {
    renderMulti([{ type: 'mcp', plugin: '', name: 'github', description: 'GitHub server' }])
    expect(await screen.findByText('1 of 10 selected')).toBeInTheDocument()
    expect(await screen.findByRole('option', { name: /github/ })).toHaveAttribute('data-chosen', 'true')
  })

  it('at 10: unselected rows disabled, footer says so, a selected row can still be removed', async () => {
    listMock.mockResolvedValue(Array.from({ length: 11 }, (_, i) => row({ type: 'skill', name: `s${String(i).padStart(2, '0')}`, description: `d${i}` })))
    renderMulti()
    for (let i = 0; i < 10; i++) await userEvent.click(await screen.findByRole('option', { name: new RegExp(`s${String(i).padStart(2, '0')}`) }))
    expect(screen.getByText('Limit reached: 10 items')).toBeInTheDocument()
    const eleventh = screen.getByRole('option', { name: /s10/ })
    expect(eleventh).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(eleventh)
    expect(screen.getByText('Limit reached: 10 items')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('option', { name: /s00/ }))
    expect(screen.getByText('9 of 10 selected')).toBeInTheDocument()
  })

  it('missing items are disabled and cannot be chosen (E10)', async () => {
    renderMulti()
    const option = await screen.findByRole('option', { name: /old-skill/ })
    expect(option).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(option)
    expect(screen.getByText('0 of 10 selected')).toBeInTheDocument()
  })

  it('reopening resets the choices', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ui = (open: boolean) => wrap(<LibraryPicker mode="multi" open={open} onOpenChange={() => {}} onDone={() => {}} />, client)
    const { rerender } = render(ui(true))
    await userEvent.click(await screen.findByRole('option', { name: /github/ }))
    expect(screen.getByText('1 of 10 selected')).toBeInTheDocument()
    rerender(ui(false))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    rerender(ui(true))
    expect(await screen.findByText('0 of 10 selected')).toBeInTheDocument()
  })
})

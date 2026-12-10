import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryItemInput } from '@shared/library'
import { list } from './api'
import { LibraryPicker } from './LibraryPicker'
import type { LibraryRow } from './model'

// Patched at the Supabase boundary (`./api`); the real hook, model and cmdk run.
vi.mock('./api', () => ({ list: vi.fn() }))
const listMock = vi.mocked(list)

let n = 0
const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow => ({
  id: `id-${n++}`,
  plugin: '',
  description: null,
  ...over,
})
const tt = { plugin: 'technical-team' }

const library = (): LibraryRow[] => [
  row({ type: 'command', name: 'feature', ...tt, description: 'Run the feature pipeline' }),
  row({ type: 'skill', name: 'review', ...tt, description: 'Review code' }),
  row({ type: 'skill', name: 'sql-review', description: 'Review SQL' }),
  row({ type: 'skill', name: 'github', description: 'GitHub server' }),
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
    for (const heading of ['Commands', 'Skills']) expect(screen.getByText(heading)).toBeInTheDocument()
    expect(screen.queryByText('Connectors')).not.toBeInTheDocument()
    expect(screen.queryByText(/plugin$/)).not.toBeInTheDocument()
  })

  it.each([
    ['feature', { type: 'command', plugin: 'technical-team', name: 'feature' }],
    ['review code', { type: 'skill', plugin: 'technical-team', name: 'review' }],
    ['sql-review', { type: 'skill', plugin: '', name: 'sql-review' }],
    ['github', { type: 'skill', plugin: '', name: 'github' }],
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
    await waitFor(() => expect(screen.getByText('Inserts: Use the "github" skill.')).toBeInTheDocument())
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

  it('lists only existing items: no "Not found" text, every option can be picked (LMAN-AC23)', async () => {
    const { onPick } = renderSingle()
    await screen.findByRole('option', { name: /github/ })
    expect(screen.queryByText(/not found/i)).not.toBeInTheDocument()
    for (const option of screen.getAllByRole('option')) expect(option).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('option', { name: /feature/ }))
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ type: 'command', plugin: 'technical-team', name: 'feature' }))
  })

  it('too long (E9): nothing inserted, picker stays open, message shown', async () => {
    const canInsert = vi.fn(() => false)
    const { onPick, onOpenChange } = renderSingle({ canInsert })
    await userEvent.type(await screen.findByLabelText('Search Library items'), 'github')
    await userEvent.keyboard('{Enter}')
    expect(canInsert).toHaveBeenCalledWith('Use the "github" skill.')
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

  it('empty Library: "Nothing in the Library yet" with a link to /library', async () => {
    listMock.mockResolvedValue([])
    renderSingle()
    expect(await screen.findByText('Nothing in the Library yet')).toBeInTheDocument()
    expect(screen.queryByText(/sync/i)).not.toBeInTheDocument()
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
    expect(onDone).toHaveBeenCalledWith([{ type: 'skill', plugin: '', name: 'github', description: 'GitHub server' }])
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
    renderMulti([{ type: 'skill', plugin: '', name: 'github', description: 'GitHub server' }])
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

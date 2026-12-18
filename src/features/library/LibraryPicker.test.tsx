import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryScan } from '@shared/library'
import { BridgeError, scanLibrary } from '@/lib/bridge'
import { emptyScan, scanOfRows } from './fakeScan'
import { LibraryPicker } from './LibraryPicker'

// Patched at the bridge boundary (`scanLibrary`); the real hook, model and cmdk run (ADR-0022).
vi.mock('@/lib/bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/bridge')>()),
  scanLibrary: vi.fn(),
}))
const scanMock = vi.mocked(scanLibrary)

const tt = { plugin: 'technical-team' }

const library = (extra: Partial<LibraryScan> = {}): LibraryScan =>
  scanOfRows(
    [
      {
        type: 'command',
        name: 'feature',
        ...tt,
        description: 'Run the feature pipeline',
      },
      { type: 'skill', name: 'review', ...tt, description: 'Review code' },
      {
        type: 'skill',
        plugin: '',
        name: 'sql-review',
        description: 'Review SQL',
      },
      {
        type: 'skill',
        plugin: '',
        name: 'github',
        description: 'GitHub server',
      },
      { type: 'mcp', plugin: '', name: 'playwright' },
      {
        type: 'skill',
        plugin: 'old-tools',
        name: 'legacy',
        description: 'Old',
        disabled: true,
      },
    ],
    extra,
  )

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
  render(wrap(<LibraryPicker open onOpenChange={onOpenChange} onPick={onPick} {...extra} />))
  return { onOpenChange, onPick }
}

beforeEach(() => {
  scanMock.mockReset()
  scanMock.mockResolvedValue(library())
})

describe('LibraryPicker (LIB-AC13-AC15, LLOCAL-AC4)', () => {
  it('titles the dialog, focuses search and groups items', async () => {
    renderSingle()
    expect(await screen.findByRole('dialog', { name: 'Insert from Library' })).toBeInTheDocument()
    expect(await screen.findByLabelText('Search Library items')).toHaveFocus()
    for (const heading of ['Skills', 'Plugin · technical-team', 'Plugin · old-tools', 'MCP servers'])
      expect(screen.getByText(heading)).toBeInTheDocument()
    expect(screen.queryByText('Connectors')).not.toBeInTheDocument()
  })

  it.each([
    ['feature', { type: 'command', plugin: 'technical-team', name: 'feature' }],
    ['review code', { type: 'skill', plugin: 'technical-team', name: 'review' }],
    ['sql-review', { type: 'skill', plugin: '', name: 'sql-review' }],
    ['github', { type: 'skill', plugin: '', name: 'github' }],
    ['playwright', { type: 'mcp', plugin: '', name: 'playwright' }],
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
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'command',
        plugin: 'technical-team',
        name: 'feature',
      }),
    )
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

describe('LibraryPicker states (LIB-E13, LLOCAL ST10-ST13)', () => {
  it('loading: skeleton rows, no list', () => {
    scanMock.mockReturnValue(new Promise(() => {}))
    renderSingle()
    expect(screen.getByLabelText('Scanning…')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('option')).not.toBeInTheDocument()
  })

  it('error: names the bridge, Retry rescans; Close still works', async () => {
    scanMock.mockRejectedValueOnce(new BridgeError('internal_error', 500, 'boom'))
    const { onOpenChange } = renderSingle()
    expect(await screen.findByText("Couldn't reach the bridge")).toBeInTheDocument()
    expect(screen.getByText('Restart the bridge so it matches this app, then retry.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('option', { name: /github/ })).toBeInTheDocument()
    expect(scanMock).toHaveBeenCalledTimes(2)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('nothing installed: "Nothing installed for your user" with a link to /library', async () => {
    scanMock.mockResolvedValue(emptyScan())
    renderSingle()
    expect(await screen.findByText('Nothing installed for your user')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Library' })).toHaveAttribute('href', '/library')
  })

  it('an item of a turned-off plugin is listed with "Turned off" and can be picked', async () => {
    const { onPick } = renderSingle()
    const option = await screen.findByRole('option', { name: /legacy/ })
    expect(option).toHaveTextContent('Turned off')
    await userEvent.click(option)
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'legacy', plugin: 'old-tools' }))
  })

  it.each([
    [
      'skipped',
      {
        skipped: [{ source: 'user_skills' as const, reason: 'unreadable' as const }],
      },
    ],
    ['truncated', { truncated: true }],
  ])('a %s scan says some items could not be read', async (_name, extra) => {
    scanMock.mockResolvedValue(library(extra))
    renderSingle()
    expect(await screen.findByText("Some items couldn't be read. Open Library for details.")).toBeInTheDocument()
  })

  it('a complete scan has no such line', async () => {
    renderSingle()
    await screen.findByRole('option', { name: /github/ })
    expect(screen.queryByText(/couldn't be read/)).not.toBeInTheDocument()
  })
})

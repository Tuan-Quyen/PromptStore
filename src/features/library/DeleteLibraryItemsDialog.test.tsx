import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeItems } from './api'
import { DeleteLibraryItemsDialog } from './DeleteLibraryItemsDialog'
import type { LibraryRow } from './model'

vi.mock('./api', () => ({ list: vi.fn(), removeItems: vi.fn(), syncLibrary: vi.fn() }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))
const removeMock = vi.mocked(removeItems)

const base = { description: null, transport: null, details: {}, missing: false, last_seen_at: '2026-12-02T10:00:00Z' }
const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'id' | 'type' | 'name'>): LibraryRow => ({
  plugin: '',
  marketplace: '',
  ...base,
  ...over,
})
const tt = { plugin: 'tt', marketplace: 'mk' }

const plugin = row({ id: 'p', type: 'plugin', name: 'tt', ...tt })
const command = row({ id: 'c', type: 'command', name: 'feature', ...tt })
const skillOf = row({ id: 'k', type: 'skill', name: 'review', ...tt })
const skill = row({ id: 's', type: 'skill', name: 'pdf' })
const server = row({ id: 'm', type: 'mcp', name: 'github', transport: 'http' })
const rows = [plugin, command, skillOf, skill, server]

function renderDialog(items: LibraryRow[]) {
  const onClose = vi.fn()
  const onDeleted = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <DeleteLibraryItemsDialog items={items} rows={rows} onDeleted={onDeleted} onClose={onClose} />
    </QueryClientProvider>,
  )
  return { onClose, onDeleted }
}

const flag = globalThis as { __BRIDGE_ENABLED__?: boolean }
afterEach(() => {
  flag.__BRIDGE_ENABLED__ = true
})
beforeEach(() => {
  removeMock.mockReset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
})

describe('DeleteLibraryItemsDialog (UISET-AC2)', () => {
  it('one item: names it, says it is only a synced reference that Sync adds back, Cancel has focus', () => {
    renderDialog([skill])
    const dialog = screen.getByRole('alertdialog', { name: 'Delete "pdf" from the Library?' })
    expect(dialog).toHaveTextContent(
      'It is only a reference synced from Claude Code through the bridge. Nothing is uninstalled; the next Sync adds it back if still installed.',
    )
    expect(dialog).toHaveTextContent('Prompts that use it keep their text and show it as missing.')
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(within(dialog).getByRole('button', { name: 'Delete from Library' })).toBeInTheDocument()
  })

  it('hosted build: it comes back only after a Sync from the local app', () => {
    flag.__BRIDGE_ENABLED__ = false
    renderDialog([skill])
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent(
      'It is only a reference synced from Claude Code. Nothing is uninstalled; it comes back only after a Sync from the local app.',
    )
    expect(dialog).not.toHaveTextContent('bridge')
  })

  it('several items: count in the title, up to 5 names then "and N more", plural copy', () => {
    renderDialog([skill, server, command, skillOf, plugin, row({ id: 'x', type: 'skill', name: 'extra' })].slice(0, 6))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete 6 items from the Library?' })
    expect(dialog).toHaveTextContent('These are only references synced from Claude Code through the bridge.')
    expect(dialog).toHaveTextContent('adds them back if still installed.')
    expect(dialog).toHaveTextContent('show them as missing.')
    expect(within(dialog).getByText('and 1 more')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete 6 items' })).toBeInTheDocument()
  })

  it('a plugin says how many commands, skills and connectors go with it', () => {
    renderDialog([plugin])
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The plugin takes 2 commands, skills and connectors with it.')
  })

  it('confirm deletes the plugin id and its children ids once, toasts, reports them gone and closes', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['p', 'c', 'k'], failed: [] })
    const { onClose, onDeleted } = renderDialog([plugin])
    await user.click(screen.getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['p', 'c', 'k'], { p: ['c', 'k'] }))
    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(toastMock.success).toHaveBeenCalledWith('Deleted from Library')
    expect(onDeleted).toHaveBeenCalledWith(['p', 'c', 'k'])
    expect(onClose).toHaveBeenCalled()
  })

  it('a child that is also selected with its plugin is sent once', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s', 'p', 'c', 'k'], failed: [] })
    renderDialog([skill, plugin, command])
    await user.click(screen.getByRole('button', { name: 'Delete 3 items' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['s', 'p', 'c', 'k'], { p: ['c', 'k'] }))
    expect(toastMock.success).toHaveBeenCalledWith('Deleted 4 items from the Library')
  })

  it('all failed: the dialog stays with an error toast and nothing is reported gone', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: [], failed: ['s'] })
    const { onClose, onDeleted } = renderDialog([skill])
    await user.click(screen.getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete. Try again."))
    expect(onDeleted).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })

  it('a thrown error also keeps the dialog open', async () => {
    const user = userEvent.setup()
    removeMock.mockRejectedValue(new Error('boom'))
    const { onClose } = renderDialog([skill])
    await user.click(screen.getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete. Try again."))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('partial failure: deleted ones are reported gone, the dialog stays and the toast has the counts', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s'], failed: ['m'] })
    const { onClose, onDeleted } = renderDialog([skill, server])
    await user.click(screen.getByRole('button', { name: 'Delete 2 items' }))
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("Deleted 1 of 2 items. 1 couldn't be deleted and are still selected. Try again."),
    )
    expect(onDeleted).toHaveBeenCalledWith(['s'])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows Deleting… and locks Cancel while the request runs', async () => {
    const user = userEvent.setup()
    removeMock.mockReturnValue(new Promise(() => {}))
    renderDialog([skill])
    await user.click(screen.getByRole('button', { name: 'Delete from Library' }))
    const busy = await screen.findByRole('button', { name: 'Deleting…' })
    expect(busy).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  })

  it('Cancel deletes nothing', async () => {
    const user = userEvent.setup()
    const { onClose } = renderDialog([skill])
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(removeMock).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })
})

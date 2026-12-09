import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { removeItems } from './api'
import { DeleteLibraryItemsDialog } from './DeleteLibraryItemsDialog'
import type { LibraryRow } from './model'

vi.mock('./api', () => ({ list: vi.fn(), removeItems: vi.fn() }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))
const removeMock = vi.mocked(removeItems)

const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'id' | 'type' | 'name'>): LibraryRow => ({
  plugin: '',
  description: null,
  transport: null,
  ...over,
})

const command = row({ id: 'c', type: 'command', name: 'feature', plugin: 'tt' })
const skillOf = row({ id: 'k', type: 'skill', name: 'review', plugin: 'tt' })
const skill = row({ id: 's', type: 'skill', name: 'pdf' })
const server = row({ id: 'm', type: 'mcp', name: 'github', transport: 'http' })

function renderDialog(items: LibraryRow[]) {
  const onClose = vi.fn()
  const onDeleted = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <DeleteLibraryItemsDialog items={items} onDeleted={onDeleted} onClose={onClose} />
    </QueryClientProvider>,
  )
  return { onClose, onDeleted }
}

beforeEach(() => {
  removeMock.mockReset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
})

describe('DeleteLibraryItemsDialog (LMAN-AC6)', () => {
  it('one item: names it, says prompts keep their text, Cancel has focus, no Sync or bridge copy', () => {
    renderDialog([skill])
    const dialog = screen.getByRole('alertdialog', { name: 'Delete "pdf" from the Library?' })
    expect(dialog).toHaveTextContent('Prompts that use it keep their text and show it as missing.')
    expect(dialog).not.toHaveTextContent(/sync|bridge|plugin takes/i)
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(within(dialog).getByRole('button', { name: 'Delete from Library' })).toBeInTheDocument()
  })

  it('several items: count in the title, up to 5 names then "and N more", plural copy', () => {
    const extra = [command, skillOf, row({ id: 'x', type: 'skill', name: 'extra' })]
    renderDialog([skill, server, ...extra])
    const dialog = screen.getByRole('alertdialog', { name: 'Delete 5 items from the Library?' })
    expect(dialog).toHaveTextContent('Prompts that use them keep their text and show them as missing.')
    expect(within(dialog).queryByText(/and \d+ more/)).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete 5 items' })).toBeInTheDocument()
  })

  it('more than 5 names the first 5 and counts the rest', () => {
    renderDialog([skill, server, command, skillOf, row({ id: 'x', type: 'skill', name: 'extra' }), row({ id: 'y', type: 'skill', name: 'more' })])
    expect(within(screen.getByRole('alertdialog')).getByText('and 1 more')).toBeInTheDocument()
  })

  it('confirm sends the plain ids only, toasts, reports them gone and closes', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s'], failed: [] })
    const { onClose, onDeleted } = renderDialog([skill])
    await user.click(screen.getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['s']))
    expect(removeMock).toHaveBeenCalledTimes(1)
    expect(toastMock.success).toHaveBeenCalledWith('Deleted from Library')
    expect(onDeleted).toHaveBeenCalledWith(['s'])
    expect(onClose).toHaveBeenCalled()
  })

  it('several items: one call with every id, one toast with the count', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['s', 'm', 'c'], failed: [] })
    renderDialog([skill, server, command])
    await user.click(screen.getByRole('button', { name: 'Delete 3 items' }))
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(['s', 'm', 'c']))
    expect(toastMock.success).toHaveBeenCalledWith('Deleted 3 items from the Library')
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

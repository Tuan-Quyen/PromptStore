import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { removeItem } from './api'
import { RemoveItemDialog } from './RemoveItemDialog'

vi.mock('./api', () => ({ list: vi.fn(), removeItem: vi.fn(), syncLibrary: vi.fn() }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))
const removeMock = vi.mocked(removeItem)

const skill = { id: 'k1', type: 'skill', name: 'review', plugin: '', marketplace: '' } as const
const plugin = { id: 'p1', type: 'plugin', name: 'technical-team', plugin: 'technical-team', marketplace: 'mk' } as const

function renderDialog(props: Partial<React.ComponentProps<typeof RemoveItemDialog>> = {}) {
  const onRemoved = vi.fn()
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <RemoveItemDialog row={skill} onRemoved={onRemoved} {...props} />
    </QueryClientProvider>,
  )
  return { onRemoved }
}

beforeEach(() => {
  removeMock.mockReset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
})

describe('RemoveItemDialog (LIB-AC28)', () => {
  it('names the item and what happens to prompts', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.click(screen.getByRole('button', { name: 'Remove from Library' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove "review" from the Library?' })
    expect(dialog).toHaveTextContent('Prompts that use it keep their text and show it as missing.')
    expect(dialog).not.toHaveTextContent('removed too')
  })

  it('a plugin adds how many children go with it', async () => {
    const user = userEvent.setup()
    renderDialog({ row: plugin, childCount: 3 })
    await user.click(screen.getByRole('button', { name: 'Remove from Library' }))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Its 3 commands, skills and connectors are removed too.')
  })

  it('Cancel removes nothing and puts focus back on the trigger', async () => {
    const user = userEvent.setup()
    renderDialog()
    const trigger = screen.getByRole('button', { name: 'Remove from Library' })
    await user.click(trigger)
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(removeMock).not.toHaveBeenCalled()
    expect(trigger).toHaveFocus()
  })

  it('confirm removes the row, toasts, closes and reports the id', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue(1)
    const { onRemoved } = renderDialog()
    await user.click(screen.getByRole('button', { name: 'Remove from Library' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Remove from Library' }))
    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith('k1'))
    expect(removeMock).toHaveBeenCalledWith(skill)
    expect(toastMock.success).toHaveBeenCalledWith('Removed from Library')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('shows "Removing…" disabled while the request runs', async () => {
    const user = userEvent.setup()
    let finish: (count: number) => void = () => {}
    removeMock.mockReturnValue(new Promise<number>((resolve) => (finish = resolve)))
    renderDialog()
    await user.click(screen.getByRole('button', { name: 'Remove from Library' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove from Library' }))
    const busy = await screen.findByRole('button', { name: 'Removing…' })
    expect(busy).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    finish(1)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it('a failure toasts, keeps the dialog open and does not report removal', async () => {
    const user = userEvent.setup()
    removeMock.mockRejectedValue(new Error('rls'))
    const { onRemoved } = renderDialog()
    await user.click(screen.getByRole('button', { name: 'Remove from Library' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove from Library' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't remove the item. Try again."))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(onRemoved).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  })
})

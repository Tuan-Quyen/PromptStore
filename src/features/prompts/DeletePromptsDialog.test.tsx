import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { DeletePromptsDialog } from './DeletePromptsDialog'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

let db: FakePromptsDb
beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
})

function items(n: number, extra: Record<number, object> = {}) {
  return Array.from({ length: n }, (_, i) => {
    const row = db.add({ id: `p${i}`, title: `Title ${i}`, ...extra[i] })
    return { id: row.id, title: row.title, is_template: row.is_template }
  })
}

function renderDialog(prompts: ReturnType<typeof items>) {
  const onClose = vi.fn()
  const onDeleted = vi.fn()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <DeletePromptsDialog prompts={prompts} onDeleted={onDeleted} onClose={onClose} />
    </QueryClientProvider>,
  )
  return { onClose, onDeleted }
}

describe('DeletePromptsDialog (UISET-AC1)', () => {
  it('names up to 5 prompts then "and N more", with Cancel focused', () => {
    renderDialog(items(8))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText('Delete 8 prompts?')).toBeInTheDocument()
    expect(within(dialog).getByText('Title 4')).toBeInTheDocument()
    expect(within(dialog).queryByText('Title 5')).not.toBeInTheDocument()
    expect(within(dialog).getByText('and 3 more')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('says that prompts created from selected templates are kept', () => {
    renderDialog(items(2, { 1: { is_template: true } }))
    expect(screen.getByText("This can't be undone. Prompts created from these templates are kept.")).toBeInTheDocument()
  })

  it('a non-template selection gets the short consequence', () => {
    renderDialog(items(2))
    expect(screen.getByText("This can't be undone.")).toBeInTheDocument()
  })

  it('success: toast, onDeleted with all ids, closes', async () => {
    const user = userEvent.setup()
    const { onClose, onDeleted } = renderDialog(items(3))
    await user.click(screen.getByRole('button', { name: 'Delete 3 prompts' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toastMock.success).toHaveBeenCalledWith('Deleted 3 prompts')
    expect(onDeleted).toHaveBeenCalledWith(['p0', 'p1', 'p2'])
  })

  it('shows Deleting… and disables both buttons while the request runs', async () => {
    const user = userEvent.setup()
    const release = db.hold('delete')
    renderDialog(items(2))
    await user.click(screen.getByRole('button', { name: 'Delete 2 prompts' }))
    const busy = await screen.findByRole('button', { name: 'Deleting…' })
    expect(busy).toBeDisabled()
    expect(busy).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    release()
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled())
  })

  it('all failed: error toast, dialog stays, nothing reported deleted', async () => {
    const user = userEvent.setup()
    db.fail('delete')
    const { onClose, onDeleted } = renderDialog(items(2))
    await user.click(screen.getByRole('button', { name: 'Delete 2 prompts' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete the prompts. Try again."))
    expect(onClose).not.toHaveBeenCalled()
    expect(onDeleted).not.toHaveBeenCalled()
  })

  it('partial failure: counts toast, dialog stays, only the deleted ids are reported', async () => {
    const user = userEvent.setup()
    db.fail('delete') // the first chunk of 100 fails, the second (1 id) goes through
    const { onClose, onDeleted } = renderDialog(items(101))
    await user.click(screen.getByRole('button', { name: 'Delete 101 prompts' }))
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Deleted 1 of 101 prompts. 100 couldn't be deleted and are still selected. Try again.",
      ),
    )
    expect(onDeleted).toHaveBeenCalledWith(['p100'])
    expect(onClose).not.toHaveBeenCalled()
  })
})

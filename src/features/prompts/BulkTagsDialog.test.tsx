import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { BulkTagsDialog, type BulkTagsMode } from './BulkTagsDialog'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

let db: FakePromptsDb
const full = Array.from({ length: 10 }, (_, i) => `t${i}`)

function open(mode: BulkTagsMode, ids: string[]) {
  const prompts = ids.map((id) => {
    const row = db.row(id)!
    return { id, title: row.title, tags: row.tags }
  })
  const props = { mode, prompts, onApplied: vi.fn(), onClose: vi.fn() }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <BulkTagsDialog {...props} />
    </QueryClientProvider>,
  )
  return props
}

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
  db.add({ id: 'a', title: 'Alpha', tags: ['x'] })
  db.add({ id: 'b', title: 'Beta', tags: full })
  db.add({ id: 'c', title: 'Gamma', tags: [] })
})

describe('BulkTagsDialog add (PTAG-AC1)', () => {
  it('previews who already has the tags and who would go over 10, and skips the latter whole', async () => {
    const user = userEvent.setup()
    const props = open('add', ['a', 'b', 'c'])
    const dialog = screen.getByRole('dialog', { name: 'Add tags to 3 prompts' })
    await user.type(within(dialog).getByRole('combobox'), 'x{Enter}')
    expect(within(dialog).getByText('Adds to 1 prompt. 1 already has them. 1 would go over 10 tags and is skipped: Beta.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add tags' }))
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith('Added 1 tag to 1 prompt. 1 went over 10 tags, skipped and still selected.'),
    )
    expect(db.row('b')?.tags).toEqual(full)
    expect(db.row('c')?.tags).toEqual(['x'])
    expect(props.onApplied).toHaveBeenCalledWith(['b'], 'Tags added to 1 prompt')
    expect(props.onClose).toHaveBeenCalled()
  })

  it('submitting with no tag says so and writes nothing', async () => {
    const user = userEvent.setup()
    const props = open('add', ['a', 'c'])
    await user.click(screen.getByRole('button', { name: 'Add tags' }))
    expect(await screen.findByText('Add at least one tag.')).toBeInTheDocument()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(db.row('c')?.tags).toEqual([])
  })

  it('nothing to add stays open with the reason', async () => {
    const user = userEvent.setup()
    const props = open('add', ['a'])
    await user.type(screen.getByRole('combobox'), 'x{Enter}')
    await user.click(screen.getByRole('button', { name: 'Add tags' }))
    expect(
      await screen.findByText('Nothing to add. Every selected prompt already has these tags or would go over 10.'),
    ).toBeInTheDocument()
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('a partial failure narrows to the failed prompt, keeps it selected and retries', async () => {
    const user = userEvent.setup()
    db.dropOnWrite.add('c')
    const props = open('add', ['a', 'c'])
    await user.type(screen.getByRole('combobox'), 'new{Enter}')
    await user.click(screen.getByRole('button', { name: 'Add tags' }))
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("Updated 1 of 2 prompts. 1 couldn't be updated and are still selected. Try again."),
    )
    expect(props.onApplied).toHaveBeenCalledWith(['c'], 'Updated 1 of 2 prompts')
    expect(props.onClose).not.toHaveBeenCalled()
    expect(db.row('a')?.tags).toEqual(['x', 'new'])
  })

  it('a total failure keeps the dialog and the typed tags', async () => {
    const user = userEvent.setup()
    db.fail('tags', undefined, 2)
    const props = open('add', ['a', 'c'])
    await user.type(screen.getByRole('combobox'), 'new{Enter}')
    await user.click(screen.getByRole('button', { name: 'Add tags' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't add the tags. Try again."))
    expect(props.onApplied).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Remove tag new' })).toBeInTheDocument()
  })
})

describe('BulkTagsDialog remove (PTAG-AC2)', () => {
  it('lists the tags of the selection with counts, none ticked', () => {
    open('remove', ['a', 'c'])
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes.map((b) => b.getAttribute('aria-label'))).toEqual(['x, on 1 of 2 prompts'])
    expect(boxes[0]).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('button', { name: 'Remove tag' })).toBeInTheDocument()
  })

  it('no tags on the selection: a message and only Close', async () => {
    const user = userEvent.setup()
    const props = open('remove', ['c'])
    expect(screen.getByText('None of the selected prompts has tags.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(props.onClose).toHaveBeenCalled()
  })
})

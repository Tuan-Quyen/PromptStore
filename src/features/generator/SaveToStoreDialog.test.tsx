import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { pgError } from '@/features/categories/fakeCategoriesDb'
import { createFakePromptsDb, type FakePromptsDb, type PromptRow } from '@/features/prompts/fakePromptsDb'
import { SaveToStoreDialog } from './SaveToStoreDialog'
import { renderWithApp } from './tests/result/harness'

// GLINK-T2: a Save from a generator session links the prompt (`prompts.source_session_id`) or updates the linked one.

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const SESSION = 'session-1'
type Linked = PromptRow & { source_session_id: string | null }

let db: FakePromptsDb

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
  db.categories.add('Writing')
  db.categories.add('Other', { is_system: true })
})

function addLinked(overrides: Partial<Linked> = {}) {
  return db.add({
    id: 'linked-1',
    title: 'Hand-edited title',
    description: 'my description',
    variables: { name: { hint: 'who', example: 'Ann' } },
    content: 'old content',
    ...overrides,
    source_session_id: SESSION,
  } as Partial<PromptRow>) as Linked
}

/** Mounted while open, as ResultView does. */
function Host({ text, sessionId }: { text: string; sessionId?: string }) {
  const [open, setOpen] = useState(true)
  return open ? (
    <SaveToStoreDialog name="my-result" files={[{ path: 'prompt.md', content: text }]} libraryItems={[]} sessionId={sessionId} onClose={() => setOpen(false)} />
  ) : null
}

async function open(text = 'new content', withSession = true) {
  const user = userEvent.setup()
  const utils = renderWithApp(<Host text={text} sessionId={withSession ? SESSION : undefined} />)
  const dialog = await screen.findByRole('dialog')
  return { user, dialog, ...utils }
}

const button = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name })

describe('GLINK-T2', () => {
  it('second save from a linked session updates the prompt instead of inserting', async () => {
    const linked = addLinked()
    const { user } = await open('new content')
    await screen.findByRole('dialog', { name: 'Update saved prompt' })
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    await user.click(button('Update prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    expect(db.rows).toHaveLength(1)
    expect(db.row(linked.id)?.content).toBe('new content')
    expect(db.row(linked.id)?.title).toBe('Hand-edited title')
    expect(db.sent.filter((s) => s.op === 'create')).toHaveLength(0)
    const saves = db.sent.filter((s) => s.op === 'save')
    expect(saves).toHaveLength(1)
    // Never description or variables (the editor owns them), never the link or the star.
    expect(Object.keys(saves[0].payload).sort()).toEqual(['category_id', 'content', 'is_template', 'refs', 'title'])
    expect(toastMock.success).toHaveBeenCalledWith('Prompt updated', expect.anything())
  })

  it('linked prompt deleted falls back to create and relinks', async () => {
    addLinked()
    const { user } = await open('new content')
    await screen.findByRole('dialog', { name: 'Update saved prompt' })
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    db.rows = [] // deleted in another tab after the dialog opened
    await user.click(button('Update prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    expect(db.rows).toHaveLength(1)
    expect(db.rows[0]).toMatchObject({ content: 'new content', source_session_id: SESSION })
    expect(toastMock.success).toHaveBeenCalledWith('The saved prompt was deleted, so a new one was created.', expect.anything())
  })

  it('first save from a session creates one prompt linked to it', async () => {
    const { user } = await open('first')
    await screen.findByRole('dialog', { name: 'Save to store' })
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.click(button('Save to store'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.rows).toHaveLength(1)
    expect(db.sent[0].payload).toMatchObject({ source_session_id: SESSION, content: 'first' })
    expect(toastMock.success).toHaveBeenCalledWith('Saved to store', expect.anything())
  })

  it('Save as new prompt unlinks the old prompt and creates a new linked one', async () => {
    const linked = addLinked()
    const { user } = await open('new content')
    await screen.findByRole('dialog', { name: 'Update saved prompt' })
    await waitFor(() => expect(button('Save as new prompt')).toBeEnabled())
    await user.click(button('Save as new prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    expect(db.rows).toHaveLength(2)
    expect(db.row(linked.id)).toMatchObject({ content: 'old content', source_session_id: null })
    const created = db.rows.find((r) => r.id !== linked.id) as Linked
    expect(created).toMatchObject({ content: 'new content', source_session_id: SESSION })
    expect(db.calls.indexOf(`save:${linked.id}`)).toBeLessThan(db.calls.indexOf('create'))
  })

  it('Save as new prompt: unlink ok, create fails, dialog returns to create mode and the next Save does not overwrite the unlinked prompt', async () => {
    const linked = addLinked()
    const { user } = await open('new content')
    await screen.findByRole('dialog', { name: 'Update saved prompt' })
    await waitFor(() => expect(button('Save as new prompt')).toBeEnabled())
    db.fail('create')
    await user.click(button('Save as new prompt'))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    // The DB no longer links the old prompt, so the dialog must say "create".
    await screen.findByRole('dialog', { name: 'Save to store' })
    expect(db.row(linked.id)).toMatchObject({ content: 'old content', source_session_id: null })
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.click(button('Save to store'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.row(linked.id)?.content).toBe('old content')
    expect(db.rows).toHaveLength(2)
  })

  it('a prompt unlinked in another tab since the dialog opened is not overwritten: a new linked one is created', async () => {
    const linked = addLinked()
    const { user } = await open('new content')
    await screen.findByRole('dialog', { name: 'Update saved prompt' })
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    const stale = db.row(linked.id) as Linked
    stale.source_session_id = null // unlinked elsewhere
    await user.click(button('Update prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    expect(db.row(linked.id)).toMatchObject({ content: 'old content', title: 'Hand-edited title' })
    expect(db.rows).toHaveLength(2)
    const created = db.rows.find((r) => r.id !== linked.id) as Linked
    expect(created).toMatchObject({ content: 'new content', source_session_id: SESSION })
  })

  it('a 23505 on the first save (another tab linked first) keeps the dialog, toasts, and switches to update mode', async () => {
    const { user } = await open('first')
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    // Another tab links the session after this dialog read "no link".
    db.fail('create', pgError('23505', 'duplicate key value violates unique constraint "prompts_source_session_id_key"'))
    addLinked()
    await user.click(button('Save to store'))
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith('This session was just saved in another tab. Try again to update that prompt.'),
    )
    await screen.findByRole('dialog', { name: 'Update saved prompt' })
    expect(db.rows).toHaveLength(1)
  })

  it('without a sessionId the dialog only creates, as before', async () => {
    const { user } = await open('plain', false)
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.click(button('Save to store'))
    await waitFor(() => expect(db.rows).toHaveLength(1))
    expect(db.sent[0].payload).not.toHaveProperty('source_session_id')
    expect(db.calls.some((c) => c.startsWith('get:'))).toBe(false)
  })

  it('a failed lookup shows an alert with Retry and keeps Save disabled', async () => {
    db.fail('get')
    await open('x')
    expect(await screen.findByText("Couldn't check the saved prompt.")).toBeInTheDocument()
    expect(button('Save to store')).toBeDisabled()
    await userEvent.setup().click(button('Retry'))
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
  })
})

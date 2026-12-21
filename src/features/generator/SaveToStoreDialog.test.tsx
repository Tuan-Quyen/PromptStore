import { cleanup, screen, waitFor, within } from '@testing-library/react'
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
function Host({ text, sessionId, tags }: { text: string; sessionId?: string; tags?: readonly string[] | null }) {
  const [open, setOpen] = useState(true)
  return open ? (
    <SaveToStoreDialog name="my-result" files={[{ path: 'prompt.md', content: text }]} links={[]} sessionId={sessionId} tags={tags} onClose={() => setOpen(false)} />
  ) : null
}

async function open(text = 'new content', withSession = true, tags?: readonly string[] | null) {
  const user = userEvent.setup()
  const utils = renderWithApp(<Host text={text} sessionId={withSession ? SESSION : undefined} tags={tags} />)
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
    expect(Object.keys(saves[0].payload).sort()).toEqual(['category_id', 'content', 'is_template', 'refs', 'tags', 'title'])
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

describe('UIMF tags', () => {
  const tagsBox = () => within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Tags' })

  it('a new save starts with no tags and saves the ones added', async () => {
    const { user } = await open('first')
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    expect(tagsBox()).toHaveAttribute('placeholder', 'Add a tag')
    await user.type(tagsBox(), 'Debug{Enter}frontend{Enter}')
    await user.click(button('Save to store'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.sent[0].payload.tags).toEqual(['debug', 'frontend'])
    expect(db.rows[0].tags).toEqual(['debug', 'frontend'])
  })

  it('Enter in the Tags field adds a tag and does not save', async () => {
    const { user } = await open('first')
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.type(tagsBox(), 'debug{Enter}')
    expect(db.sent).toEqual([])
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('Esc with a suggestion list open closes the list, not the dialog', async () => {
    db.add({ id: 'other', tags: ['debug'] })
    const { user } = await open('first')
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.type(tagsBox(), 'deb')
    await screen.findByRole('listbox')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(tagsBox()).toHaveValue('')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('a linked prompt opens with its tags and Update writes the edited ones', async () => {
    const linked = addLinked({ tags: ['debug', 'test'] })
    const { user } = await open('new content')
    await screen.findByRole('dialog', { name: 'Update saved prompt' })
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    expect(screen.getByRole('button', { name: 'Remove tag debug' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove tag test' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove tag debug' }))
    await user.type(tagsBox(), 'api{Enter}')
    await user.click(button('Update prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.row(linked.id)?.tags).toEqual(['test', 'api'])
  })

  it('Update with the tags untouched writes the prompt tags back unchanged', async () => {
    const linked = addLinked({ tags: ['debug'] })
    const { user } = await open('new content')
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    await user.click(button('Update prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.row(linked.id)?.tags).toEqual(['debug'])
  })

  it('Save as new prompt keeps the tags shown in the field', async () => {
    addLinked({ tags: ['debug'] })
    const { user } = await open('new content')
    await waitFor(() => expect(button('Save as new prompt')).toBeEnabled())
    await user.click(button('Save as new prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.rows.find((r) => r.id !== 'linked-1')?.tags).toEqual(['debug'])
  })

  it('the database refusing the tags (23514) shows the tags toast and keeps the dialog', async () => {
    const { user } = await open('first')
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.type(tagsBox(), 'debug{Enter}')
    db.fail('create', pgError('23514', 'prompt_tags_valid'))
    await user.click(button('Save to store'))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't save the tags. Check them and try again."))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove tag debug' })).toBeInTheDocument()
  })

  it('a typed tag without Enter is saved (FL1a)', async () => {
    const { user } = await open('first')
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.type(tagsBox(), 'debug')
    await user.click(button('Save to store'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.sent[0].payload.tags).toEqual(['debug'])
  })

  it('an invalid pending tag blocks save and focuses the field (FL1a)', async () => {
    const { user } = await open('first')
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.click(tagsBox())
    await user.paste('a'.repeat(33))
    await user.click(button('Save to store'))
    expect(await screen.findByText('Use 32 characters or fewer for a tag.')).toBeInTheDocument()
    expect(db.sent).toEqual([])
    expect(tagsBox()).toHaveFocus()
  })

  it('Update commits pending text too', async () => {
    const linked = addLinked({ tags: ['debug'] })
    const { user } = await open('new content')
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    await user.type(tagsBox(), 'api')
    await user.click(button('Update prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.row(linked.id)?.tags).toEqual(['debug', 'api'])
  })
})

describe('PTAG suggested tags', () => {
  const tagsBox = () => within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Tags' })
  const HINT = 'Suggested by the Generator. Edit as you like.'

  it('suggested tags prefill the Tags field on a new save and stay editable', async () => {
    const { user } = await open('first', true, ['debug', 'api', 'frontend'])
    await screen.findByRole('dialog', { name: 'Save to store' })
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    for (const tag of ['debug', 'api', 'frontend']) expect(screen.getByRole('button', { name: `Remove tag ${tag}` })).toBeInTheDocument()
    expect(screen.getByText(HINT)).toBeInTheDocument()
    expect(tagsBox()).toHaveAccessibleDescription(expect.stringContaining(HINT))
    await user.click(screen.getByRole('button', { name: 'Remove tag api' }))
    await user.type(tagsBox(), 'review{Enter}')
    await user.click(button('Save to store'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.sent[0].payload.tags).toEqual(['debug', 'frontend', 'review'])
    expect(db.rows[0].tags).toEqual(['debug', 'frontend', 'review'])
  })

  it('the hint goes away once every suggested tag is removed', async () => {
    const { user } = await open('first', true, ['debug', 'api'])
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Remove tag debug' }))
    expect(screen.getByText(HINT)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove tag api' }))
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  })

  it('no suggestion (none, empty or all invalid) leaves the field empty with no hint', async () => {
    for (const tags of [undefined, null, [], ['a,b']]) {
      await open('first', true, tags as string[] | null | undefined)
      await waitFor(() => expect(button('Save to store')).toBeEnabled())
      expect(screen.queryByText(HINT)).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Remove tag/ })).not.toBeInTheDocument()
      cleanup()
    }
  })

  it('suggestions are re-normalized, deduped and capped at 3 for a caller that bypassed the schema', async () => {
    await open('first', true, ['  Debug ', 'debug', 'a,b', 'api', 'test', 'extra'])
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    const chips = screen.getAllByRole('button', { name: /^Remove tag/ }).map((b) => b.getAttribute('aria-label'))
    expect(chips).toEqual(['Remove tag debug', 'Remove tag api', 'Remove tag test'])
  })

  it('a linked prompt keeps its own tags and offers the missing suggestions with Add suggested', async () => {
    const linked = addLinked({ tags: ['debug'] })
    const { user } = await open('new content', true, ['debug', 'api'])
    await screen.findByRole('dialog', { name: 'Update saved prompt' })
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
    expect(screen.getByText('Suggested:')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove tag api' })).not.toBeInTheDocument()
    await user.click(button('Add suggested'))
    expect(screen.getByRole('button', { name: 'Remove tag api' })).toBeInTheDocument()
    expect(screen.queryByText('Suggested:')).not.toBeInTheDocument()
    await user.click(button('Update prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.row(linked.id)?.tags).toEqual(['debug', 'api'])
  })

  it('a linked prompt saved without clicking Add suggested keeps its tags unchanged', async () => {
    const linked = addLinked({ tags: ['debug'] })
    const { user } = await open('new content', true, ['api'])
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    await user.click(button('Update prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.row(linked.id)?.tags).toEqual(['debug'])
  })

  it('no Suggested line when the linked prompt already has every suggestion', async () => {
    addLinked({ tags: ['debug', 'api'] })
    await open('new content', true, ['api'])
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    expect(screen.queryByText('Suggested:')).not.toBeInTheDocument()
  })

  it('Add suggested is disabled with a reason when the prompt already has 10 tags', async () => {
    const ten = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10']
    addLinked({ tags: ten })
    await open('new content', true, ['api'])
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    expect(button('Add suggested')).toBeDisabled()
    expect(screen.getByText('A prompt can have up to 10 tags.')).toBeInTheDocument()
  })

  it('Add suggested with 9 tags and 2 missing suggestions adds the first, shows the limit and keeps the second suggested', async () => {
    addLinked({ tags: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9'] })
    const { user } = await open('new content', true, ['api', 'review'])
    await waitFor(() => expect(button('Update prompt')).toBeEnabled())
    await user.click(button('Add suggested'))
    expect(screen.getByRole('button', { name: 'Remove tag api' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove tag review' })).not.toBeInTheDocument()
    expect(screen.getByText('A prompt can have up to 10 tags.')).toBeInTheDocument()
    const line = screen.getByText('Suggested:').parentElement as HTMLElement
    expect(within(line).getByText('review')).toBeInTheDocument()
    expect(within(line).queryByText('api')).not.toBeInTheDocument()
  })

  it('Save as new prompt from a linked prompt saves the field as shown (no suggestion merged)', async () => {
    addLinked({ tags: ['debug'] })
    const { user } = await open('new content', true, ['api'])
    await waitFor(() => expect(button('Save as new prompt')).toBeEnabled())
    await user.click(button('Save as new prompt'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.rows.find((r) => r.id !== 'linked-1')?.tags).toEqual(['debug'])
  })
})

describe('DICT-T10: refs follow the call lines still in the text', () => {
  const skill = { type: 'skill' as const, plugin: '', name: 'pdf' }
  const mcp = { type: 'mcp' as const, plugin: '', name: 'github' }
  it('keeps a reference only while its call line is in the text', async () => {
    const user = userEvent.setup()
    renderWithApp(<SaveToStoreDialog name="r" files={[{ path: 'prompt.md', content: 'Use the MCP server: github\nDo it.' }]} links={[skill, mcp]} onClose={() => {}} />)
    await screen.findByRole('dialog')
    const list = await screen.findByRole('list', { name: 'Saved as references' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    await waitFor(() => expect(button('Save to store')).toBeEnabled())
    await user.click(button('Save to store'))
    await waitFor(() => expect(db.rows).toHaveLength(1))
    expect(db.rows[0].refs).toEqual([{ type: 'mcp', plugin: '', name: 'github' }])
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import * as bridge from '@/lib/bridge'
import { scanOfRows } from '@/features/library/fakeScan'
import { createFakePromptsDb, networkError, type FakePromptsDb, type PromptRow } from './fakePromptsDb'
import { PromptEditorPage } from './PromptEditorPage'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
const UUID_PATH = /^\/prompts\/[0-9a-f-]{36}$/
const OTHER_ID = '9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'

let db: FakePromptsDb

function renderEditor(entries: string[] = ['/prompts/new'], index?: number) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const page = (
    <div id="main-content">
      <PromptEditorPage />
    </div>
  )
  const router = createMemoryRouter(
    [
      { path: '/prompts', element: <h1>Prompt list</h1> },
      { path: '/prompts/new', element: page },
      { path: '/prompts/:id', element: page },
    ],
    { initialEntries: entries, initialIndex: index },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  const where = () => `${router.state.location.pathname}${router.state.location.search}`
  return { router, where }
}

/** A stored prompt with a real UUID so the editor will request it. */
function addPrompt(overrides: Partial<PromptRow> = {}) {
  return db.add({ id: ID, title: 'SEO brief', content: 'Write a brief', ...overrides })
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement | HTMLTextAreaElement
const save = () => screen.getByRole('button', { name: /^Save prompt$|^Saving…$/ })
/** The loaded editor: the skeleton shares the H1, so wait for a form field. */
const editHeading = () => screen.findByLabelText('Title')
const savedPayloads = () => db.sent.map((s) => ({ op: s.op, ...s.payload }))

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('create (PROM-AC9, AC10, E5)', () => {
  it('starts empty with the Title focused and the preview hint', async () => {
    renderEditor()
    expect(await screen.findByRole('heading', { level: 1, name: 'New prompt' })).toBeInTheDocument()
    expect(field('Title')).toHaveFocus()
    expect(field('Title')).toHaveValue('')
    expect(screen.getByRole('region', { name: 'Preview' })).toHaveTextContent('Preview appears as you type')
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Use as template' })).not.toBeChecked()
  })

  it('saves title and content with an empty description: toast, URL becomes /prompts/:id, row stored (AC9)', async () => {
    const user = userEvent.setup()
    const { where, router } = renderEditor()
    await user.type(await screen.findByLabelText('Title'), 'SEO brief')
    await user.type(field('Content'), 'Write a brief')
    await user.click(save())

    await waitFor(() => expect(where()).toMatch(UUID_PATH))
    expect(toastMock.success).toHaveBeenCalledWith('Prompt created')
    expect(savedPayloads()).toEqual([
      {
        op: 'create',
        title: 'SEO brief',
        description: '',
        category_id: null,
        is_template: false,
        content: 'Write a brief',
        refs: [],
        variables: {},
        tags: [],
      },
    ])
    const row = db.rows[0]
    expect(row.created_at).toBe(row.updated_at)
    // The new URL is the saved prompt in the editor, and Back would not return to /prompts/new (replace).
    expect(await editHeading()).toBeInTheDocument()
    expect(field('Title')).toHaveValue('SEO brief')
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('saving right after typing is not stopped by the unsaved-changes guard', async () => {
    const user = userEvent.setup()
    const { where } = renderEditor()
    await user.type(await screen.findByLabelText('Title'), 'A')
    await user.type(field('Content'), 'B')
    await user.click(save())
    await waitFor(() => expect(where()).toMatch(UUID_PATH))
    expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument()
  })

  it('empty title and content: field errors, no request, focus on Title (AC10)', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByLabelText('Title')
    await user.click(save())
    expect(await screen.findByText('Title is required')).toBeInTheDocument()
    expect(screen.getByText('Content is required')).toBeInTheDocument()
    expect(db.sent).toEqual([])
    expect(field('Title')).toHaveFocus()
    expect(field('Title')).toHaveAttribute('aria-invalid', 'true')
  })

  it('title of 200 characters is saved, 201 is refused; description 501 is refused (AC10)', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByLabelText('Title')
    fireEvent.change(field('Title'), { target: { value: 'a'.repeat(201) } })
    fireEvent.change(field('Description'), { target: { value: 'd'.repeat(501) } })
    fireEvent.change(field('Content'), { target: { value: 'body' } })
    await user.click(save())
    expect(await screen.findByText('Use 200 characters or fewer')).toBeInTheDocument()
    expect(screen.getByText('Use 500 characters or fewer')).toBeInTheDocument()
    expect(db.sent).toEqual([])

    fireEvent.change(field('Title'), { target: { value: 'a'.repeat(200) } })
    fireEvent.change(field('Description'), { target: { value: 'd'.repeat(500) } })
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.title).toBe('a'.repeat(200))
  })

  it('content of exactly 100,000 characters is saved; 100,001 is a field error (E5)', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByLabelText('Title')
    fireEvent.change(field('Title'), { target: { value: 'Long' } })
    fireEvent.change(field('Content'), { target: { value: 'a'.repeat(100_001) } })
    await user.click(save())
    expect(await screen.findByText('Use 100,000 characters or fewer')).toBeInTheDocument()
    expect(db.sent).toEqual([])

    fireEvent.change(field('Content'), { target: { value: 'a'.repeat(100_000) } })
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(String(db.sent[0].payload.content)).toHaveLength(100_000)
  })

  it('a blank body is refused like an empty one (the DB checks btrim)', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByLabelText('Title')
    fireEvent.change(field('Title'), { target: { value: 'T' } })
    fireEvent.change(field('Content'), { target: { value: '  \n ' } })
    await user.click(save())
    expect(await screen.findByText('Content is required')).toBeInTheDocument()
    expect(db.sent).toEqual([])
  })

  it('saves the title trimmed', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByLabelText('Title')
    fireEvent.change(field('Title'), { target: { value: '  Padded  ' } })
    fireEvent.change(field('Content'), { target: { value: 'x' } })
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.title).toBe('Padded')
  })

  it('preselects the category from ?category= and a fresh form is not dirty (PROM-D20)', async () => {
    const user = userEvent.setup()
    const marketing = db.categories.add('Marketing')
    const { where } = renderEditor([`/prompts/new?category=${marketing.id}`])
    await screen.findByLabelText('Title')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Marketing'))
    // Not dirty: leaving asks nothing.
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
    expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument()
  })

  it('an unknown ?category= falls back to "No category" (PROM-E11)', async () => {
    renderEditor(['/prompts/new?category=does-not-exist'])
    await screen.findByLabelText('Title')
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('No category')
  })

  it('the chosen category and "No category" are what is saved (PROM-E11)', async () => {
    const user = userEvent.setup()
    const marketing = db.categories.add('Marketing')
    renderEditor()
    await screen.findByLabelText('Title')
    fireEvent.change(field('Title'), { target: { value: 'T' } })
    fireEvent.change(field('Content'), { target: { value: 'C' } })
    await user.click(screen.getByRole('combobox', { name: 'Category' }))
    await user.click(await screen.findByRole('option', { name: 'Marketing' }))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.category_id).toBe(marketing.id)
  })

  it('the template switch is saved as is_template', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByLabelText('Title')
    fireEvent.change(field('Title'), { target: { value: 'T' } })
    fireEvent.change(field('Content'), { target: { value: 'Hello {{name}}' } })
    await user.click(screen.getByRole('switch', { name: 'Use as template' }))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.is_template).toBe(true)
  })
})

describe('edit (PROM-AC11, E7, E8)', () => {
  it('loads the saved values and shows the live preview of the content (AC50 right pane)', async () => {
    addPrompt({ description: 'About SEO', content: '# Heading\n\nBody text' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    expect(field('Title')).toHaveValue('SEO brief')
    expect(field('Description')).toHaveValue('About SEO')
    expect(field('Content')).toHaveValue('# Heading\n\nBody text')
    const preview = screen.getByRole('region', { name: 'Preview' })
    expect(await within(preview).findByRole('heading', { name: 'Heading' })).toBeInTheDocument()
    // No kind badge, no export, no file tree: every prompt is one body (LIB-AC25).
    expect(screen.queryByText('Kind')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Export .zip' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
  })

  it('the preview follows what is typed', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'x' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.clear(field('Content'))
    await user.type(field('Content'), '## Live')
    expect(await within(screen.getByRole('region', { name: 'Preview' })).findByRole('heading', { name: 'Live' })).toBeInTheDocument()
  })

  it('saving a new title persists it, bumps updated_at, keeps created_at, and leaves the editor clean (AC11)', async () => {
    const user = userEvent.setup()
    const before = addPrompt()
    const { where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.clear(field('Title'))
    await user.type(field('Title'), 'SEO brief v2')
    await user.click(save())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt saved'))
    expect(db.row(ID)?.title).toBe('SEO brief v2')
    expect(Date.parse(db.row(ID)!.updated_at)).toBeGreaterThan(Date.parse('2026-12-01T10:00:00+00:00'))
    expect(db.row(ID)?.created_at).toBe(before.created_at)
    expect(where()).toBe(`/prompts/${ID}`)
    // Clean again: Back asks nothing.
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
  })

  it('sends only the contract keys, never is_favorite, kind or files', async () => {
    const user = userEvent.setup()
    addPrompt({ is_favorite: true })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), '!')
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(Object.keys(db.sent[0].payload).sort()).toEqual(['category_id', 'content', 'description', 'is_template', 'refs', 'tags', 'title', 'variables'])
    expect(db.row(ID)?.is_favorite).toBe(true)
  })

  it('Ctrl+S saves and stops the browser save dialog', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), ' 2')
    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.row(ID)?.title).toBe('SEO brief 2')
  })

  it('Ctrl+S on an invalid form shows the errors and sends nothing', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.clear(field('Title'))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', metaKey: true, bubbles: true, cancelable: true }))
    expect(await screen.findByText('Title is required')).toBeInTheDocument()
    expect(db.sent).toEqual([])
  })

  it('an unclassified save failure: toast, input kept, Save again works (E7)', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), ' edited')
    db.fail('save', { code: 'XX000', message: 'boom', details: '', hint: '' })
    await user.click(save())
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't save. Your changes are kept."))
    expect(field('Title')).toHaveValue('SEO brief edited')
    expect(save()).toBeEnabled()
    await user.click(save())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt saved'))
    expect(db.row(ID)?.title).toBe('SEO brief edited')
  })

  it('network lost during save: mapped message from errors.ts, input kept (E7)', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), ' edited')
    db.fail('save', networkError)
    await user.click(save())
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Can't reach Supabase. Check your connection and try again. Your changes are kept.",
      ),
    )
    expect(field('Title')).toHaveValue('SEO brief edited')
    expect(db.row(ID)?.title).toBe('SEO brief')
  })

  it('a create that fails keeps the form on /prompts/new (E7)', async () => {
    const user = userEvent.setup()
    const { where } = renderEditor()
    await screen.findByLabelText('Title')
    fireEvent.change(field('Title'), { target: { value: 'T' } })
    fireEvent.change(field('Content'), { target: { value: 'C' } })
    db.fail('create', networkError)
    await user.click(save())
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    expect(where()).toBe('/prompts/new')
    expect(field('Content')).toHaveValue('C')
    expect(db.rows).toHaveLength(0)
  })

  it('Save is disabled while it runs, so a double click sends one request', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), '!')
    const release = db.hold('save')
    await user.click(save())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled())
    await user.click(screen.getByRole('button', { name: 'Saving…' }))
    release()
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt saved'))
    expect(db.sent).toHaveLength(1)
  })

  it('two tabs: the later save wins and nothing crashes (E8)', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    // Another tab saved a different title after this one loaded.
    db.row(ID)!.title = 'From the other tab'
    await user.clear(field('Title'))
    await user.type(field('Title'), 'From this tab')
    await user.click(save())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt saved'))
    expect(db.row(ID)?.title).toBe('From this tab')
  })

  it('saving a prompt that was deleted elsewhere says so and keeps the input (E8)', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), '!')
    db.rows = []
    await user.click(save())
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith('This prompt no longer exists. Your changes are kept.'),
    )
    expect(field('Title')).toHaveValue('SEO brief!')
  })
})

describe('load states', () => {
  it('shows a skeleton while loading', async () => {
    addPrompt()
    const release = db.hold('get')
    renderEditor([`/prompts/${ID}`])
    expect(await screen.findByText('Loading prompt…')).toBeInTheDocument()
    release()
    await editHeading()
  })

  it('an unknown id is "Prompt not found" with a way back', async () => {
    renderEditor([`/prompts/${OTHER_ID}`])
    expect(await screen.findByRole('heading', { name: 'Prompt not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to prompts' })).toHaveAttribute('href', '/prompts')
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument()
  })

  it('a malformed id is not found without any request', async () => {
    renderEditor(['/prompts/not-a-uuid'])
    expect(await screen.findByRole('heading', { name: 'Prompt not found' })).toBeInTheDocument()
    expect(db.calls.filter((c) => c.startsWith('get'))).toEqual([])
  })

  it('a load error shows an Alert with Retry that reloads', async () => {
    const user = userEvent.setup()
    addPrompt()
    db.fail('get', networkError)
    renderEditor([`/prompts/${ID}`])
    expect(await screen.findByText("Couldn't load prompt")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await editHeading()
    expect(field('Title')).toHaveValue('SEO brief')
  })
})

describe('delete (PROM-AC12, AC13)', () => {
  it('Delete asks first, names the prompt, and Cancel keeps it', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Delete "SEO brief"?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(db.row(ID)).toBeDefined()
    expect(where()).toBe(`/prompts/${ID}`)
  })

  it('Confirm deletes it, shows the toast and returns to the list, even with unsaved edits', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), ' unsaved')
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete prompt' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
    expect(toastMock.success).toHaveBeenCalledWith('Prompt deleted')
    expect(db.row(ID)).toBeUndefined()
    expect(screen.queryByText('Discard unsaved changes?')).not.toBeInTheDocument()
  })

  it('the dialog of a template says its derived prompts are kept (AC13)', async () => {
    const user = userEvent.setup()
    addPrompt({ is_template: true })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/Prompts created from it are kept/)).toBeInTheDocument()
  })

  it('a failed delete closes the dialog with an error toast and the prompt stays', async () => {
    const user = userEvent.setup()
    addPrompt()
    db.fail('delete')
    const { where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete prompt' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete prompt. Try again."))
    expect(db.row(ID)).toBeDefined()
    expect(where()).toBe(`/prompts/${ID}`)
  })
  it('Esc, Cancel and a failed delete return focus to Delete', async () => {
    const user = userEvent.setup()
    addPrompt()
    db.fail('delete')
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    const opener = screen.getByRole('button', { name: 'Delete' })
    const open = async () => {
      opener.focus()
      await user.keyboard('{Enter}')
      return screen.findByRole('alertdialog')
    }
    const closed = async () => {
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
      await waitFor(() => expect(opener).toHaveFocus())
    }

    await open()
    await user.keyboard('{Escape}')
    await closed()

    await user.click(within(await open()).getByRole('button', { name: 'Cancel' }))
    await closed()

    await user.click(within(await open()).getByRole('button', { name: 'Delete prompt' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't delete prompt. Try again."))
    await closed()
  })
})

describe('unsaved-changes guard (FL3)', () => {
  it('Back with edits asks; Keep editing stays and keeps the edits', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), ' edited')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Discard unsaved changes?')).toBeInTheDocument()
    expect(within(dialog).getByText('Your edits will be lost.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(where()).toBe(`/prompts/${ID}`)
    expect(field('Title')).toHaveValue('SEO brief edited')
  })

  it('Discard leaves without saving', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), ' edited')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
    expect(db.row(ID)?.title).toBe('SEO brief')
    expect(db.sent).toEqual([])
  })

  it('Esc closes the dialog like Keep editing', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), '!')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await screen.findByRole('alertdialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(where()).toBe(`/prompts/${ID}`)
  })

  it('still guards edits made after a create (editor stays mounted)', async () => {
    const user = userEvent.setup()
    const { where } = renderEditor()
    await screen.findByLabelText('Title')
    fireEvent.change(field('Title'), { target: { value: 'T' } })
    fireEvent.change(field('Content'), { target: { value: 'C' } })
    await user.click(save())
    await waitFor(() => expect(where()).toMatch(UUID_PATH))
    await user.type(field('Title'), ' more')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })

  it('a clean editor leaves at once', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
  })

  it('Back returns to the list URL the user came from (PROM-D3)', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { where } = renderEditor([`/prompts?category=c1&q=seo`, `/prompts/${ID}`], 1)
    await editHeading()
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await waitFor(() => expect(where()).toBe('/prompts?category=c1&q=seo'))
  })

  it('warns the browser before the tab closes only while there are edits', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    const beforeUnload = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(beforeUnload()).toBe(false)
    await user.type(field('Title'), '!')
    expect(beforeUnload()).toBe(true)
  })
})

describe('copy (PROM-AC14, D18)', () => {
  it('copies the Content field as shown, even unsaved', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'saved text' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.clear(field('Content'))
    await user.type(field('Content'), 'typed text')
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied'))
    expect(await navigator.clipboard.readText()).toBe('typed text')
  })

  it('a denied clipboard shows an error toast', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    expect(toastMock.success).not.toHaveBeenCalledWith('Copied')
  })

  it('Copy is disabled while the body is empty', async () => {
    renderEditor()
    await screen.findByLabelText('Title')
    expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeDisabled()
  })
})

describe('Library references (LIB-AC13-AC18, AC32, E9, E10, E13)', () => {
  const TT = { plugin: 'technical-team' }
  const feature = { type: 'command', plugin: 'technical-team', name: 'feature' } as const
  const review = { type: 'skill', plugin: 'technical-team', name: 'review' } as const
  const github = { type: 'skill', plugin: '', name: 'github' } as const

  function seedLibrary() {
    db.addLibrary({ type: 'command', name: 'feature', description: 'Run a feature', ...TT })
    db.addLibrary({ type: 'skill', name: 'review', description: 'Review code', ...TT })
    db.addLibrary({ type: 'skill', name: 'sql-review', description: 'Review SQL' })
    db.addLibrary({ type: 'skill', name: 'github', description: 'GitHub server' })
  }

  /** Opens the picker, searches and presses Enter on the first match. */
  async function insert(user: ReturnType<typeof userEvent.setup>, query: string) {
    await user.click(screen.getByRole('button', { name: 'Insert from Library' }))
    await user.type(await screen.findByLabelText('Search Library items'), query)
    await user.keyboard('{Enter}')
  }
  const chips = () => screen.queryAllByRole('listitem').filter((li) => li.closest('ul[aria-label="Library references"]'))
  const area = () => field('Content') as HTMLTextAreaElement
  const MISSING_ONE = '1 referenced item is missing from the Library. The prompt text still names it.'

  beforeEach(seedLibrary)

  it('a prompt without references says how to add one', async () => {
    renderEditor()
    await screen.findByLabelText('Title')
    expect(screen.getByRole('heading', { name: 'Library references' })).toBeInTheDocument()
    expect(screen.getByText('No references. Use Insert from Library to add one.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Insert from Library' })).toBeInTheDocument()
  })

  it('inserts the command at the cursor, adds its chip, and returns focus to Content after it (AC13)', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'Run  now' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(area())
    area().setSelectionRange(4, 4)
    await insert(user, 'feature')

    await waitFor(() => expect(area()).toHaveValue('Run /technical-team:feature now'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Library references' })).getByText('/technical-team:feature')).toBeInTheDocument()
    await waitFor(() => expect(area()).toHaveFocus())
    expect(area().selectionStart).toBe('Run /technical-team:feature'.length)
    expect(screen.queryByText('No references. Use Insert from Library to add one.')).not.toBeInTheDocument()
  })

  it('Esc on Insert from Library returns focus to its button', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'keep' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    const opener = screen.getByRole('button', { name: 'Insert from Library' })
    const open = async () => {
      opener.focus()
      await user.keyboard('{Enter}')
      return screen.findByRole('dialog', { name: 'Insert from Library' })
    }
    const closed = async () => {
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      await waitFor(() => expect(opener).toHaveFocus())
    }

    await open()
    await user.keyboard('{Escape}')
    await closed()

    await user.click(within(await open()).getByRole('button', { name: 'Close' }))
    await closed()
  })

  it('picking a Library item still puts focus and caret in Content', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'Run  now' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    // A cancelled picker first: it must not change what a later pick does.
    await user.click(screen.getByRole('button', { name: 'Insert from Library' }))
    await user.keyboard('{Escape}')
    await user.click(area())
    area().setSelectionRange(4, 4)
    await insert(user, 'feature')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // The dialog's close handler runs on a timer after it unmounts: let it run before judging focus.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(area()).toHaveFocus()
    expect(area().selectionStart).toBe('Run /technical-team:feature'.length)
    expect(area().selectionEnd).toBe('Run /technical-team:feature'.length)

    // And a cancel after a pick returns to the button again.
    const opener = screen.getByRole('button', { name: 'Insert from Library' })
    await user.click(opener)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('replaces the selected text (AC13)', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'Run XXX now' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(area())
    area().setSelectionRange(4, 7)
    await insert(user, 'feature')
    await waitFor(() => expect(area()).toHaveValue('Run /technical-team:feature now'))
  })

  it.each([
    ['review code', 'Use the "review" skill from the "technical-team" plugin.', review],
    ['sql-review', 'Use the "sql-review" skill.', { type: 'skill', plugin: '', name: 'sql-review' }],
    ['github', 'Use the "github" skill.', github],
  ])('"%s" inserts the sentence form at the end when Content was never focused (AC14, AC15)', async (query, text, ref) => {
    const user = userEvent.setup()
    addPrompt({ content: 'Start ' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await insert(user, query)
    await waitFor(() => expect(area()).toHaveValue(`Start ${text}`))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.refs).toEqual([ref])
  })

  it('two items inserted, then Save: text and refs are stored together (AC16)', async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.type(await screen.findByLabelText('Title'), 'Pipeline')
    await user.type(area(), 'Plan: ')
    await insert(user, 'feature')
    await waitFor(() => expect(area()).toHaveValue('Plan: /technical-team:feature'))
    await insert(user, 'github')
    await waitFor(() => expect(area()).toHaveValue('Plan: /technical-team:featureUse the "github" skill.'))
    await user.click(save())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt created'))
    expect(db.sent[0].payload.refs).toEqual([feature, github])
    expect(db.rows[0].content).toBe('Plan: /technical-team:featureUse the "github" skill.')
    expect(db.rows[0].refs).toEqual([feature, github])
  })

  it('opening a stored prompt shows its refs as chips (AC16)', async () => {
    addPrompt({ content: 'Run /technical-team:feature', refs: [feature, github] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    const list = await screen.findByRole('list', { name: 'Library references' })
    expect(within(list).getByText('/technical-team:feature')).toBeInTheDocument()
    expect(within(list).getByText('github')).toBeInTheDocument()
    expect(chips()).toHaveLength(2)
  })

  it('the same item inserted twice is one chip, and the text is inserted both times', async () => {
    const user = userEvent.setup()
    addPrompt({ content: '' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await insert(user, 'github')
    await waitFor(() => expect(area()).toHaveValue('Use the "github" skill.'))
    await insert(user, 'github')
    await waitFor(() => expect(area().value.match(/github/g)).toHaveLength(2))
    expect(chips()).toHaveLength(1)
  })

  it('inserting makes the form dirty so leaving asks first', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'x' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await insert(user, 'github')
    await waitFor(() => expect(chips()).toHaveLength(1))
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(await screen.findByText('Discard unsaved changes?')).toBeInTheDocument()
  })

  it('removing a chip then Save drops the ref and leaves the text exactly as it was (AC18)', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'Run /technical-team:feature', refs: [feature, github] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(await screen.findByRole('button', { name: 'Remove reference "feature" (technical-team)' }))
    expect(area()).toHaveValue('Run /technical-team:feature')
    expect(chips()).toHaveLength(1)
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.refs).toEqual([github])
    expect(db.row(ID)?.content).toBe('Run /technical-team:feature')
  })

  it('editing the text never adds or removes a chip (AC18)', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'Run /technical-team:feature', refs: [feature] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.clear(area())
    await user.type(area(), 'something else /foo:bar')
    expect(chips()).toHaveLength(1)
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.refs).toEqual([feature])
  })

  it('a ref the Library no longer holds is a warned chip; Copy still copies everything and says so (AC17)', async () => {
    const user = userEvent.setup()
    addPrompt({
      content: 'Run /technical-team:feature and /gone:thing',
      refs: [feature, { type: 'command', plugin: 'gone', name: 'thing' }],
    })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    expect(await screen.findByText(MISSING_ONE)).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Library references' })
    expect(within(list).getAllByText('missing')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied. 1 referenced item is missing'))
    expect(await navigator.clipboard.readText()).toBe('Run /technical-team:feature and /gone:thing')
  })

  it('a ref with no matching item is missing; two are counted in the toast (AC17)', async () => {
    const user = userEvent.setup()
    db.library.splice(db.library.findIndex((r) => r.name === 'github'), 1)
    addPrompt({ content: 'x', refs: [github, { type: 'skill', plugin: '', name: 'removed' }, review] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    expect(await screen.findByText('2 referenced items are missing from the Library. The prompt text still names them.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied. 2 referenced items are missing'))
  })

  it('a missing chip that is kept is saved as it was (AC17)', async () => {
    const user = userEvent.setup()
    const gone = { type: 'skill', plugin: '', name: 'removed' } as const
    addPrompt({ content: 'Use the "removed" skill.', refs: [gone] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await screen.findByText(MISSING_ONE)
    await user.type(field('Title'), '!')
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.refs).toEqual([gone])
  })

  it('while the Library list loads there is no warning and Copy says plain "Copied" (AC32)', async () => {
    const user = userEvent.setup()
    const release = db.hold('library')
    addPrompt({ content: 'Use the "removed" skill.', refs: [{ type: 'skill', plugin: '', name: 'removed' }] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    expect(screen.getByText('removed')).toBeInTheDocument()
    expect(screen.queryByText('missing')).not.toBeInTheDocument()
    expect(screen.queryByText(/is missing from the Library/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied'))
    expect(await navigator.clipboard.readText()).toBe('Use the "removed" skill.')
    release()
    expect(await screen.findByText(MISSING_ONE)).toBeInTheDocument()
  })

  it('a Library that failed to load shows no warning; the editor still works (AC32, E13)', async () => {
    const user = userEvent.setup()
    db.fail('library')
    addPrompt({ content: 'Use the "removed" skill.', refs: [{ type: 'skill', plugin: '', name: 'removed' }] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await waitFor(() => expect(db.calls).toContain('library'))
    expect(screen.queryByText('missing')).not.toBeInTheDocument()
    await user.type(field('Title'), '!')
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied'))
    await user.click(save())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt saved'))
  })

  it('the picker shows an error when the Library fails; Escape leaves the editor untouched (E13)', async () => {
    const user = userEvent.setup()
    db.fail('library', networkError, 2) // the editor's own load, then the picker's retry on open
    addPrompt({ content: 'keep' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(screen.getByRole('button', { name: 'Insert from Library' }))
    expect(await screen.findByText("Couldn't reach the bridge")).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(area()).toHaveValue('keep')
    expect(chips()).toHaveLength(0)
  })

  it('an insert that would pass 100,000 characters inserts nothing and says why (E9)', async () => {
    const user = userEvent.setup()
    const body = 'a'.repeat(99_990)
    addPrompt({ content: body })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await insert(user, 'feature')
    expect(await screen.findByText("Can't insert. Use 100,000 characters or fewer.")).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(area()).toHaveValue(body)
    expect(chips()).toHaveLength(0)
  })

  it('an item the Library does not hold is not offered for insert (LMAN-AC23)', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'x' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(screen.getByRole('button', { name: 'Insert from Library' }))
    await user.type(await screen.findByLabelText('Search Library items'), 'old-skill')
    expect(await screen.findByText('No items match "old-skill"')).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /old-skill/ })).not.toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(area()).toHaveValue('x')
  })
})

describe('Library references on the scan (LLOCAL-AC4)', () => {
  const gone = { type: 'skill', plugin: '', name: 'removed' } as const
  const mcp = { type: 'mcp', plugin: '', name: 'playwright' } as const
  const scanWith = (extra: Partial<Parameters<typeof scanOfRows>[1]> = {}) =>
    vi.spyOn(bridge, 'scanLibrary').mockResolvedValue(scanOfRows([{ type: 'mcp', plugin: '', name: 'playwright' }], extra))

  it('chips show missing only after a complete scan; MCP can be inserted', async () => {
    const user = userEvent.setup()
    scanWith()
    addPrompt({ content: 'Use the "removed" skill.', refs: [gone] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    expect(await screen.findByText('1 referenced item is missing from the Library. The prompt text still names it.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Insert from Library' }))
    await user.type(await screen.findByLabelText('Search Library items'), 'playwright')
    await user.keyboard('{Enter}')
    const area = field('Content') as HTMLTextAreaElement
    await waitFor(() => expect(area).toHaveValue('Use the "removed" skill.Use the "playwright" MCP server.'))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.refs).toEqual([gone, mcp])
  })

  it.each([
    ['skipped', { skipped: [{ source: 'user_skills' as const, reason: 'unreadable' as const }] }],
    ['truncated', { truncated: true }],
  ])('a %s scan shows no missing chip and a plain Copied toast', async (_name, extra) => {
    const user = userEvent.setup()
    const spy = scanWith(extra)
    addPrompt({ content: 'Use the "removed" skill.', refs: [gone] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await waitFor(() => expect(spy).toHaveBeenCalled())
    await screen.findByText('removed')
    expect(screen.queryByText('missing')).not.toBeInTheDocument()
    expect(screen.queryByText(/is missing from the Library/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Copied'))
  })

  it('hosted build: no Insert from Library, a hint instead, never missing', async () => {
    vi.stubGlobal('__BRIDGE_ENABLED__', false)
    try {
      addPrompt({ content: 'x', refs: [gone] })
      renderEditor([`/prompts/${ID}`])
      await editHeading()
      expect(screen.queryByRole('button', { name: 'Insert from Library' })).not.toBeInTheDocument()
      expect(screen.getByText('Insert from Library works in the app on your machine.')).toBeInTheDocument()
      expect(screen.queryByText('missing')).not.toBeInTheDocument()
    } finally {
      vi.stubGlobal('__BRIDGE_ENABLED__', true)
    }
  })
})

describe('keyboard and labels (PROM-AC49)', () => {
  it('every control has a visible name, and the form fields are reached in reading order', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    const order: string[] = []
    for (let i = 0; i < 10; i++) {
      await user.tab()
      const el = document.activeElement as HTMLElement
      order.push(el.getAttribute('aria-label') ?? el.textContent ?? el.id)
    }
    expect(order.slice(0, 4)).toEqual(['Back', 'Copy "SEO brief"', 'Delete', 'Save prompt'])
    for (const name of ['Title', 'Description', 'Category', 'Content']) expect(screen.getAllByLabelText(name).length).toBeGreaterThan(0)
    expect(screen.getByRole('switch', { name: 'Use as template' })).toBeInTheDocument()
  })

  it('the discard dialog traps focus inside', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), '!')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.tab()
    await user.tab()
    await user.tab()
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
  })
})

describe('Tags field (UIMF-AC1)', () => {
  const tagsBox = () => screen.getByRole('combobox', { name: 'Tags' })

  it('a new prompt starts with no tags and saves the ones typed, in the order given', async () => {
    const user = userEvent.setup()
    const { where } = renderEditor()
    await user.type(await screen.findByLabelText('Title'), 'T')
    await user.type(field('Content'), 'body')
    expect(tagsBox()).toHaveAttribute('placeholder', 'Add a tag')
    await user.type(tagsBox(), 'Frontend{Enter}debug,')
    await user.click(save())
    await waitFor(() => expect(where()).toMatch(UUID_PATH))
    expect(db.sent[0].payload.tags).toEqual(['frontend', 'debug'])
    expect(db.rows[0].tags).toEqual(['frontend', 'debug'])
  })

  it('Enter in the field adds a tag and does not save the prompt', async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.type(await screen.findByLabelText('Title'), 'T')
    await user.type(field('Content'), 'body')
    await user.type(tagsBox(), 'debug{Enter}')
    expect(db.sent).toEqual([])
  })

  it('an existing prompt shows its tags; removing one and saving sends the rest', async () => {
    const user = userEvent.setup()
    addPrompt({ tags: ['debug', 'test'] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    expect(screen.getByRole('button', { name: 'Remove tag debug' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove tag test' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove tag debug' }))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.tags).toEqual(['test'])
    expect(db.row(ID)?.tags).toEqual(['test'])
  })

  it('a tag change is an unsaved change: leaving asks first', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(tagsBox(), 'debug{Enter}')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(await screen.findByText('Discard unsaved changes?')).toBeInTheDocument()
  })

  it('the database refusing the tags (23514) shows the tags toast and keeps the form', async () => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(tagsBox(), 'debug{Enter}')
    db.fail('save', { code: '23514', message: 'prompt_tags_valid', details: '', hint: '' })
    await user.click(save())
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Couldn't save the tags. Check them and try again."))
    expect(screen.getByRole('button', { name: 'Remove tag debug' })).toBeInTheDocument()
  })

  it('a typed tag without Enter is saved (FL1a)', async () => {
    const user = userEvent.setup()
    const { where } = renderEditor()
    await user.type(await screen.findByLabelText('Title'), 'T')
    await user.type(field('Content'), 'body')
    await user.type(tagsBox(), 'debug')
    await user.click(save())
    await waitFor(() => expect(where()).toMatch(UUID_PATH))
    expect(db.sent[0].payload.tags).toEqual(['debug'])
  })

  it('Ctrl+S commits pending text too', async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.type(await screen.findByLabelText('Title'), 'T')
    await user.type(field('Content'), 'body')
    await user.type(tagsBox(), 'debug')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }))
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.tags).toEqual(['debug'])
  })

  it('a duplicate pending tag is dropped and the save goes on', async () => {
    const user = userEvent.setup()
    addPrompt({ tags: ['debug'] })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(tagsBox(), 'debug')
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.tags).toEqual(['debug'])
  })

  it('an invalid pending tag blocks save and focuses the field (FL1a)', async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.type(await screen.findByLabelText('Title'), 'T')
    await user.type(field('Content'), 'body')
    await user.click(tagsBox())
    await user.paste('a'.repeat(33))
    await user.click(save())
    expect(await screen.findByText('Use 32 characters or fewer for a tag.')).toBeInTheDocument()
    expect(db.sent).toEqual([])
    expect(tagsBox()).toHaveFocus()
    expect(tagsBox()).toHaveValue('a'.repeat(33))
  })

  it('pending text makes the form dirty: leaving asks first', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByLabelText('Title')
    await user.type(tagsBox(), 'deb')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(await screen.findByText('Discard unsaved changes?')).toBeInTheDocument()
  })
})

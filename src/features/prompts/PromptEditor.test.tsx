import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb, type PromptRow } from './fakePromptsDb'
import { PromptEditorPage } from './PromptEditorPage'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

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
/** The loaded editor: the skeleton shares the H1, so wait for a form field. */
const editHeading = () => screen.findByLabelText('Title')

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
})

describe('editor focus (I97)', () => {
  const area = () => field('Content') as HTMLTextAreaElement
  // Radix runs onCloseAutoFocus on a 0 ms timer, queued when the dialog closes: a later 0 ms timer always fires after it.
  const afterCloseAutoFocus = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

  it.each(['Esc', 'Keep editing'])('%s on Discard returns focus to the link that was used', async (how) => {
    const user = userEvent.setup()
    addPrompt()
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), '!')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    const dialog = await screen.findByRole('alertdialog')
    if (how === 'Esc') await user.keyboard('{Escape}')
    else await user.click(within(dialog).getByRole('button', { name: how }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await afterCloseAutoFocus()
    expect(screen.getByRole('link', { name: 'Back' })).toHaveFocus()
  })

  it('browser Back, then Esc: focus and caret return to the field being typed in', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { router } = renderEditor(['/prompts', `/prompts/${ID}`], 1)
    await editHeading()
    await user.type(area(), '!')
    area().setSelectionRange(3, 3)
    await act(() => router.navigate(-1))
    await screen.findByRole('alertdialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await afterCloseAutoFocus()
    expect(area()).toHaveFocus()
    expect(area().selectionStart).toBe(3)
  })

  it('Discard does not pull focus back to a link outside the page', async () => {
    const user = userEvent.setup()
    addPrompt()
    const { router, where } = renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.type(field('Title'), '!')
    const outside = document.body.appendChild(document.createElement('button'))
    outside.focus()
    await act(() => router.navigate('/prompts'))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
    await afterCloseAutoFocus()
    expect(outside).not.toHaveFocus()
    outside.remove()
  })

  async function insertSame(user: ReturnType<typeof userEvent.setup>) {
    db.addLibrary({ type: 'command', name: 'feature', description: 'Run a feature', plugin: 'technical-team' })
    addPrompt({ content: 'Run /technical-team:feature now' })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(area())
    area().setSelectionRange(4, 27)
    await user.click(screen.getByRole('button', { name: 'Insert from Library' }))
    await user.type(await screen.findByLabelText('Search Library items'), 'feature')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await afterCloseAutoFocus()
    expect(area()).toHaveValue('Run /technical-team:feature now')
  }

  it('a Library item equal to the selection leaves the caret after it', async () => {
    await insertSame(userEvent.setup())
    expect(area()).toHaveFocus()
    expect([area().selectionStart, area().selectionEnd]).toEqual([27, 27])
  })

  it('and the next keystroke elsewhere does not move the caret', async () => {
    const user = userEvent.setup()
    await insertSame(user)
    await user.click(area())
    area().setSelectionRange(0, 0)
    await user.keyboard('ab')
    expect(area()).toHaveValue('abRun /technical-team:feature now')
  })

  it('quick-add of a variable equal to the selection leaves the caret after it', async () => {
    const user = userEvent.setup()
    addPrompt({ content: 'On {{topic}} now', is_template: true })
    renderEditor([`/prompts/${ID}`])
    await editHeading()
    await user.click(area())
    area().setSelectionRange(3, 12)
    await user.click(screen.getByRole('button', { name: 'Add variable' }))
    await user.keyboard('topic{Enter}')
    await afterCloseAutoFocus()
    expect(area()).toHaveValue('On {{topic}} now')
    expect(area()).toHaveFocus()
    expect(area().selectionStart).toBe(12)
  })
})

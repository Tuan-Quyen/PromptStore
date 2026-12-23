import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'
import { PromptListPage } from './PromptListPage'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const DENIED = "Couldn't copy. Allow clipboard access and try again."
let db: FakePromptsDb

function renderList() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/prompts', element: <div id="main-content"><PromptListPage /></div> },
      { path: '/prompts/:id', element: <p>editor</p> },
    ],
    { initialEntries: ['/prompts'] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

/** The card's whole-surface button, named by the title. */
const activator = async (title: string) => (await screen.findByRole('heading', { level: 2, name: title })).querySelector('button')!
const dialog = () => screen.findByRole('dialog')
const field = (name: string) => screen.getByRole('textbox', { name })

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
})

describe('card click opens the detail dialog and copies nothing (UISET-AC3, was PQU-AC1)', () => {
  it('opens the detail with the full content, writes nothing, does not navigate', async () => {
    const user = userEvent.setup()
    const content = 'Full stored content\nsecond line'
    await navigator.clipboard.writeText('before')
    db.add({ id: 'a', title: 'Plain', content })
    const router = renderList()
    await user.click(await activator('Plain'))
    const d = await dialog()
    expect(d.querySelector('pre')?.textContent).toBe(content)
    expect(await navigator.clipboard.readText()).toBe('before')
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe('/prompts')
  })

  it('its Copy button copies the full content, toasts, closes and returns focus to the card', async () => {
    const user = userEvent.setup()
    const content = 'Full stored content\nsecond line'
    db.add({ id: 'a', title: 'Plain', content })
    renderList()
    const button = await activator('Plain')
    await user.click(button)
    await user.click(within(await dialog()).getByRole('button', { name: 'Copy "Plain"' }))
    expect(await navigator.clipboard.readText()).toBe(content)
    expect(toastMock.success).toHaveBeenCalledWith('Copied')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(button).toHaveFocus()
  })

  it('a template with no variable opens the detail with Copy only', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Empty tpl', content: 'No variables {{ 1bad }} here', is_template: true })
    renderList()
    await user.click(await activator('Empty tpl'))
    const d = await dialog()
    expect(within(d).queryByRole('button', { name: 'Fill and copy' })).not.toBeInTheDocument()
    await user.click(within(d).getByRole('button', { name: 'Copy "Empty tpl"' }))
    expect(await navigator.clipboard.readText()).toBe('No variables {{ 1bad }} here')
  })

  it('a non-template prompt that contains {{x}} still copies as is', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Raw', content: 'Keep {{x}}', is_template: false })
    renderList()
    await user.click(await activator('Raw'))
    await user.click(within(await dialog()).getByRole('button', { name: 'Copy "Raw"' }))
    expect(await navigator.clipboard.readText()).toBe('Keep {{x}}')
  })

  it('the toast names missing Library references and the text is still full', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Has gone', content: 'full text', refs: [{ type: 'skill', plugin: '', name: 'removed' }] })
    renderList()
    const c = within((await activator('Has gone')).closest('[data-slot="card"]') as HTMLElement)
    await c.findByText('1 missing')
    await user.click(await activator('Has gone'))
    await user.click(within(await dialog()).getByRole('button', { name: 'Copy "Has gone"' }))
    expect(await navigator.clipboard.readText()).toBe('full text')
    expect(toastMock.success).toHaveBeenCalledWith('Copied. 1 referenced item is missing')
  })

  it('a denied clipboard shows the error toast and the dialog stays open (PQU-E1)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Plain' })
    renderList()
    await user.click(await activator('Plain'))
    const d = await dialog()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
    await user.click(within(d).getByRole('button', { name: 'Copy "Plain"' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(DENIED))
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('the card button announces a dialog and carries no hover hint', async () => {
    db.add({ id: 'a', title: 'Plain' })
    db.add({ id: 'b', title: 'Tpl', content: 'Hi {{name}}', is_template: true, updated_at: '2026-01-01T00:00:00+00:00' })
    renderList()
    for (const title of ['Plain', 'Tpl']) {
      const button = await activator(title)
      expect(button).toHaveAttribute('aria-haspopup', 'dialog')
      expect(button).not.toHaveAttribute('aria-describedby')
    }
    expect(screen.queryByText(/Click to/)).not.toBeInTheDocument()
  })
})

describe('keyboard and the buttons above the card (PQU-AC5)', () => {
  it('Enter and Space on the focused card open the detail and copy nothing', async () => {
    const user = userEvent.setup()
    await navigator.clipboard.writeText('before')
    db.add({ id: 'a', title: 'Plain', content: 'one' })
    renderList()
    const button = await activator('Plain')
    button.focus()
    await user.keyboard('{Enter}')
    expect(await dialog()).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(button).toHaveFocus()
    await user.keyboard(' ')
    expect(await dialog()).toBeInTheDocument()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(await navigator.clipboard.readText()).toBe('before')
  })

  it('Enter on a template card opens the detail, not the quick-use form', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Tpl', content: 'Hi {{name}}', is_template: true })
    renderList()
    ;(await activator('Tpl')).focus()
    await user.keyboard('{Enter}')
    const d = await dialog()
    expect(within(d).getByRole('button', { name: 'Fill and copy' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'name' })).not.toBeInTheDocument()
  })

  it('Copy icon, star and More do not also trigger the card action', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Tpl', content: 'Hi {{name}}', is_template: true })
    renderList()
    await activator('Tpl')
    await user.click(screen.getByRole('button', { name: 'Add "Tpl" to favorites' }))
    await user.click(screen.getByRole('button', { name: 'More actions for "Tpl"' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // The small Copy icon copies the stored content (with the placeholder), one toast, no dialog.
    await user.click(screen.getByRole('button', { name: 'Copy "Tpl"' }))
    expect(await navigator.clipboard.readText()).toBe('Hi {{name}}')
    expect(toastMock.success).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('More > Edit goes to the editor; no Use template item (PTE-AC25)', async () => {
    const user = userEvent.setup()
    db.add({ id: 'a', title: 'Tpl', content: 'Hi {{name}}', is_template: true })
    const router = renderList()
    await activator('Tpl')
    await user.click(screen.getByRole('button', { name: 'More actions for "Tpl"' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/prompts/a'))
    await router.navigate('/prompts')
    await activator('Tpl')
    await user.click(screen.getByRole('button', { name: 'More actions for "Tpl"' }))
    expect(screen.queryByRole('menuitem', { name: 'Use template' })).not.toBeInTheDocument()
  })
})

describe('template: dialog (PQU-AC2..AC4, E1, E2)', () => {
  const open = async (user: ReturnType<typeof userEvent.setup>, content = 'Hi {{name}}') => {
    db.add({ id: 'a', title: 'Greeting', content, is_template: true })
    const router = renderList()
    const button = await activator('Greeting')
    await user.click(button)
    await user.click(within(await dialog()).getByRole('button', { name: 'Fill and copy' }))
    await screen.findByText('Fill in the variables, then copy the result.')
    return { router, button, d: await dialog() }
  }

  it('opens with a field per variable, live preview, Copy and Cancel; focus is in the first field (AC2)', async () => {
    const user = userEvent.setup()
    const { d } = await open(user, 'Hi {{name}}, from {{city|Hue}}')
    expect(within(d).getByText('Greeting')).toBeInTheDocument()
    expect(within(d).getByText('Fill in the variables, then copy the result.')).toBeInTheDocument()
    expect(field('name')).toHaveFocus()
    expect(field('city')).toHaveValue('Hue')
    expect(within(d).getByTestId('builder-preview')).toHaveTextContent('Hi {{name}}, from Hue')
    await user.type(field('name'), 'Ann')
    expect(within(d).getByTestId('builder-preview')).toHaveTextContent('Hi Ann, from Hue')
    expect(within(d).getByRole('button', { name: 'Copy "Greeting"' })).toBeEnabled()
    expect(within(d).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(within(d).queryByRole('link', { name: 'Open in Builder' })).not.toBeInTheDocument()
  })

  it('Copy puts the rendered text on the clipboard, toasts, closes and returns focus to the card (AC3)', async () => {
    const user = userEvent.setup()
    const { button, router } = await open(user)
    await user.type(field('name'), 'Ann')
    await user.click(screen.getByRole('button', { name: 'Copy "Greeting"' }))
    expect(await navigator.clipboard.readText()).toBe('Hi Ann')
    expect(toastMock.success).toHaveBeenCalledWith('Copied')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(button).toHaveFocus()
    expect(router.state.location.pathname).toBe('/prompts')
  })

  it('Cancel closes, leaves the clipboard alone and returns focus to the card (AC4)', async () => {
    const user = userEvent.setup()
    await navigator.clipboard.writeText('before')
    const { button } = await open(user)
    await user.type(field('name'), 'Ann')
    await user.click(within(await dialog()).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await navigator.clipboard.readText()).toBe('before')
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(button).toHaveFocus()
  })

  it('Esc closes, leaves the clipboard alone and returns focus to the card (AC4)', async () => {
    const user = userEvent.setup()
    await navigator.clipboard.writeText('before')
    const { button } = await open(user)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await navigator.clipboard.readText()).toBe('before')
    expect(button).toHaveFocus()
  })

  it('values do not survive closing: the next open starts empty', async () => {
    const user = userEvent.setup()
    await open(user)
    await user.type(field('name'), 'Ann')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(await activator('Greeting'))
    await user.click(within(await dialog()).getByRole('button', { name: 'Fill and copy' }))
    await screen.findByText('Fill in the variables, then copy the result.')
    expect(await dialog()).toBeInTheDocument()
    expect(field('name')).toHaveValue('')
  })

  it('a denied clipboard keeps the dialog open with the values, error toast, no close (E1)', async () => {
    const user = userEvent.setup()
    await open(user)
    await user.type(field('name'), 'Ann')
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
    const copy = screen.getByRole('button', { name: 'Copy "Greeting"' })
    await user.click(copy)
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(DENIED))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(field('name')).toHaveValue('Ann')
    expect(toastMock.success).not.toHaveBeenCalled()
    // Retry works.
    await user.click(copy)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await navigator.clipboard.readText()).toBe('Hi Ann')
  })

  it('an unfilled variable warns in the preview but Copy still works and copies the placeholder (E2)', async () => {
    const user = userEvent.setup()
    const { d } = await open(user)
    expect(within(d).getByRole('status')).toHaveTextContent(/name/)
    const copy = within(d).getByRole('button', { name: 'Copy "Greeting"' })
    expect(copy).toBeEnabled()
    await user.click(copy)
    expect(await navigator.clipboard.readText()).toBe('Hi {{name}}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('Copy is disabled when the rendered text is blank (E2)', async () => {
    const user = userEvent.setup()
    const { d } = await open(user, '{{name|}}')
    expect(within(d).getByRole('button', { name: 'Copy "Greeting"' })).toBeDisabled()
    await user.type(field('name'), 'x')
    expect(within(d).getByRole('button', { name: 'Copy "Greeting"' })).toBeEnabled()
  })

  it('a disabled Copy shows its reason and exposes it as the button\'s accessible description', async () => {
    const user = userEvent.setup()
    const { d } = await open(user, '{{name|}}')
    const reason = 'Nothing to copy: the result is empty.'
    const copy = within(d).getByRole('button', { name: 'Copy "Greeting"' })
    expect(copy).toBeDisabled()
    expect(copy).toHaveAccessibleDescription(reason)
    const region = within(d).getByText(reason)
    expect(region).toHaveAttribute('aria-live', 'polite')
    await user.type(field('name'), 'x')
    expect(copy).toBeEnabled()
    expect(copy).not.toHaveAccessibleDescription()
    expect(within(d).queryByText(reason)).not.toBeInTheDocument()
    // The live region stays mounted, so the reason is announced when Copy becomes disabled again.
    expect(region).toBeInTheDocument()
    await user.clear(field('name'))
    expect(region).toHaveTextContent(reason)
  })

  it('the Copy toast names missing Library references', async () => {
    const user = userEvent.setup()
    db.add({
      id: 'a',
      title: 'Greeting',
      content: 'Hi {{name}}',
      is_template: true,
      refs: [{ type: 'skill', plugin: '', name: 'removed' }],
    })
    renderList()
    const c = within((await activator('Greeting')).closest('[data-slot="card"]') as HTMLElement)
    await c.findByText('1 missing')
    await user.click(await activator('Greeting'))
    await user.click(within(await dialog()).getByRole('button', { name: 'Fill and copy' }))
    await screen.findByText('Fill in the variables, then copy the result.')
    await user.type(field('name'), 'Ann')
    await user.click(screen.getByRole('button', { name: 'Copy "Greeting"' }))
    expect(toastMock.success).toHaveBeenCalledWith('Copied. 1 referenced item is missing')
  })
})

describe('template: hint and e.g. placeholder (PTE-AC19..AC23)', () => {
  const open = async (
    user: ReturnType<typeof userEvent.setup>,
    content: string,
    variables: Record<string, unknown>,
  ) => {
    db.add({ id: 'a', title: 'Greeting', content, is_template: true, variables } as Parameters<typeof db.add>[0])
    renderList()
    await user.click(await activator('Greeting'))
    await user.click(within(await dialog()).getByRole('button', { name: 'Fill and copy' }))
    await screen.findByText('Fill in the variables, then copy the result.')
    return dialog()
  }

  it('shows the hint under the label and the e.g. placeholder while empty (AC19)', async () => {
    const user = userEvent.setup()
    await open(user, 'From {{city}}', { city: { hint: 'City the guest lives in', example: 'Da Nang' } })
    expect(field('city')).toHaveAttribute('placeholder', 'e.g. Da Nang')
    expect(field('city')).toHaveAccessibleDescription('City the guest lives in')
    expect(screen.getByText('City the guest lives in')).toBeInTheDocument()
  })

  it('typing hides the placeholder and Copy never contains the Example (AC20)', async () => {
    const user = userEvent.setup()
    await open(user, 'From {{city}}', { city: { hint: 'City', example: 'Da Nang' } })
    await user.type(field('city'), 'Hue')
    expect(field('city')).toHaveValue('Hue')
    expect(within(screen.getByTestId('builder-preview')).queryByText(/Da Nang/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy "Greeting"' }))
    expect(await navigator.clipboard.readText()).toBe('From Hue')
  })

  it('an empty field with an Example copies the placeholder text, never the Example (AC20)', async () => {
    const user = userEvent.setup()
    await open(user, 'From {{city}}', { city: { hint: '', example: 'Da Nang' } })
    await user.click(screen.getByRole('button', { name: 'Copy "Greeting"' }))
    expect(await navigator.clipboard.readText()).toBe('From {{city}}')
  })

  it('only a hint, or only an example, shows just that part (AC21)', async () => {
    const user = userEvent.setup()
    await open(user, '{{a}} {{b}}', { a: { hint: 'Only hint', example: '' }, b: { hint: '', example: 'only ex' } })
    expect(field('a')).not.toHaveAttribute('placeholder')
    expect(field('a')).toHaveAccessibleDescription('Only hint')
    expect(field('b')).toHaveAttribute('placeholder', 'e.g. only ex')
    expect(field('b')).not.toHaveAccessibleDescription()
  })

  it('with a default: prefilled, clearing shows the placeholder, the hint stays (AC22)', async () => {
    const user = userEvent.setup()
    await open(user, 'Tone {{tone|formal}}', { tone: { hint: 'How to sound', example: 'casual' } })
    expect(field('tone')).toHaveValue('formal')
    expect(screen.getByText('How to sound')).toBeInTheDocument()
    expect(field('tone')).toHaveAccessibleDescription('How to sound Default: formal')
    await user.clear(field('tone'))
    expect(field('tone')).toHaveValue('')
    expect(field('tone')).toHaveAttribute('placeholder', 'e.g. casual')
    expect(screen.getByText('How to sound')).toBeInTheDocument()
  })

  it('a variable with no metadata looks as before (AC23)', async () => {
    const user = userEvent.setup()
    await open(user, 'Hi {{name}}', {})
    expect(field('name')).not.toHaveAttribute('placeholder')
    expect(field('name')).not.toHaveAttribute('aria-describedby')
  })

  it('ignores unusable stored metadata (E9)', async () => {
    const user = userEvent.setup()
    await open(user, 'Hi {{name}}', { name: { hint: 5, example: null }, gone: { hint: 'x', example: 'y' } })
    expect(field('name')).not.toHaveAttribute('placeholder')
    expect(field('name')).not.toHaveAttribute('aria-describedby')
  })
})

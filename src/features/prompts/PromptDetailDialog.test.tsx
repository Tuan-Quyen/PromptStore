import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PromptListItem } from './api'
import { PromptDetailDialog } from './PromptDetailDialog'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const DENIED = "Couldn't copy. Allow clipboard access and try again."

const base = {
  id: 'p1',
  title: 'SEO brief',
  description: null,
  content: 'Write a brief.\nSecond line.',
  is_template: false,
  is_favorite: false,
  category_id: null,
  variables: {},
  refs: [],
} as unknown as PromptListItem

function setup(overrides: Partial<PromptListItem> = {}, props: Partial<Parameters<typeof PromptDetailDialog>[0]> = {}) {
  const handlers = {
    onOpenChange: vi.fn(),
    onToggleFavorite: vi.fn(),
    onDelete: vi.fn(),
    onFillAndCopy: vi.fn(),
    onCloseAutoFocus: vi.fn(),
  }
  const prompt = { ...base, ...overrides }
  render(
    <MemoryRouter>
      <PromptDetailDialog prompt={prompt} missing={0} {...handlers} {...props} />
    </MemoryRouter>,
  )
  return { prompt, ...handlers, user: userEvent.setup() }
}

beforeEach(() => {
  toastMock.error.mockReset()
  toastMock.success.mockReset()
})

describe('PromptDetailDialog content', () => {
  it('shows title, description, category, Template badge, variable count and the full content', () => {
    const content = `Hi {{name}} from {{city}}\n${'x'.repeat(5000)}`
    setup(
      { description: 'Greets a guest', content, is_template: true },
      { categoryName: 'Sales' },
    )
    const d = screen.getByRole('dialog', { name: 'SEO brief' })
    expect(within(d).getByText('Greets a guest')).toBeInTheDocument()
    expect(within(d).getByText('Sales')).toBeInTheDocument()
    expect(within(d).getByText('Template')).toBeInTheDocument()
    expect(within(d).getByText('2 variables')).toBeInTheDocument()
    expect(d).toHaveTextContent('x'.repeat(5000))
  })

  it('omits an empty description and category; the dialog keeps an accessible description', () => {
    setup()
    const d = screen.getByRole('dialog', { name: 'SEO brief' })
    expect(d).toHaveAccessibleDescription('Prompt details')
    expect(within(d).queryByText('Template')).not.toBeInTheDocument()
    expect(within(d).queryByText(/variable/)).not.toBeInTheDocument()
  })

  it('warns about missing Library references above the content', () => {
    setup({}, { missing: 2 })
    const alert = within(screen.getByRole('dialog')).getByRole('alert')
    expect(alert).toHaveTextContent('2 Library references not found')
    expect(alert).toHaveTextContent('Copy still copies the full text.')
  })

  it('shows no warning when nothing is missing', () => {
    setup()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('PromptDetailDialog actions', () => {
  it('opening writes nothing to the clipboard', async () => {
    await navigator.clipboard.writeText('before')
    setup()
    expect(await navigator.clipboard.readText()).toBe('before')
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it('Copy puts the full content on the clipboard, toasts and closes', async () => {
    const { user, onOpenChange } = setup({}, { missing: 1 })
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    expect(await navigator.clipboard.readText()).toBe('Write a brief.\nSecond line.')
    expect(toastMock.success).toHaveBeenCalledWith('Copied. 1 referenced item is missing')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('a denied clipboard toasts the error and keeps the dialog open', async () => {
    const { user, onOpenChange } = setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(DENIED))
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('Close leaves the clipboard alone', async () => {
    await navigator.clipboard.writeText('before')
    const { user, onOpenChange } = setup()
    const d = screen.getByRole('dialog')
    await user.click(within(d).getAllByRole('button', { name: 'Close' })[0])
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(await navigator.clipboard.readText()).toBe('before')
  })

  it('a plain prompt has no Fill and copy and focuses Copy', async () => {
    setup()
    expect(screen.queryByRole('button', { name: 'Fill and copy' })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy "SEO brief"' })).toHaveFocus())
  })

  it('a template with no variable behaves like a plain prompt', () => {
    setup({ is_template: true, content: 'No {{ 1bad }} here' })
    expect(screen.queryByRole('button', { name: 'Fill and copy' })).not.toBeInTheDocument()
    expect(screen.queryByText(/variable/)).not.toBeInTheDocument()
  })

  it('a template with variables focuses Fill and copy; Copy copies the raw template', async () => {
    const { user, onFillAndCopy, onOpenChange } = setup({ is_template: true, content: 'Hi {{name}}' })
    const fill = screen.getByRole('button', { name: 'Fill and copy' })
    await waitFor(() => expect(fill).toHaveFocus())
    await user.click(screen.getByRole('button', { name: 'Copy "SEO brief"' }))
    expect(await navigator.clipboard.readText()).toBe('Hi {{name}}')
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onFillAndCopy).not.toHaveBeenCalled()
  })

  it('Fill and copy hands over to the quick-use form without copying', async () => {
    await navigator.clipboard.writeText('before')
    const { user, onFillAndCopy } = setup({ is_template: true, content: 'Hi {{name}}' })
    await user.click(screen.getByRole('button', { name: 'Fill and copy' }))
    expect(onFillAndCopy).toHaveBeenCalledTimes(1)
    expect(await navigator.clipboard.readText()).toBe('before')
  })

  it('the heart toggles the favourite and the dialog stays open', async () => {
    const { user, onToggleFavorite, onOpenChange, prompt } = setup()
    await user.click(screen.getByRole('button', { name: 'Add "SEO brief" to favorites' }))
    expect(onToggleFavorite).toHaveBeenCalledWith(prompt, true)
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('shows the favourite state from the prompt', () => {
    setup({ is_favorite: true })
    expect(screen.getByRole('button', { name: 'Remove "SEO brief" from favorites' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Edit links to the editor', () => {
    setup()
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/prompts/p1')
  })

  it('Delete asks the parent to delete this prompt', async () => {
    const { user, onDelete, prompt } = setup()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledWith(prompt)
  })
})

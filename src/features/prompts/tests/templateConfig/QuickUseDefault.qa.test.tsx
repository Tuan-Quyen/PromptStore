import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from '../../fakePromptsDb'
import { PromptListPage } from '../../PromptListPage'

// QA gap fill: PTE-AC16 end to end (default prefilled in the dialog, Copy renders it untouched) and PTE-AC24 (variables = {}).
// Patched data at the `supabase.from` boundary (the table fake).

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

async function openCard(title: string) {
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
  const user = userEvent.setup()
  await user.click((await screen.findByRole('heading', { level: 2, name: title })).querySelector('button')!)
  // The card opens the detail first; a template with variables continues with Fill and copy (UISET-AC3).
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Fill and copy' }))
  await screen.findByText('Fill in the variables, then copy the result.')
  return user
}

describe('quick-use default and empty metadata (PTE-AC16, AC24)', () => {
  it('prefills {{tone|formal}} and Copy renders formal without typing (AC16)', async () => {
    db.add({ id: 'a', title: 'Voice', content: 'Tone: {{tone|formal}}', is_template: true })
    const user = await openCard('Voice')
    expect(screen.getByRole('textbox', { name: 'tone' })).toHaveValue('formal')
    await user.click(screen.getByRole('button', { name: 'Copy "Voice"' }))
    expect(await navigator.clipboard.readText()).toBe('Tone: formal')
  })

  it('variables = {} opens without error and shows no hint line or e.g. placeholder (AC24, AC23)', async () => {
    db.add({ id: 'a', title: 'Voice', content: 'Hi {{name}}', is_template: true, variables: {} } as Parameters<typeof db.add>[0])
    await openCard('Voice')
    const f = screen.getByRole('textbox', { name: 'name' })
    expect(f).not.toHaveAttribute('placeholder', expect.stringMatching(/^e\.g\./))
    expect(f).toHaveAccessibleDescription('')
  })
})

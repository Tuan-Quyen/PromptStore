import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Dictionary } from '@shared/dictionary'
import { loadDictionary } from './api'
import { DictionaryPage } from './DictionaryPage'

// QA (DICT gate): the real app mounts the page under a data router (RouterProvider), which applies URL updates in a transition.
vi.mock('./api', () => ({ loadDictionary: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }))

const DICT: Dictionary = {
  domains: [
    {
      slug: 'core-technical',
      name: 'Core technical',
      group: 'Technical',
      core: [],
      sections: [{ name: 'Asynchronous', keywords: [{ keyword: 'Coroutine', meaning: 'Hàm tạm dừng.', note: 'Nhẹ.' }] }],
    },
  ],
}

describe('Dictionary search typing (QA)', () => {
  it('keeps every character typed in quick succession', async () => {
    vi.mocked(loadDictionary).mockResolvedValue(DICT)
    const router = createMemoryRouter([{ path: '/dictionary', element: <DictionaryPage /> }], { initialEntries: ['/dictionary'] })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    const box = await screen.findByRole('searchbox', { name: 'Search keywords' })
    await userEvent.setup({ delay: 0 }).type(box, 'coroutine')
    await new Promise((r) => setTimeout(r, 300))
    expect((box as HTMLInputElement).value).toBe('coroutine')
    expect(router.state.location.search).toBe('?q=coroutine')
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InboxDraft } from '@shared/inbox'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { useTagSuggestions, useViewTags } from '@/features/prompts/hooks'
import * as bridge from '@/lib/bridge'
import { useSaveDraft } from './hooks'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

let db: FakePromptsDb
let client: QueryClient
beforeEach(() => {
  fakeSupabase.reset()
  db = createFakePromptsDb()
  db.install()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

const draft: InboxDraft = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Draft',
  description: '',
  content: 'C',
  isTemplate: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  source: 'import',
}

/** One entry per prompt of the view, order aside. */
const tagsInView = (rows: { tags: string[] }[] | undefined) => rows?.map((row) => row.tags.join()).sort()

/** Loads the chip counts and the tag suggestions of one tagged prompt, then saves a draft. */
async function saveDraftWithCountsOnScreen() {
  db.add({ tags: ['a'] })
  const { result } = renderHook(
    () => ({ view: useViewTags({ categoryId: null, favorites: false, q: '' }, true), suggestions: useTagSuggestions(), save: useSaveDraft() }),
    { wrapper },
  )
  await waitFor(() => expect(result.current.view.data).toEqual([{ tags: ['a'] }]))
  await waitFor(() => expect(result.current.suggestions.data).toEqual([{ tag: 'a', count: 1 }]))
  // A draft carries no tags, so a tagged row written elsewhere is what only a refetch can show in the suggestions.
  db.add({ tags: ['a'] })
  let failure: unknown
  await act(async () => {
    await result.current.save.mutateAsync(draft).catch((err: unknown) => {
      failure = err
    })
  })
  return { result, failure }
}

describe('useSaveDraft', () => {
  it('saving a draft refetches the tag chip counts', async () => {
    vi.spyOn(bridge, 'removeInboxDraft').mockResolvedValue(undefined)
    const { result, failure } = await saveDraftWithCountsOnScreen()
    expect(failure).toBeUndefined()
    await waitFor(() => expect(tagsInView(result.current.view.data)).toEqual(['', 'a', 'a']))
    await waitFor(() => expect(result.current.suggestions.data).toEqual([{ tag: 'a', count: 2 }]))
  })

  it('refetches the counts too when the prompt is created but the inbox removal fails', async () => {
    const error = new Error('bridge down')
    vi.spyOn(bridge, 'removeInboxDraft').mockRejectedValue(error)
    const { result, failure } = await saveDraftWithCountsOnScreen()
    expect(failure).toBe(error)
    await waitFor(() => expect(tagsInView(result.current.view.data)).toEqual(['', 'a', 'a']))
    await waitFor(() => expect(result.current.suggestions.data).toEqual([{ tag: 'a', count: 2 }]))
  })
})

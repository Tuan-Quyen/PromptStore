import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'
import { useCreatePrompt, useDeletePrompt, useDeletePrompts, useEditTagsMany, useTagSuggestions, useUpdatePrompt } from './hooks'
import { promptKeys } from './keys'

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

describe('tag suggestions (UIMF-AC1)', () => {
  it('promptKeys.tags is outside `lists`, so a star patch never reads it as filters', () => {
    expect(promptKeys.tags).toEqual([...promptKeys.all, 'tags'])
    expect(promptKeys.tags.slice(0, promptKeys.lists.length)).not.toEqual([...promptKeys.lists])
  })

  it('useTagSuggestions returns the counted tags', async () => {
    db.add({ tags: ['a'] })
    db.add({ tags: ['a', 'b'] })
    const { result } = renderHook(() => useTagSuggestions(), { wrapper })
    await waitFor(() => expect(result.current.data).toEqual([{ tag: 'a', count: 2 }, { tag: 'b', count: 1 }]))
  })

  it.each([
    ['create', () => useCreatePrompt(), (m: ReturnType<typeof useCreatePrompt>) => m.mutateAsync({ title: 'T', description: '', category_id: null, is_template: false, content: 'C', tags: ['new'] })],
    ['update', () => useUpdatePrompt(), (m: ReturnType<typeof useUpdatePrompt>) => m.mutateAsync({ id: 'p', patch: { tags: ['new'] } })],
    ['delete', () => useDeletePrompt(), (m: ReturnType<typeof useDeletePrompt>) => m.mutateAsync('p')],
    ['delete many', () => useDeletePrompts(), (m: ReturnType<typeof useDeletePrompts>) => m.mutateAsync(['p'])],
  ] as const)('%s refreshes the tag suggestions', async (_name, useHook, run) => {
    db.add({ id: 'p', tags: ['old'] })
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const mutation = renderHook(() => useHook() as never, { wrapper })
    await act(async () => {
      await (run as (m: unknown) => Promise<unknown>)(mutation.result.current)
    })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.tags })
  })
})

describe('useEditTagsMany (PTAG-AC1, AC2)', () => {
  const filters = { categoryId: null, favorites: false, q: '' }
  const seed = (key: ReturnType<typeof promptKeys.list>) =>
    client.setQueryData(key, [
      { ...db.row('a')! },
      { ...db.row('b')! },
      { ...db.row('c')! },
    ])

  it('patches the tags of the updated rows in every cached list in place, without a refetch', async () => {
    db.add({ id: 'a', tags: ['x'], updated_at: '2026-01-01T00:00:00+00:00' })
    db.add({ id: 'b', tags: [] })
    db.add({ id: 'c', tags: ['keep'] })
    const all = promptKeys.list(filters)
    const favs = promptKeys.list({ ...filters, favorites: true })
    seed(all)
    client.setQueryData(favs, [{ ...db.row('b')! }])
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useEditTagsMany(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync({ ids: ['a', 'b'], edit: { add: ['new'], remove: [] } })
    })
    const list = client.getQueryData<{ id: string; tags: string[]; updated_at: string }[]>(all)!
    expect(list.map((p) => [p.id, p.tags])).toEqual([['a', ['x', 'new']], ['b', ['new']], ['c', ['keep']]])
    expect(list[0].updated_at).toBe('2026-01-01T00:00:00+00:00')
    expect(client.getQueryData<{ tags: string[] }[]>(favs)![0].tags).toEqual(['new'])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.tags })
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: promptKeys.lists })
    // The one `list` is the api's fresh read of `id, tags`; no list refetch follows.
    expect(db.calls).toEqual(['list', 'tags:a', 'tags:b'])
  })

  it('leaves a row alone when its write failed', async () => {
    db.add({ id: 'a', tags: [] })
    db.add({ id: 'b', tags: [] })
    db.add({ id: 'c', tags: [] })
    const all = promptKeys.list(filters)
    seed(all)
    db.fail('tags')
    const { result } = renderHook(() => useEditTagsMany(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync({ ids: ['a', 'b'], edit: { add: ['n'], remove: [] } })
    })
    const list = client.getQueryData<{ id: string; tags: string[] }[]>(all)!
    expect(list.map((p) => p.tags)).toEqual([[], ['n'], []])
  })
})

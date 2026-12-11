import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'
import { useCreatePrompt, useDeletePrompt, useDeletePrompts, useEditTagsMany, usePromptPage, useTagSuggestions, useUpdatePrompt, useViewTags } from './hooks'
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

const filters = { categoryId: null, favorites: false, q: '' }
const args = { ...filters, tags: [] as string[], page: 1 }
const pageOf = (...ids: string[]) => ({ rows: ids.map((id) => ({ ...db.row(id)! })), total: ids.length, page: 1 })
type CachedPage = { rows: { id: string; tags: string[]; updated_at: string }[]; total: number; page: number }

describe('prompt page keys (PAGE-1)', () => {
  it('list keys stay under `lists` with the filters at key[2]; view tags sit outside it', () => {
    const key = promptKeys.list({ ...args, favorites: true, page: 3 })
    expect(key.slice(0, promptKeys.lists.length)).toEqual([...promptKeys.lists])
    expect((key[2] as { favorites: boolean }).favorites).toBe(true)
    expect(promptKeys.viewTags(filters).slice(0, promptKeys.lists.length)).not.toEqual([...promptKeys.lists])
    expect(promptKeys.viewTags(filters)).toEqual([...promptKeys.all, 'viewTags', filters])
  })
})

describe('usePromptPage / useViewTags', () => {
  it('usePromptPage loads one page; useViewTags loads the tags of the whole view', async () => {
    for (let i = 0; i < 25; i++) db.add({ id: `p${String(i).padStart(2, '0')}`, tags: ['t'] })
    const page = renderHook(() => usePromptPage({ ...args, page: 2 }, true), { wrapper })
    const view = renderHook(() => useViewTags(filters, true), { wrapper })
    await waitFor(() => expect(page.result.current.data).toMatchObject({ total: 25, page: 2 }))
    expect(page.result.current.data!.rows).toHaveLength(5)
    await waitFor(() => expect(view.result.current.data).toHaveLength(25))
  })

  it('keeps the previous page while the next loads, but not across a filter change', async () => {
    for (let i = 0; i < 25; i++) db.add({ id: `p${String(i).padStart(2, '0')}`, is_favorite: i < 3 })
    const { result, rerender } = renderHook(({ a }) => usePromptPage(a, true), { wrapper, initialProps: { a: args } })
    await waitFor(() => expect(result.current.data?.page).toBe(1))
    const release = db.hold('list')
    rerender({ a: { ...args, page: 2 } })
    expect(result.current.isPlaceholderData).toBe(true)
    expect(result.current.data?.page).toBe(1)
    release()
    await waitFor(() => expect(result.current.data?.page).toBe(2))
    const release2 = db.hold('list')
    rerender({ a: { ...args, favorites: true, page: 1 } })
    expect(result.current.data).toBeUndefined()
    release2()
    await waitFor(() => expect(result.current.data?.total).toBe(3))
  })
})

describe('list mutations on page-shaped caches (PAGE-1)', () => {
  it('delete takes the id out of every cached page, then refreshes lists and view tags', async () => {
    db.add({ id: 'a' })
    db.add({ id: 'b' })
    const key = promptKeys.list(args)
    client.setQueryData(key, pageOf('a', 'b'))
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useDeletePrompt(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync('a')
    })
    expect(client.getQueryData<CachedPage>(key)!.rows.map((r) => r.id)).toEqual(['b'])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.lists })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.viewTagsAll })
  })

  it('delete many does the same for the ids that went', async () => {
    db.add({ id: 'a' })
    db.add({ id: 'b' })
    db.add({ id: 'c' })
    const key = promptKeys.list(args)
    client.setQueryData(key, pageOf('a', 'b', 'c'))
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useDeletePrompts(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync(['a', 'c'])
    })
    expect(client.getQueryData<CachedPage>(key)!.rows.map((r) => r.id)).toEqual(['b'])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.lists })
  })
})

describe('useEditTagsMany (PTAG-AC1, AC2)', () => {
  const seed = (key: ReturnType<typeof promptKeys.list>) => client.setQueryData(key, pageOf('a', 'b', 'c'))

  it('patches the tags of the updated rows in every cached page in place, then refreshes the lists', async () => {
    db.add({ id: 'a', tags: ['x'], updated_at: '2026-01-01T00:00:00+00:00' })
    db.add({ id: 'b', tags: [] })
    db.add({ id: 'c', tags: ['keep'] })
    const all = promptKeys.list(args)
    const favs = promptKeys.list({ ...args, favorites: true })
    seed(all)
    client.setQueryData(favs, pageOf('b'))
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useEditTagsMany(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync({ ids: ['a', 'b'], edit: { add: ['new'], remove: [] } })
    })
    const page = client.getQueryData<CachedPage>(all)!
    expect(page.rows.map((p) => [p.id, p.tags])).toEqual([['a', ['x', 'new']], ['b', ['new']], ['c', ['keep']]])
    expect(page.rows[0].updated_at).toBe('2026-01-01T00:00:00+00:00')
    expect(page.total).toBe(3)
    expect(client.getQueryData<CachedPage>(favs)!.rows[0].tags).toEqual(['new'])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.tags })
    // A tag change can move a row in or out of a tag-filtered page, so the pages refetch after the patch.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.lists })
  })

  it('leaves a row alone when its write failed', async () => {
    db.add({ id: 'a', tags: [] })
    db.add({ id: 'b', tags: [] })
    db.add({ id: 'c', tags: [] })
    const all = promptKeys.list(args)
    seed(all)
    db.fail('tags')
    const { result } = renderHook(() => useEditTagsMany(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync({ ids: ['a', 'b'], edit: { add: ['n'], remove: [] } })
    })
    expect(client.getQueryData<CachedPage>(all)!.rows.map((p) => p.tags)).toEqual([[], ['n'], []])
  })
})

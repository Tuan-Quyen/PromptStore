import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'
import { promptKeys } from './keys'
import { useToggleFavorite } from './useToggleFavorite'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

let db: FakePromptsDb
let client: QueryClient
beforeEach(() => {
  fakeSupabase.reset()
  db = createFakePromptsDb()
  db.install()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

const args = { categoryId: null, favorites: false, q: '', tags: [] as string[], page: 1 }
type CachedPage = { rows: { id: string; is_favorite: boolean }[]; total: number; page: number }

describe('useToggleFavorite on page-shaped caches (PAGE-1)', () => {
  it('stars optimistically inside the page, then refetches the lists once the last star settles', async () => {
    db.add({ id: 'a', updated_at: '2026-12-01T00:00:00+00:00' })
    db.add({ id: 'b', updated_at: '2026-11-01T00:00:00+00:00' })
    const key = promptKeys.list(args)
    client.setQueryData(key, { rows: [{ ...db.row('a')! }, { ...db.row('b')! }], total: 2, page: 1 })
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useToggleFavorite(), { wrapper })
    const release = db.hold('favorite')
    act(() => result.current('b', true))
    expect(client.getQueryData<CachedPage>(key)!.rows.map((r) => [r.id, r.is_favorite])).toEqual([['b', true], ['a', false]])
    expect(invalidate).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.lists }))
    expect(invalidate).toHaveBeenCalledTimes(2)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.viewTagsAll })
  })

  it('refetches once, after the last of several concurrent stars', async () => {
    db.add({ id: 'a' })
    db.add({ id: 'b' })
    client.setQueryData(promptKeys.list(args), { rows: [{ ...db.row('a')! }, { ...db.row('b')! }], total: 2, page: 1 })
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useToggleFavorite(), { wrapper })
    const releaseA = db.hold('favorite')
    const releaseB = db.hold('favorite')
    act(() => {
      result.current('a', true)
      result.current('b', true)
    })
    releaseA()
    await waitFor(() => expect(db.calls.filter((c) => c.startsWith('favorite'))).toHaveLength(2))
    expect(invalidate).not.toHaveBeenCalled()
    releaseB()
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: promptKeys.lists }))
  })

  it('drops an unstarred prompt from a cached Favorites page', async () => {
    db.add({ id: 'a', is_favorite: true })
    const key = promptKeys.list({ ...args, favorites: true })
    client.setQueryData(key, { rows: [{ ...db.row('a')! }], total: 1, page: 1 })
    const { result } = renderHook(() => useToggleFavorite(), { wrapper })
    const release = db.hold('favorite')
    act(() => result.current('a', false))
    expect(client.getQueryData<CachedPage>(key)!.rows).toEqual([])
    release()
    await waitFor(() => expect(db.calls).toContain('favorite:a:false'))
  })
})

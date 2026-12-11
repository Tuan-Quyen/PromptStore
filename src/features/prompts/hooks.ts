import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { create, editTagsMany, get, getBySourceSession, listPage, listTags, listViewTags, remove, removeMany, unlinkSession, update, type PromptInput, type PromptPage, type PromptPageArgs, type PromptRow } from './api'
import type { TagEdit } from './bulkTags'
import { promptKeys, type PromptFilters } from './keys'

/** Every tag the owner uses, counted, for the tag field's suggestions. Independent of the list view. */
export function useTagSuggestions() {
  return useQuery({ queryKey: promptKeys.tags, queryFn: listTags, retry: false })
}

/** Marks every cached page and view-tag list stale and refetches the ones on screen. */
export function refreshLists(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: promptKeys.lists })
  void queryClient.invalidateQueries({ queryKey: promptKeys.viewTagsAll })
}

/** Runs `fn` on every cached page (`lists` entries hold a `PromptPage`). */
export function patchPages(queryClient: QueryClient, fn: (page: PromptPage) => PromptPage) {
  for (const [key, data] of queryClient.getQueriesData<PromptPage>({ queryKey: promptKeys.lists })) {
    if (data) queryClient.setQueryData(key, fn(data))
  }
}

const withoutPage = (a: PromptPageArgs) => JSON.stringify({ ...a, page: 0 })

/**
 * One page of the list for one filter combination. `enabled` is false while a category filter is not yet validated.
 * While the next page loads, the previous one stays (no skeleton flash when paging); a filter change shows the skeleton.
 */
export function usePromptPage(args: PromptPageArgs, enabled: boolean) {
  return useQuery({
    queryKey: promptKeys.list(args),
    queryFn: () => listPage(args),
    enabled,
    retry: false,
    placeholderData: (previous, previousQuery) =>
      previousQuery && withoutPage(previousQuery.queryKey[2] as PromptPageArgs) === withoutPage(args) ? previous : undefined,
  })
}

/** Tags of every prompt in the view (favorites / category / search), for the chip counts; cached per filters so paging does not refetch it. */
export function useViewTags(filters: PromptFilters, enabled: boolean) {
  return useQuery({
    queryKey: promptKeys.viewTags(filters),
    queryFn: () => listViewTags(filters),
    enabled,
    retry: false,
  })
}

/**
 * One prompt for the editor. Never served from an old cache and never refetched behind the form (window focus
 * would otherwise change `row` under a user who is typing, PROM-E8): the form starts from what this load returns.
 */
export function usePrompt(id: string, enabled: boolean) {
  return useQuery({
    queryKey: promptKeys.detail(id),
    queryFn: () => get(id),
    enabled,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
}

/**
 * The prompt a generator session is linked to, read fresh on every open (`gcTime: 0`, no focus refetch) so a delete
 * or edit in another tab is seen. Disabled without a session id.
 */
export function useSessionPrompt(sessionId: string | undefined) {
  return useQuery({
    queryKey: promptKeys.bySession(sessionId ?? ''),
    queryFn: () => getBySourceSession(sessionId ?? ''),
    enabled: !!sessionId,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
}

/** Cuts a prompt's link to its generator session ("Save as new prompt"). */
export function useUnlinkSession() {
  return useMutation({ mutationFn: (promptId: string) => unlinkSession(promptId) })
}

/** Creates a prompt: the detail cache takes the saved row (the editor at `/prompts/:id` opens on it), the lists refetch (PROM-AC9). */
export function useCreatePrompt() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: PromptInput) => create(input),
    onSuccess: (saved: PromptRow) => {
      queryClient.setQueryData(promptKeys.detail(saved.id), saved)
      refreshLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

/** Saves an edit: the detail cache takes the saved row, the lists refetch (title, order and `updated_at` changed). */
export function useUpdatePrompt() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch, sourceSessionId }: { id: string; patch: Record<string, unknown>; sourceSessionId?: string }) =>
      update(id, patch, sourceSessionId),
    onSuccess: (saved: PromptRow) => {
      queryClient.setQueryData(promptKeys.detail(saved.id), saved)
      refreshLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

/** Deletes one prompt: it leaves every cached page at once (PROM-AC12), then the pages refetch. */
export function useDeletePrompt() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => remove(id),
    onSuccess: (_void, id) => {
      patchPages(queryClient, (page) => ({ ...page, rows: page.rows.filter((p) => p.id !== id) }))
      // The refetch brings the next prompt into the page; a star still in flight is healed when it settles (`useToggleFavorite`).
      refreshLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

/** Deletes many prompts; the ones that went (`deleted`) leave every cached page at once, then the pages refetch, like `useDeletePrompt`. */
export function useDeletePrompts() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (ids: string[]) => removeMany(ids),
    onSuccess: ({ deleted }) => {
      const gone = new Set(deleted)
      patchPages(queryClient, (page) => ({ ...page, rows: page.rows.filter((p) => !gone.has(p.id)) }))
      refreshLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

/**
 * Adds or removes tags on many prompts. The `updated` rows get their new tags in every cached page in place (order and
 * `updated_at` stay), then the pages refetch (a tag change can move a row in or out of a tag-filtered page) and the tag suggestions refresh.
 */
export function useEditTagsMany() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ ids, edit }: { ids: string[]; edit: TagEdit }) => editTagsMany(ids, edit),
    onSuccess: ({ updated }) => {
      const written = new Map(updated.map((u) => [u.id, u.tags]))
      patchPages(queryClient, (page) => ({ ...page, rows: page.rows.map((p) => (written.has(p.id) ? { ...p, tags: written.get(p.id) as string[] } : p)) }))
      refreshLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

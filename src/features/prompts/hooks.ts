import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { create, editTagsMany, get, getBySourceSession, list, listTags, remove, removeMany, unlinkSession, update, type PromptInput, type PromptListItem, type PromptRow } from './api'
import type { TagEdit } from './bulkTags'
import { promptKeys, type PromptFilters } from './keys'

/** Every tag the owner uses, counted, for the tag field's suggestions. Independent of the list view. */
export function useTagSuggestions() {
  return useQuery({ queryKey: promptKeys.tags, queryFn: listTags, retry: false })
}

/** The list for one filter combination. `enabled` is false while a category filter is not yet validated. */
export function usePromptList(filters: PromptFilters, enabled: boolean) {
  return useQuery({
    queryKey: promptKeys.list(filters),
    queryFn: () => list(filters),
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
      void queryClient.invalidateQueries({ queryKey: promptKeys.lists })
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
      void queryClient.invalidateQueries({ queryKey: promptKeys.lists })
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

/** Deletes one prompt and drops it from every cached list at once (PROM-AC12). */
export function useDeletePrompt() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => remove(id),
    onSuccess: (_void, id) => {
      for (const [key, data] of queryClient.getQueriesData<PromptListItem[]>({ queryKey: promptKeys.lists })) {
        if (data) queryClient.setQueryData(key, data.filter((p) => p.id !== id))
      }
      // No list refetch: it could return a prompt whose star request is still in flight in its old state.
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

/** Deletes many prompts; the ones that went (`deleted`) leave every cached list at once, like `useDeletePrompt`. */
export function useDeletePrompts() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (ids: string[]) => removeMany(ids),
    onSuccess: ({ deleted }) => {
      const gone = new Set(deleted)
      for (const [key, data] of queryClient.getQueriesData<PromptListItem[]>({ queryKey: promptKeys.lists })) {
        if (data) queryClient.setQueryData(key, data.filter((p) => !gone.has(p.id)))
      }
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

/**
 * Adds or removes tags on many prompts. The `updated` rows get their new tags in every cached list in place (order and
 * `updated_at` stay; no refetch, like `useDeletePrompts`), and the tag suggestions refresh.
 */
export function useEditTagsMany() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ ids, edit }: { ids: string[]; edit: TagEdit }) => editTagsMany(ids, edit),
    onSuccess: ({ updated }) => {
      const written = new Map(updated.map((u) => [u.id, u.tags]))
      for (const [key, data] of queryClient.getQueriesData<PromptListItem[]>({ queryKey: promptKeys.lists })) {
        if (data) queryClient.setQueryData(key, data.map((p) => (written.has(p.id) ? { ...p, tags: written.get(p.id) as string[] } : p)))
      }
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

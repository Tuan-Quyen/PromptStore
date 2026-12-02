import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { create, ensureDefaults, list, promptCount, remove, rename, type Category } from './api'
import { sortCategories } from './helpers'
import { categoryKeys, PROMPTS_KEY_PREFIX } from './keys'

/**
 * Where the Categories group stands. `seeding` also covers a Retry in flight (a refetching query without
 * data reports pending). The list is never requested before the seed RPC succeeded (PROM-AC19, D16).
 */
export type CategoriesStatus = 'seeding' | 'seedFailed' | 'loading' | 'error' | 'ready'

/**
 * Seed RPC `ensure_default_categories`, once per session (`staleTime: Infinity`; React Query shares one call
 * between StrictMode mounts). Callers sit behind the admin gate, so it never runs signed out or for a refused account.
 */
function useSeedCategories() {
  return useQuery({
    queryKey: categoryKeys.seed,
    queryFn: async () => {
      await ensureDefaults()
      return true as const
    },
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

/** Categories A-Z with "Other" last, plus the load state the sidebar and pickers need. */
export function useCategories() {
  const seed = useSeedCategories()
  const query = useQuery({
    queryKey: categoryKeys.list,
    queryFn: list,
    enabled: seed.isSuccess,
    retry: false,
    // Several components read this list (sidebar, list page, pickers); one mounting later must not refetch it.
    // Mutations refresh it through invalidateQueries, which ignores staleTime.
    staleTime: 30_000,
  })

  let status: CategoriesStatus
  if (seed.isError) status = 'seedFailed'
  else if (!seed.isSuccess) status = 'seeding'
  else if (query.data) status = 'ready'
  else if (query.isError) status = 'error'
  else status = 'loading'

  return {
    status,
    categories: sortCategories(query.data ?? []),
    /** Creating is allowed once the seed succeeded, so an app-made set always holds "Other" (D16). */
    canCreate: seed.isSuccess,
    /** Re-runs the seed when it failed (then the list follows), else re-fetches the list. */
    retry: () => void (seed.isError ? seed.refetch() : query.refetch()),
  }
}

function usePromptsRefresh() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: PROMPTS_KEY_PREFIX })
}

export function useCreateCategory() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => create(name),
    onSuccess: (created) => {
      queryClient.setQueryData<Category[]>(categoryKeys.list, (old) => (old ? [...old, created] : old))
      void queryClient.invalidateQueries({ queryKey: categoryKeys.list })
    },
  })
}

export function useRenameCategory() {
  const queryClient = useQueryClient()
  const refreshPrompts = usePromptsRefresh()
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => rename(id, name),
    onSuccess: (saved) => {
      queryClient.setQueryData<Category[]>(categoryKeys.list, (old) => old?.map((c) => (c.id === saved.id ? saved : c)))
      void queryClient.invalidateQueries({ queryKey: categoryKeys.list })
      void refreshPrompts()
    },
  })
}

export function useDeleteCategory() {
  const queryClient = useQueryClient()
  const refreshPrompts = usePromptsRefresh()
  return useMutation({
    mutationFn: (id: string) => remove(id),
    onSuccess: (_void, id) => {
      queryClient.setQueryData<Category[]>(categoryKeys.list, (old) => old?.filter((c) => c.id !== id))
      queryClient.removeQueries({ queryKey: categoryKeys.promptCount(id) })
      void queryClient.invalidateQueries({ queryKey: categoryKeys.list })
      void refreshPrompts()
    },
  })
}

/** Fresh count each time the delete dialog opens (it is the number the dialog promises to move). */
export function usePromptCount(id: string) {
  return useQuery({
    queryKey: categoryKeys.promptCount(id),
    queryFn: () => promptCount(id),
    retry: false,
    gcTime: 0,
    staleTime: 0,
  })
}

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { LibraryItemDraft } from '@shared/library'
import { queryKeys } from '@/lib/queryKeys'
import { importItems, list, listPage, removeItems, saveItems } from './api'
import { checkRoom, countNew, type LibraryPageArgs, type LibraryRow } from './model'

/**
 * The Library list. `data` is `undefined` while loading and after a failed first load, which is exactly what
 * `refStatus` reads as "unknown". A refetch that fails keeps the last loaded rows.
 */
export function useLibrary() {
  return useQuery({
    queryKey: queryKeys.library,
    queryFn: list,
    retry: false,
    // Several components read this list (page, picker, prompt cards); one mounting later must not refetch it.
    // Every write below refreshes it through invalidateQueries, which ignores staleTime.
    staleTime: 30_000,
  })
}

/**
 * One server page of the Library list (the list pane). While only the page number changes, the previous page stays
 * on screen; a changed filter shows no data until its first page arrives. Every write below refreshes it.
 */
export function useLibraryPage(args: LibraryPageArgs) {
  return useQuery({
    queryKey: queryKeys.libraryPage(args),
    queryFn: () => listPage(args),
    retry: false,
    placeholderData: (previous, previousQuery) => {
      const before = previousQuery?.queryKey[2] as LibraryPageArgs | undefined
      return before && before.q === args.q && before.type === args.type && before.plugins.join('\n') === args.plugins.join('\n')
        ? previous
        : undefined
    },
  })
}

/** Refreshes the full list and every cached page after a write. */
const refreshLibrary = (client: QueryClient) =>
  Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.library }),
    client.invalidateQueries({ queryKey: queryKeys.libraryPages }),
  ])

/** Rows in the loaded list; 0 when it has not loaded (the cap is then not checked: the table has none). */
const loadedCount = (client: QueryClient) => client.getQueryData<LibraryRow[]>(queryKeys.library)?.length ?? 0

/**
 * Imports the drafts in one statement; resolves with the rows actually inserted (existing items are skipped).
 * Refused as a whole with `LibraryFullError` when they do not all fit under the 500 cap.
 */
export function useImportItems() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: ['library', 'import'],
    mutationFn: (drafts: LibraryItemDraft[]) => {
      checkRoom(loadedCount(queryClient), drafts.length)
      return importItems(drafts)
    },
    onSettled: () => refreshLibrary(queryClient),
  })
}

/**
 * Saves the drafts as a merge upsert; resolves with the rows written. Only the New ones need room: refused as a
 * whole with `LibraryFullError` when they do not fit under the 500 cap; updates take no slot.
 */
export function useSaveItems() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: ['library', 'save'],
    mutationFn: (drafts: LibraryItemDraft[]) => {
      const rows = queryClient.getQueryData<LibraryRow[]>(queryKeys.library) ?? []
      checkRoom(rows.length, countNew(drafts, rows))
      return saveItems(drafts)
    },
    onSettled: () => refreshLibrary(queryClient),
  })
}

/** Deletes Library rows by id; the list refetches after any outcome, partial failures included. */
export function useRemoveLibraryItems() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: ['library', 'delete'],
    mutationFn: ({ ids }: { ids: string[] }) => removeItems(ids),
    onSettled: () => refreshLibrary(queryClient),
  })
}

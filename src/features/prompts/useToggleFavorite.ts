import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { setFavorite, type PromptPage } from './api'
import { sortPrompts } from './helpers'
import { refreshLists } from './hooks'
import { promptKeys, type PromptFilters } from './keys'

type Pending = {
  /** What the server holds, as far as this tab knows. */
  confirmed: boolean
  /** What the last click asked for. */
  desired: boolean
}

/**
 * Star toggle with an optimistic update (PROM-AC15) and a last-click-wins race rule (PROM-E6).
 *
 * The click patches every cached list at once (the card moves to the starred block, or leaves the Favorites
 * list). Requests for one prompt run one at a time: a click during a request only updates `desired`, and the
 * next request is sent when the current one settles. So responses cannot arrive out of order, and the UI ends
 * equal to the server. A failed request puts the star back to the confirmed value and shows an error toast.
 */
export function useToggleFavorite() {
  const queryClient = useQueryClient()
  const pending = useRef(new Map<string, Pending>())
  // A refetch while a star is in flight could return that prompt in its old state and undo its optimistic patch.
  // So the last request to settle runs the refetch (it also heals a delete refetch that raced a star).

  const patch = useCallback(
    (id: string, value: boolean) => {
      for (const [key, data] of queryClient.getQueriesData<PromptPage>({ queryKey: promptKeys.lists })) {
        if (!data?.rows.some((p) => p.id === id)) continue
        const filters = key[2] as PromptFilters
        // The Favorites list no longer holds an unstarred prompt.
        const kept = filters.favorites && !value ? data.rows.filter((p) => p.id !== id) : data.rows
        queryClient.setQueryData(key, { ...data, rows: sortPrompts(kept.map((p) => (p.id === id ? { ...p, is_favorite: value } : p))) })
      }
    },
    [queryClient],
  )

  const drain = useCallback(
    async (id: string, state: Pending) => {
      while (state.desired !== state.confirmed) {
        const sent = state.desired
        try {
          await setFavorite(id, sent)
          state.confirmed = sent
        } catch {
          // Nothing left to ask for if a later click already undid this one: UI and server agree.
          if (state.desired !== state.confirmed) {
            toast.error("Couldn't update favorite")
            state.desired = state.confirmed
            patch(id, state.confirmed)
          }
          break
        }
      }
      pending.current.delete(id)
      // The page was ordered and filled by a local guess (a starred card moves, a card leaves Favorites): the server's page replaces it.
      if (pending.current.size === 0) refreshLists(queryClient)
    },
    [patch, queryClient],
  )

  /** `next` is the state the user asked for; the star shown before the click is its opposite. */
  return useCallback(
    (id: string, next: boolean) => {
      const state = pending.current.get(id)
      if (state) {
        state.desired = next
        patch(id, next)
        return
      }
      const created: Pending = { confirmed: !next, desired: next }
      pending.current.set(id, created)
      // A refetch started before the click could land after the patch and undo it.
      void queryClient.cancelQueries({ queryKey: promptKeys.lists })
      patch(id, next)
      void drain(id, created)
    },
    [drain, patch, queryClient],
  )
}

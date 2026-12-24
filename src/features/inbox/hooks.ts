import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { InboxDraft } from '@shared/inbox'
import { useCategories } from '@/features/categories'
import { create } from '@/features/prompts/api'
import { refreshLists } from '@/features/prompts/hooks'
import { promptKeys } from '@/features/prompts/keys'
import { listInbox, removeInboxDraft } from '@/lib/bridge'
import { toPromptInput } from './model'

export const inboxKeys = { list: ['bridge', 'inbox'] as const }

/** Pending drafts; refetched every 15 s so drafts sent from a Claude session show up without a reload. */
export function useInbox() {
  return useQuery({
    queryKey: inboxKeys.list,
    queryFn: ({ signal }) => listInbox(signal),
    retry: false,
    refetchInterval: 15_000,
  })
}

/** Saves a draft as a prompt row (RLS applies), then drops it from the inbox. */
export function useSaveDraft() {
  const queryClient = useQueryClient()
  const { categories } = useCategories()
  return useMutation({
    mutationFn: async (draft: InboxDraft) => {
      await create(toPromptInput(draft, categories))
      await removeInboxDraft(draft.id)
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inboxKeys.list })
      refreshLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: promptKeys.tags })
    },
  })
}

export function useDiscardDraft() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => removeInboxDraft(id),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: inboxKeys.list }),
  })
}

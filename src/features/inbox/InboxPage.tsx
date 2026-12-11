import { Icon } from '@/components/Icon'
import { useState } from 'react'
import { toast } from 'sonner'
import type { InboxDraft } from '@shared/inbox'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useCategories } from '@/features/categories'
import { toUserMessage } from '@/lib/errors'
import { useDiscardDraft, useInbox, useSaveDraft } from './hooks'

const SEND_HINT = 'From any Claude Code session: npm --prefix <Prompt Store folder> run prompt:send -- "<what the prompt is for>"'

/** Drafts sent by `npm run prompt:send`: review each, then save it to the library or discard it. */
export function InboxPage() {
  const inbox = useInbox()
  const save = useSaveDraft()
  const discard = useDiscardDraft()
  const { status: categoriesStatus } = useCategories()
  const [savingAll, setSavingAll] = useState(false)
  const drafts = inbox.data ?? []
  const categoriesReady = categoriesStatus === 'ready'

  async function saveOne(draft: InboxDraft) {
    try {
      await save.mutateAsync(draft)
      toast.success(`Saved "${draft.title}"`)
    } catch (err) {
      toast.error(toUserMessage(err, "Couldn't save the prompt"))
    }
  }

  async function saveAll() {
    setSavingAll(true)
    let saved = 0
    try {
      for (const draft of drafts) {
        await save.mutateAsync(draft)
        saved++
      }
      toast.success(`Saved ${saved} prompts`)
    } catch (err) {
      toast.error(`${toUserMessage(err, "Couldn't save the prompt")} (${saved} saved)`)
    } finally {
      setSavingAll(false)
    }
  }

  const busy = savingAll || save.isPending || discard.isPending

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Inbox"
        actions={
          drafts.length > 1 && (
            <Button type="button" disabled={busy || !categoriesReady} aria-busy={savingAll} onClick={() => void saveAll()}>
              Save all ({drafts.length})
            </Button>
          )
        }
      />
      <div className="flex-1 overflow-auto p-6">
        {inbox.isPending ? (
          <div className="mx-auto flex max-w-4xl flex-col gap-4" aria-busy="true">
            <p className="sr-only">Loading inbox…</p>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24 rounded-lg" />
            ))}
          </div>
        ) : inbox.isError ? (
          <ErrorState
            title="Couldn't load the inbox"
            description="The bridge must be running (npm run dev)."
            onRetry={() => void inbox.refetch()}
            retrying={inbox.isFetching}
          />
        ) : drafts.length === 0 ? (
          <EmptyState icon="inbox" title="No drafts waiting" hint={SEND_HINT} />
        ) : (
          <ul className="mx-auto flex max-w-4xl flex-col gap-4">
            {drafts.map((draft) => (
              <li key={draft.id}>
                <Card>
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {draft.title}
                      {draft.category && (
                        <span className="inline-flex min-w-0 items-center gap-1 text-xs font-normal text-muted-foreground">
                          <Icon name="folder" aria-hidden="true" className="size-3.5 shrink-0" />
                          <span className="truncate">{draft.category}</span>
                        </span>
                      )}
                      {draft.isTemplate && <Badge variant="outline">Template</Badge>}
                      {draft.source === 'generated' && <Badge variant="outline">Generated</Badge>}
                    </CardTitle>
                    {draft.description && <CardDescription>{draft.description}</CardDescription>}
                    <CardAction className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={drafts.length > 1 ? 'secondary' : 'default'}
                        disabled={busy || !categoriesReady}
                        onClick={() => void saveOne(draft)}
                      >
                        Save
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => discard.mutate(draft.id, { onError: (err) => toast.error(toUserMessage(err, "Couldn't discard")) })}
                      >
                        Discard
                      </Button>
                    </CardAction>
                  </CardHeader>
                  <CardContent>
                    <details>
                      <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">Show prompt</summary>
                      <pre className="mt-2 max-h-96 overflow-auto rounded-md border bg-muted/50 p-3 font-mono text-xs leading-5 whitespace-pre-wrap">
                        {draft.content}
                      </pre>
                    </details>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

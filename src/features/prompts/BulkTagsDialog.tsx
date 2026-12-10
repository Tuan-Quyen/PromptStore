import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import type { PromptListItem } from './api'
import { applyTagEdit } from './bulkTags'
import { useEditTagsMany } from './hooks'
import { tagCounts, TAGS_MAX } from './tags'
import { TagInput, type TagInputHandle } from './TagInput'

export type BulkTagsMode = 'add' | 'remove'

const NAMED = 5
const NOTHING_TO_ADD = 'Nothing to add. Every selected prompt already has these tags or would go over 10.'
const NOTHING_TO_REMOVE = 'Nothing to remove. None of the selected prompts has these tags any more.'

const promptsLabel = (n: number) => `${n} prompt${n === 1 ? '' : 's'}`
const tagsLabel = (n: number) => `${n} tag${n === 1 ? '' : 's'}`

type Props = {
  mode: BulkTagsMode
  prompts: Pick<PromptListItem, 'id' | 'title' | 'tags'>[]
  /** The ids that stay selected (failed and skipped ones) and the line for the page's status region. */
  onApplied: (remaining: string[], announcement: string) => void
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

/** "a", "a, b", "a, b and 2 more": up to 5 titles. */
function namesOf(titles: string[]) {
  const shown = titles.slice(0, NAMED).join(', ')
  return titles.length > NAMED ? `${shown} and ${titles.length - NAMED} more` : shown
}

/** What an add would do to the loaded rows, for the preview line (the write result decides the toast). */
function previewAdd(prompts: Props['prompts'], add: string[]) {
  let adds = 0
  let has = 0
  const skipped: string[] = []
  for (const p of prompts) {
    const next = applyTagEdit(p.tags, { add, remove: [] })
    if (next.overLimit) skipped.push(p.title)
    else if (next.changed) adds += 1
    else has += 1
  }
  const parts = [adds === 0 ? 'Adds to no prompts.' : `Adds to ${promptsLabel(adds)}.`]
  if (has) parts.push(has === 1 ? '1 already has them.' : `${has} already have them.`)
  if (skipped.length) {
    parts.push(
      skipped.length === 1
        ? `1 would go over ${TAGS_MAX} tags and is skipped: ${skipped[0]}.`
        : `${skipped.length} would go over ${TAGS_MAX} tags and are skipped: ${namesOf(skipped)}.`,
    )
  }
  return parts.join(' ')
}

/**
 * Bulk tags on the selected prompts (PTAG, designer FL1/FL2): Add (a `TagInput` plus a live preview of who is
 * skipped over the limit) or Remove (a checklist of the tags on the selection). The write is `useEditTagsMany`.
 * Full success closes with one toast; a partial result narrows the dialog to the failed prompts and keeps them
 * (and the skipped ones) selected; a total failure keeps everything for another try.
 */
export function BulkTagsDialog({ mode, prompts, onApplied, onClose, onCloseAutoFocus }: Props) {
  const edit = useEditTagsMany()
  const adding = mode === 'add'
  // The ids this dialog still works on; a partial result narrows it to the failed ones.
  const [scopeIds, setScopeIds] = useState<ReadonlySet<string> | null>(null)
  const scope = scopeIds ? prompts.filter((p) => scopeIds.has(p.id)) : prompts
  const total = scope.length
  const [tags, setTags] = useState<string[]>([])
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const tagsField = useRef<TagInputHandle | null>(null)
  const firstBox = useRef<HTMLButtonElement | null>(null)
  const counts = tagCounts(scope)
  const empty = !adding && counts.length === 0
  const chosen = counts.filter((c) => ticked.has(c.tag)).map((c) => c.tag)

  async function apply() {
    let add = tags
    if (adding) {
      const flushed = tagsField.current?.flush()
      if (flushed && !flushed.ok) return
      add = flushed?.tags ?? tags
      if (add.length === 0) return setError('Add at least one tag.')
    } else if (chosen.length === 0) {
      setError('Choose at least one tag.')
      return firstBox.current?.focus()
    }
    setError(null)
    const change = adding ? { add, remove: [] } : { add: [], remove: chosen }
    const count = (adding ? add : chosen).length
    let result
    try {
      result = await edit.mutateAsync({ ids: scope.map((p) => p.id), edit: change })
    } catch {
      toast.error(`Couldn't ${adding ? 'add' : 'remove'} the tags. Try again.`)
      return
    }
    const { updated, unchanged, overLimit, failed } = result
    const kept = [...failed, ...overLimit]
    if (failed.length === 0 && updated.length === 0) {
      setError(adding ? NOTHING_TO_ADD : NOTHING_TO_REMOVE)
      return
    }
    if (failed.length === total) {
      toast.error(`Couldn't ${adding ? 'add' : 'remove'} the tags. Try again.`)
      return
    }
    if (failed.length > 0) {
      const done = updated.length + unchanged.length
      toast.error(`Updated ${done} of ${promptsLabel(total)}. ${failed.length} couldn't be updated and are still selected. Try again.`)
      setScopeIds(new Set(failed))
      onApplied(kept, `Updated ${done} of ${promptsLabel(total)}`)
      return
    }
    const message = adding
      ? `Added ${tagsLabel(count)} to ${promptsLabel(updated.length)}`
      : `Removed ${tagsLabel(count)} from ${promptsLabel(updated.length)}`
    toast.success(
      overLimit.length
        ? `${message}. ${overLimit.length} went over ${TAGS_MAX} tags, skipped and still selected.`
        : message,
    )
    onApplied(kept, adding ? `Tags added to ${promptsLabel(updated.length)}` : `Tags removed from ${promptsLabel(updated.length)}`)
    onClose()
  }

  const pending = edit.isPending
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent
        showCloseButton={!empty}
        aria-busy={pending}
        onOpenAutoFocus={(event) => {
          if (empty) return
          event.preventDefault()
          if (adding) document.getElementById('bulk-tags')?.focus()
          else firstBox.current?.focus()
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          // Esc belongs to the tag field first: it closes its suggestions, then clears its text.
          const target = event.target
          if (pending || (target instanceof HTMLElement && target.dataset.engaged)) event.preventDefault()
        }}
        onInteractOutside={(event) => pending && event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{`${adding ? 'Add tags to' : 'Remove tags from'} ${promptsLabel(total)}`}</DialogTitle>
          <DialogDescription>
            {adding ? 'Tags they already have are skipped. Their other tags stay.' : 'Only the tags you tick are removed.'}
          </DialogDescription>
        </DialogHeader>
        {adding ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="bulk-tags">Tags</Label>
            <TagInput
              id="bulk-tags"
              value={tags}
              handleRef={tagsField}
              disabled={pending}
              aria-invalid={error === 'Add at least one tag.' || undefined}
              onChange={(next) => {
                setTags(next)
                setError(null)
              }}
            />
            <p aria-live="polite" className="text-sm text-muted-foreground">
              {tags.length > 0 ? previewAdd(scope, tags) : ''}
            </p>
          </div>
        ) : empty ? (
          <p className="text-sm text-muted-foreground">None of the selected prompts has tags.</p>
        ) : (
          <div role="group" aria-label="Tags on the selected prompts" className="max-h-64 overflow-y-auto">
            {counts.map(({ tag, count }, index) => (
              <label key={tag} className="flex h-8 cursor-pointer items-center gap-2 px-1 text-sm">
                <Checkbox
                  ref={index === 0 ? firstBox : undefined}
                  aria-label={`${tag}, on ${count} of ${total} prompts`}
                  checked={ticked.has(tag)}
                  disabled={pending}
                  onCheckedChange={(on) => {
                    setError(null)
                    setTicked((current) => {
                      const next = new Set(current)
                      if (on) next.add(tag)
                      else next.delete(tag)
                      return next
                    })
                  }}
                />
                <span className="min-w-0 flex-1 truncate" title={tag}>
                  {tag}
                </span>
                <span className="tabular-nums text-muted-foreground">{`${count} of ${total}`}</span>
              </label>
            ))}
          </div>
        )}
        {!adding && !empty && (
          <p aria-live="polite" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {adding && error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          {empty ? (
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" disabled={pending} aria-busy={pending} onClick={() => void apply()}>
                {adding
                  ? pending
                    ? 'Adding…'
                    : 'Add tags'
                  : pending
                    ? 'Removing…'
                    : chosen.length > 1
                      ? `Remove ${chosen.length} tags`
                      : 'Remove tag'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

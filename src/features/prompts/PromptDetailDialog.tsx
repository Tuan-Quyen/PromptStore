import { Icon } from '@/components/Icon'
import { useMemo, useRef } from 'react'
import { Link } from 'react-router'
import { CopyButton } from '@/components/CopyButton'
import { FavoriteToggle } from '@/components/FavoriteToggle'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { copiedMessage } from '@/features/library'
import { ICON_TONE } from '@/lib/iconTone'
import { parseTemplate } from '@/features/prompts/template/template'
import type { PromptListItem } from './api'
import { TagChip } from './TagChip'

type Props = {
  prompt: PromptListItem
  /** Missing Library references of the prompt: the warning and the Copy toast (LIB-AC17). */
  missing: number
  /** Shown beside the Template badge; absent while categories load or when the prompt has none. */
  categoryName?: string
  /** A click on a tag adds it to the list filter (the parent also closes this dialog). Absent = plain labels. */
  onSelectTag?: (tag: string) => void
  onOpenChange: (open: boolean) => void
  onToggleFavorite: (prompt: PromptListItem, next: boolean) => void
  /** The parent closes this dialog and opens the delete confirm. */
  onDelete: (prompt: PromptListItem) => void
  /** The parent closes this dialog and opens the quick-use form. Only a template with variables offers it. */
  onFillAndCopy: () => void
  /** Where focus goes on close: the card, since the parent opens this by state and not by a `DialogTrigger`. */
  onCloseAutoFocus: (event: Event) => void
}

/**
 * Prompt detail (UISET-AC3): what a card click opens. It shows the full prompt and writes nothing to the clipboard
 * until Copy is pressed. A template with variables makes Fill and copy the primary action and keeps Copy for the raw
 * template (PROM-AC14). The parent mounts it only while open.
 */
export function PromptDetailDialog({
  prompt,
  missing,
  categoryName,
  onSelectTag,
  onOpenChange,
  onToggleFavorite,
  onDelete,
  onFillAndCopy,
  onCloseAutoFocus,
}: Props) {
  const defaultRef = useRef<HTMLButtonElement>(null)
  // A template with no variable has nothing to fill in: it is a plain prompt here (PQU-AC1).
  const variableCount = useMemo(
    () => (prompt.is_template ? parseTemplate(prompt.content).length : 0),
    [prompt.is_template, prompt.content],
  )
  const hasVariables = variableCount > 0
  const description = prompt.description?.trim() ? prompt.description : null
  const tags = prompt.tags ?? []

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[calc(100svh-4rem)] flex-col gap-0 p-0 sm:max-w-3xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          defaultRef.current?.focus()
        }}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader className="border-b px-6 py-4 pr-20">
          <DialogTitle className="text-base leading-6 [overflow-wrap:anywhere]">{prompt.title}</DialogTitle>
          {!description && <DialogDescription className="sr-only">Prompt details</DialogDescription>}
          <FavoriteToggle
            pressed={prompt.is_favorite}
            title={prompt.title}
            className="absolute top-2.5 right-11"
            // The kit's prop type also admits the DOM `onToggle` event; it passes a boolean.
            onToggle={(next) => onToggleFavorite(prompt, next === true)}
          />
          {(categoryName || prompt.is_template) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
              {categoryName && (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <Icon name="folder" aria-hidden="true" className={`size-3.5 shrink-0 ${ICON_TONE.amber}`} />
                  <span className="truncate">{categoryName}</span>
                </span>
              )}
              {prompt.is_template && (
                <Badge variant="outline">
                  <Icon name="braces" aria-hidden="true" />
                  Template
                </Badge>
              )}
              {hasVariables && <span>{variableCount === 1 ? '1 variable' : `${variableCount} variables`}</span>}
            </div>
          )}
          {tags.length > 0 && (
            <div role="group" aria-label="Tags" className="flex flex-wrap items-center gap-1.5">
              {tags.map((tag) => (
                <TagChip key={tag} tag={tag} size="compact" onSelect={onSelectTag} />
              ))}
            </div>
          )}
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto p-6">
          {description && (
            <DialogDescription className="text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
              {description}
            </DialogDescription>
          )}
          {missing > 0 && (
            <Alert variant="warning">
              <Icon name="triangle-exclamation-point" aria-hidden="true" />
              <AlertTitle>{missing === 1 ? '1 Library reference not found' : `${missing} Library references not found`}</AlertTitle>
              <AlertDescription>Copy still copies the full text.</AlertDescription>
            </Alert>
          )}
          <pre className="rounded-md border bg-muted/50 p-3 font-mono text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {prompt.content}
          </pre>
        </div>
        <DialogFooter className="border-t px-6 py-4 sm:justify-between">
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost">
              <Link to={`/prompts/${prompt.id}`}>
                <Icon name="pencil" play="hover" aria-hidden="true" className={ICON_TONE.amber} />
                Edit
              </Link>
            </Button>
            <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => onDelete(prompt)}>
              <Icon name="trash-2" play="hover" aria-hidden="true" />
              Delete
            </Button>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Close
              </Button>
            </DialogClose>
            <CopyButton
              ref={hasVariables ? undefined : defaultRef}
              variant={hasVariables ? 'outline' : 'default'}
              text={prompt.content}
              label={`Copy "${prompt.title.trim()}"`}
              message={copiedMessage(missing)}
              onCopied={() => onOpenChange(false)}
            >
              Copy
            </CopyButton>
            {hasVariables && (
              <Button ref={defaultRef} type="button" onClick={onFillAndCopy}>
                <Icon name="braces" aria-hidden="true" />
                Fill and copy
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

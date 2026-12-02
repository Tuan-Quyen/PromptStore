import { AlertTriangle, Braces, Copy, Folder, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { CopyButton, copyText } from '@/components/CopyButton'
import { FavoriteToggle } from '@/components/FavoriteToggle'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { parseTemplate } from '@/features/prompts/template/template'
import { copiedMessage } from '@/features/library'
import type { PromptListItem } from './api'
import { QuickUseDialog } from './QuickUseDialog'
import { useMissingRefs } from './useMissingRefs'

const REVEAL =
  'opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:none)]:opacity-100'

/** The card shows a short excerpt; a 100,000-character prompt must not become 100,000 characters of DOM. */
const EXCERPT_CHARS = 400

type Props = {
  prompt: PromptListItem
  /** Absent while categories load or when the prompt has none (PROM-E11): then no chip. */
  categoryName?: string
  onToggleFavorite: (prompt: PromptListItem, next: boolean) => void
  /** `opener` is the menu button, where focus returns if the dialog is cancelled. */
  onDelete: (prompt: PromptListItem, opener: HTMLElement | null) => void
}

/**
 * Prompt card (S-List). The title button's hit area covers the whole card; the buttons sit above it. Activating the
 * card copies the stored `content` (PQU-AC1), or for a template with variables opens the quick-use dialog (PQU-AC2);
 * Edit lives in the More menu. Copy puts the stored `content` on the clipboard (PROM-AC14); a prompt with missing
 * Library references says so in a badge and in the Copy toast, and still copies in full (LIB-AC17).
 */
export function PromptCard({ prompt, categoryName, onToggleFavorite, onDelete }: Props) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const missing = useMissingRefs(prompt.refs ?? [])
  // Set when a menu item opened the dialog: the dialog, not the menu, then decides where focus goes.
  const openedDialog = useRef(false)
  const activatorRef = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const [quickUse, setQuickUse] = useState(false)
  // A template with no variable has nothing to fill in: it copies like a plain prompt (PQU-AC1).
  const hasVariables = useMemo(
    () => prompt.is_template && parseTemplate(prompt.content).length > 0,
    [prompt.is_template, prompt.content],
  )

  function activate() {
    if (hasVariables) setQuickUse(true)
    else void copyText(prompt.content, copiedMessage(missing))
  }

  return (
    <Card className="group/card relative min-w-0 cursor-pointer gap-3 p-4 transition-[border-color,box-shadow] hover:border-foreground/20 hover:shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 text-sm leading-5 font-semibold [overflow-wrap:anywhere]">
          <button
            ref={activatorRef}
            type="button"
            className="cursor-pointer rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-offset-2 focus-visible:after:ring-offset-background"
            aria-describedby={hintId}
            aria-haspopup={hasVariables ? 'dialog' : undefined}
            onClick={activate}
          >
            {prompt.title}
          </button>
        </h2>
        <div className="relative z-10 flex shrink-0 items-center">
          <FavoriteToggle
            pressed={prompt.is_favorite}
            title={prompt.title}
            data-star-for={prompt.id}
            className="opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100 aria-pressed:opacity-100"
            // The kit's prop type also admits the DOM `onToggle` event (not omitted from the Button props); it passes a boolean.
            onToggle={(next) => onToggleFavorite(prompt, next === true)}
          />
          <CopyButton text={prompt.content} label={`Copy "${prompt.title}"`} message={copiedMessage(missing)}
            className="opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={triggerRef}
                type="button"
                variant="ghost"
                size="icon-sm"
                className="opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
                aria-label={`More actions for "${prompt.title}"`}
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                if (!openedDialog.current) triggerRef.current?.focus()
                openedDialog.current = false
              }}
            >
              <DropdownMenuItem asChild>
                <Link to={`/prompts/${prompt.id}`}>
                  <Pencil aria-hidden="true" />
                  Edit
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  openedDialog.current = true
                  onDelete(prompt, triggerRef.current)
                }}
              >
                <Trash2 aria-hidden="true" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {prompt.description && (
        <p className="line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">{prompt.description}</p>
      )}
      <p className="line-clamp-3 rounded-md border border-border/60 bg-muted/50 px-2.5 py-2 font-mono text-xs leading-5 text-muted-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">
        {prompt.content.slice(0, EXCERPT_CHARS)}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        {categoryName && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <Folder aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{categoryName}</span>
          </span>
        )}
        {missing > 0 && (
          <Badge variant="outline" className="border-warning text-warning">
            <AlertTriangle aria-hidden="true" />
            {missing} missing
          </Badge>
        )}
        {prompt.is_template && (
          <Badge variant="outline">
            <Braces aria-hidden="true" />
            Template
          </Badge>
        )}
        <span id={hintId} className={`ml-auto inline-flex items-center gap-1 ${REVEAL}`}>
          {hasVariables ? <Braces aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
          {hasVariables ? 'Click to fill and copy' : 'Click to copy'}
        </span>
      </div>
      {quickUse && (
        <QuickUseDialog
          prompt={prompt}
          missing={missing}
          onOpenChange={setQuickUse}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            activatorRef.current?.focus()
          }}
        />
      )}
    </Card>
  )
}

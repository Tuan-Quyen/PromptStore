import { AlertTriangle, Braces, Folder, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { CopyButton } from '@/components/CopyButton'
import { FavoriteToggle } from '@/components/FavoriteToggle'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { RippleLayer } from '@/components/RippleLayer'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { copiedMessage } from '@/features/library'
import { ICON_TONE } from '@/lib/iconTone'
import type { PromptListItem } from './api'
import { PromptDetailDialog } from './PromptDetailDialog'
import { QuickUseDialog } from './QuickUseDialog'
import { useMissingRefs } from './useMissingRefs'

/** The card shows a short excerpt; a 100,000-character prompt must not become 100,000 characters of DOM. */
const EXCERPT_CHARS = 400

/** Multi-select state the list page owns; `shiftKey` asks for a range from the last ticked card. */
export type CardSelection = {
  selected: boolean
  /** Some card is ticked: every box shows, not only on hover. */
  anySelected: boolean
  onSelect: (prompt: PromptListItem, shiftKey: boolean) => void
}

type Props = {
  prompt: PromptListItem
  selection?: CardSelection
  /** Absent while categories load or when the prompt has none (PROM-E11): then no chip. */
  categoryName?: string
  onToggleFavorite: (prompt: PromptListItem, next: boolean) => void
  /** `opener` is the menu button, where focus returns if the dialog is cancelled. */
  onDelete: (prompt: PromptListItem, opener: HTMLElement | null) => void
}

/**
 * Prompt card (S-List). The title button's hit area covers the whole card; the buttons sit above it. Activating the
 * card opens the detail dialog, which copies nothing by itself (UISET-AC3); Fill and copy there opens the quick-use
 * dialog for a template with variables (PQU-AC2). Edit lives in the More menu. Copy puts the stored `content` on the clipboard (PROM-AC14); a prompt with missing
 * Library references says so in a badge and in the Copy toast, and still copies in full (LIB-AC17).
 */
export function PromptCard({ prompt, selection, categoryName, onToggleFavorite, onDelete }: Props) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const missing = useMissingRefs(prompt.refs ?? [])
  // Set when a menu item opened the dialog: the dialog, not the menu, then decides where focus goes.
  const openedDialog = useRef(false)
  const activatorRef = useRef<HTMLButtonElement>(null)
  const [detail, setDetail] = useState(false)
  const [quickUse, setQuickUse] = useState(false)
  // Set when the detail hands over to another dialog: that dialog, not the card, then decides where focus goes.
  const handedOver = useRef(false)
  return (
    <Card
      className={`group/card relative isolate min-w-0 cursor-pointer gap-3 p-4 transition-[border-color,box-shadow] hover:border-foreground/20 hover:shadow-sm ${selection?.selected ? 'border-primary hover:border-primary' : ''}`}
    >
      {!selection?.selected && <RippleLayer fillClassName="text-accent" />}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-1">
        {selection && (
          // 16 px box in a 24 px hit area; above the title button's full-card hit area.
          <span className="relative z-10 -mt-0.5 -ml-1 flex size-6 shrink-0 items-center justify-center">
            <Checkbox
              checked={selection.selected}
              aria-label={`Select "${prompt.title}"`}
              className={
                selection.selected || selection.anySelected
                  ? undefined
                  : 'opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:none)]:opacity-100'
              }
              onClick={(event) => selection.onSelect(prompt, event.shiftKey)}
            />
          </span>
        )}
        <h2 className="min-w-0 text-sm leading-5 font-semibold [overflow-wrap:anywhere]">
          <button
            ref={activatorRef}
            type="button"
            className="cursor-pointer rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-offset-2 focus-visible:after:ring-offset-background"
            aria-haspopup="dialog"
            onClick={() => setDetail(true)}
          >
            {prompt.title}
          </button>
        </h2>
        </div>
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
                  <Pencil aria-hidden="true" className={ICON_TONE.amber} />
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
            <Folder aria-hidden="true" className={`size-3.5 shrink-0 ${ICON_TONE.amber}`} />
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
      </div>
      {detail && (
        <PromptDetailDialog
          prompt={prompt}
          missing={missing}
          categoryName={categoryName}
          onOpenChange={setDetail}
          onToggleFavorite={onToggleFavorite}
          onDelete={(p) => {
            handedOver.current = true
            setDetail(false)
            onDelete(p, activatorRef.current)
          }}
          onFillAndCopy={() => {
            handedOver.current = true
            setDetail(false)
            setQuickUse(true)
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (!handedOver.current) activatorRef.current?.focus()
            handedOver.current = false
          }}
        />
      )}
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

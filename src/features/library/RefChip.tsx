import { Icon } from '@/components/Icon'
import type { PromptRef } from '@shared/library'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const TYPE_ICON = { command: 'square-slash', skill: 'book-open', mcp: 'plug' } as const
/** Type word for screen readers. */
const REF_TYPE_WORD = { command: 'command', skill: 'skill', mcp: 'MCP server' } as const

/**
 * One reference label everywhere (design "Reference labels"): command `/plugin:name` mono, plugin skill
 * `name · plugin`, skill `name`, connector `name · MCP`. Disk text renders as plain text (LIB-E12).
 */
export function RefLabel({ reference, className }: { reference: PromptRef; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      <Icon name={TYPE_ICON[reference.type]} aria-hidden="true" play="hover" className="size-3.5 shrink-0" />
      <span className="sr-only">{REF_TYPE_WORD[reference.type]} </span>
      {reference.type === 'command' ? (
        <span className="truncate font-mono">{reference.plugin ? `/${reference.plugin}:${reference.name}` : `/${reference.name}`}</span>
      ) : (
        <span className="truncate">
          {reference.name}
          {reference.type === 'skill' && reference.plugin && <span className="text-muted-foreground"> · {reference.plugin}</span>}
          {reference.type === 'mcp' && <span className="text-muted-foreground"> · MCP</span>}
        </span>
      )}
    </span>
  )
}

type Props = {
  reference: PromptRef
  /** The item is gone from the Library (LIB-AC17): warning style and a visible "missing". */
  missing?: boolean
  /** Shows the remove button. */
  onRemove?: () => void
  className?: string
}

/** A Library reference chip: editor, Generator idea, session panel and result share it. */
export function RefChip({ reference, missing = false, onRemove, className }: Props) {
  return (
    <Badge
      variant="outline"
      data-icon-host
      className={cn('max-w-full gap-1.5 py-1 text-sm', missing && 'border-warning text-warning', className)}
    >
      <RefLabel reference={reference} />
      {missing && (
        <>
          <Icon name="triangle-exclamation-point" aria-hidden="true" play="hover" className="size-3.5 shrink-0" />
          <span>missing</span>
        </>
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove reference "${reference.name}"${reference.plugin && reference.type !== 'mcp' ? ` (${reference.plugin})` : ''}`}
          onClick={onRemove}
          className="-mr-1 rounded-full p-0.5 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden"
        >
          <Icon name="x" aria-hidden="true" play="hover" className="size-3" />
        </button>
      )}
    </Badge>
  )
}

import { Icon } from '@/components/Icon'
import { Badge } from '@/components/ui/badge'
import { CHIP_BORDER_CLASS, CHIP_COUNT_CLASS, CHIP_PRESSED_CLASS } from '@/lib/chip'
import { cn } from '@/lib/utils'

type Props = {
  /** The tag as stored (lowercase). */
  tag: string
  /** Makes the chip a filter toggle named "Filter by tag <tag>". */
  onSelect?: (tag: string) => void
  /** Filter state, only meaningful with `onSelect`. */
  pressed?: boolean
  /** Rows left if this chip is on, shown after the name. */
  count?: number
  /** Adds a × named "Remove tag <tag>" (the tag field). */
  onRemove?: (tag: string) => void
  /** `filter` = the facet chip (32px, 14px), the default with `onSelect`; `compact` = the small chip of a card or the detail (24px target). */
  size?: 'filter' | 'compact'
  className?: string
}

/** One tag as a chip, the same look in the card, the detail dialog, the facet bar and the tag field (UIMF). Presentational: the caller owns every state. */
export function TagChip({ tag, onSelect, pressed, count, onRemove, size, className }: Props) {
  const filterSize = (size ?? (onSelect ? 'filter' : 'compact')) === 'filter'
  const label = (
    <span className="max-w-40 truncate" title={tag}>
      {tag}
    </span>
  )
  const body = onSelect ? (
    <button
      type="button"
      aria-label={`Filter by tag ${tag}`}
      aria-pressed={pressed ?? false}
      onClick={() => onSelect(tag)}
      className={cn(
        // The button is the chip: it carries the padding, so the whole chip is the click target.
        'inline-flex h-full min-w-0 flex-1 items-center justify-center gap-1 rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        filterSize ? 'px-2.5' : 'min-h-6 px-2',
      )}
    >
      {label}
      {count !== undefined && <span className={CHIP_COUNT_CLASS}>{count}</span>}
    </button>
  ) : (
    label
  )
  return (
    <Badge
      variant="outline"
      data-slot="tag-chip"
      data-pressed={onSelect ? (pressed ?? false) : undefined}
      className={cn(
        // One look for every chip (border, fill, pressed); only the size differs.
        CHIP_BORDER_CLASS,
        'bg-control inset-shadow-glass',
        filterSize ? 'h-8 gap-1 text-sm' : onSelect && 'min-h-6',
        filterSize && !onSelect && 'px-2.5',
        onSelect && 'gap-0 p-0',
        pressed && CHIP_PRESSED_CLASS,
        className,
      )}
    >
      {body}
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove tag ${tag}`}
          onClick={() => onRemove(tag)}
          className="-mr-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="x" aria-hidden play="hover" className="size-3" />
        </button>
      )}
    </Badge>
  )
}

import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'

type Props = {
  count: number
  total: number
  /** Every row is ticked; defaults to `count === total`. */
  allSelected?: boolean
  onToggleAll: () => void
  onClear: () => void
  onDelete: (opener: HTMLElement) => void
  /** Shown with `onRemoveTags` before Delete selected; the button is the opener, so focus can return to it. */
  onAddTags?: (opener: HTMLElement) => void
  onRemoveTags?: (opener: HTMLElement) => void
  /** Why Delete selected is off right now; shown beside the button. */
  disabledReason?: string
}

/** Sticky bar over a list while rows are ticked: count, select-all tri-state, Clear selection, Delete selected. Optional Add tags and Remove tags come first; the bar wraps when narrow. */
export function SelectionBar({ count, total, allSelected = count === total, onToggleAll, onClear, onDelete, onAddTags, onRemoveTags, disabledReason }: Props) {
  return (
    <div className="sticky top-0 z-20 mb-4 flex animate-in flex-wrap items-center gap-3 rounded-lg border bg-popover px-3 py-2 shadow-md inset-shadow-glass backdrop-blur-2xl backdrop-saturate-150 duration-(--motion-duration-base) ease-out fade-in-0 slide-in-from-top-(--motion-shift)">
      <Checkbox
        checked={allSelected ? true : 'indeterminate'}
        aria-label={`Select all ${total}`}
        onClick={onToggleAll}
      />
      <p role="status" className="text-sm tabular-nums">
        {count} selected
      </p>
      {!allSelected && (
        <Button type="button" variant="ghost" size="sm" onClick={onToggleAll}>
          Select all
        </Button>
      )}
      <Button type="button" variant="ghost" size="sm" onClick={onClear}>
        Clear selection
      </Button>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {disabledReason && <span className="text-xs text-muted-foreground">{disabledReason}</span>}
        {onAddTags && (
          <Button type="button" variant="outline" size="sm" onClick={(event) => onAddTags(event.currentTarget)}>
            <Icon name="plus" play="hover" aria-hidden="true" />
            Add tags
          </Button>
        )}
        {onRemoveTags && (
          <Button type="button" variant="outline" size="sm" onClick={(event) => onRemoveTags(event.currentTarget)}>
            <Icon name="minus" play="hover" aria-hidden="true" />
            Remove tags
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabledReason !== undefined}
          className="border-destructive text-destructive"
          onClick={(event) => onDelete(event.currentTarget)}
        >
          <Icon name="trash-2" play="hover" aria-hidden="true" />
          Delete selected
        </Button>
      </div>
    </div>
  )
}

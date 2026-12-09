import { Trash2 } from 'lucide-react'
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
  /** Why Delete selected is off right now; shown beside the button. */
  disabledReason?: string
}

/** Sticky bar over a list while rows are ticked: count, select-all tri-state, Clear selection, Delete selected. */
export function SelectionBar({ count, total, allSelected = count === total, onToggleAll, onClear, onDelete, disabledReason }: Props) {
  return (
    <div className="sticky top-0 z-20 mb-4 flex items-center gap-3 rounded-lg border bg-popover px-3 py-2 shadow-xs backdrop-blur-2xl">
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
      {disabledReason && <span className="ml-auto text-xs text-muted-foreground">{disabledReason}</span>}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabledReason !== undefined}
        className={`border-destructive text-destructive ${disabledReason ? '' : 'ml-auto'}`}
        onClick={(event) => onDelete(event.currentTarget)}
      >
        <Trash2 aria-hidden="true" />
        Delete selected
      </Button>
    </div>
  )
}

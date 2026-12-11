import { Icon } from '@/components/Icon'
import { useState } from 'react'
import { RippleLayer } from '@/components/RippleLayer'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import type { LibraryRow, LibraryView, TypeFilter } from './model'

const REVEAL =
  'opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100'

type EntryProps = {
  /** Position in its section; sets the enter stagger (capped at 8). */
  index: number
  row: LibraryRow
  selected: boolean
  /** Ticked row ids. */
  ticked: ReadonlySet<string>
  onSelect: (id: string) => void
  onToggle: (id: string, shiftKey: boolean) => void
  onDelete: (row: LibraryRow, opener: HTMLElement) => void
}

/** One list row: checkbox, the row button, and Delete. Box and trash show on hover or focus. */
function Entry({ index, row, selected, ticked, onSelect, onToggle, onDelete }: EntryProps) {
  const checked = ticked.has(row.id)
  return (
    <li
      data-icon-host
      className="flex animate-in fade-in-0 fill-mode-backwards duration-(--motion-duration-base) [--tw-enter-translate-y:var(--motion-shift)]"
      style={{ animationDelay: `calc(${Math.min(index, 8)} * var(--motion-stagger))` }}
    >
      <div className="group/row flex min-w-0 flex-1 items-start gap-1">
        <Checkbox
          checked={checked}
          aria-label={`Select "${row.name}"`}
          onClick={(event) => onToggle(row.id, event.shiftKey)}
          className={cn('mt-3 ml-1', !checked && ticked.size === 0 && REVEAL)}
        />
        <button
          type="button"
          aria-current={selected ? 'true' : undefined}
          onClick={() => onSelect(row.id)}
          className={cn(
            'relative isolate flex min-w-0 flex-1 flex-col gap-1 rounded-md px-3 py-2 text-left outline-none motion-reduce:hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            selected && 'bg-accent shadow-xs ring-1 ring-border',
          )}
        >
          {!selected && <RippleLayer fillClassName="text-accent/60" />}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-mono text-sm font-medium">
              {row.type === 'command' && row.plugin ? `/${row.plugin}:${row.name}` : row.name}
            </span>
            {row.plugin && <Badge variant="secondary">{row.plugin}</Badge>}
          </span>
          {row.description ? (
            <span className="truncate text-sm text-muted-foreground">{row.description}</span>
          ) : (
            <span className="text-sm text-muted-foreground italic">No description</span>
          )}
        </button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete "${row.name}" from the Library`}
          data-library-trash={row.id}
          className={cn('mt-1.5 text-muted-foreground hover:text-destructive', REVEAL)}
          onClick={(event) => onDelete(row, event.currentTarget)}
        >
          <Icon name="trash-2" aria-hidden="true" play="hover" />
        </Button>
      </div>
    </li>
  )
}

type Props = {
  view: LibraryView
  /**
   * Totals of the whole filtered view, for the headings, when `view` holds only one page of it. With `counts`, a
   * section with no rows on this page is not shown (unless a single type is filtered); without, both always show.
   */
  counts?: { commands: number; skills: number }
  /** Show only this type's section; default all three. */
  type?: TypeFilter
  selectedId: string | null
  onSelect: (id: string) => void
  ticked: ReadonlySet<string>
  /** `shiftKey`: the click asks for a range from the last ticked row. */
  onToggle: (id: string, shiftKey: boolean) => void
  onDelete: (row: LibraryRow, opener: HTMLElement) => void
}

/** The list pane (S-Library): Commands and Skills, each an `h2` with its total (LMAN-AC19); `view` is the rows to list. */
export function LibraryList({ view, counts, type = 'all', selectedId, onSelect, ticked, onToggle, onDelete }: Props) {
  const sections = [
    { id: 'library-commands', type: 'command', title: 'Commands', rows: view.commands, total: counts?.commands ?? view.commands.length },
    { id: 'library-skills', type: 'skill', title: 'Skills', rows: view.skills, total: counts?.skills ?? view.skills.length },
  ].filter((section) => (type === 'all' ? !counts || section.rows.length > 0 : section.type === type))
  // Collapse is plain UI state (not persisted); it only hides rows, so ticks and the open detail are unaffected.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const toggleSection = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  return (
    <div className="space-y-6">
      {sections.map(({ id, title, rows, total }) => {
        const open = !collapsed.has(id)
        return (
          <section key={id} aria-labelledby={id}>
            <h2 id={id} tabIndex={-1} className="outline-none mb-1 text-xs font-medium text-muted-foreground">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`${id}-rows`}
                onClick={() => toggleSection(id)}
                className="flex w-full items-center gap-1 rounded-md px-3 py-1 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="chevron-down"
                  aria-hidden="true" play="hover"
                  className={cn('size-3.5 shrink-0 transition-transform motion-reduce:transition-none', !open && '-rotate-90')}
                />
                {title} ({total})
              </button>
            </h2>
            <ul id={`${id}-rows`} hidden={!open} className="space-y-1">
              {rows.map((row, index) => (
                <Entry
                  index={index}
                  key={row.id}
                  row={row}
                  selected={selectedId === row.id}
                  ticked={ticked}
                  onSelect={onSelect}
                  onToggle={onToggle}
                  onDelete={onDelete}
                />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Check, Library } from 'lucide-react'
import { LIBRARY_MAX_ITEMS_PER_TURN, refKey, referenceText, type LibraryItemInput, type PromptRef } from '@shared/library'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { useLibrary } from './hooks'
import { buildLibraryView, type LibraryRow } from './model'
import { RefLabel } from './RefChip'

type CommonProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type SingleProps = CommonProps & {
  mode: 'single'
  /** Called with the picked item; the picker closes after it. */
  onPick: (item: LibraryItemInput) => void
  /** False when inserting `text` would pass the content limit (LIB-E9): nothing is inserted, the picker stays open. */
  canInsert?: (text: string) => boolean
}

type MultiProps = CommonProps & {
  mode: 'multi'
  /** The items already chosen when the picker opens. */
  selected?: readonly LibraryItemInput[]
  /** Called with the chosen items on Done. */
  onDone: (items: LibraryItemInput[]) => void
}

export type LibraryPickerProps = SingleProps | MultiProps

const toItem = (row: LibraryRow): LibraryItemInput => ({
  type: row.type as PromptRef['type'],
  plugin: row.plugin,
  name: row.name,
  description: row.description,
})

type Section = { key: string; heading: string; rows: LibraryRow[] }

/** Groups for the picker (design S-Picker): Commands, Skills, Connectors; an empty one is left out. */
function sectionsOf(rows: readonly LibraryRow[]): Section[] {
  const view = buildLibraryView(rows)
  return [
    { key: 'commands', heading: 'Commands', rows: view.commands },
    { key: 'skills', heading: 'Skills', rows: view.skills },
    { key: 'mcp', heading: 'Connectors', rows: view.connectors },
  ].filter((section) => section.rows.length > 0)
}

/** The Library list in a dialog: single (insert one reference) or multi (choose up to 10 for the Generator). */
export function LibraryPicker(props: LibraryPickerProps) {
  const { open, onOpenChange } = props
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {/* Mounted only while open, so search, highlight and choices reset on every open. */}
        <PickerBody {...props} />
      </DialogContent>
    </Dialog>
  )
}

function PickerBody(props: LibraryPickerProps) {
  const { mode, onOpenChange } = props
  const library = useLibrary()
  const [search, setSearch] = useState('')
  const [highlight, setHighlight] = useState('')
  const [tooLong, setTooLong] = useState(false)
  const [chosen, setChosen] = useState<LibraryItemInput[]>(() => (props.mode === 'multi' ? [...(props.selected ?? [])] : []))

  const rows = library.data
  const sections = useMemo(() => (rows ? sectionsOf(rows) : []), [rows])
  const chosenKeys = new Set(chosen.map(refKey))
  const full = chosen.length >= LIBRARY_MAX_ITEMS_PER_TURN
  const highlighted = rows?.find((row) => row.id === highlight)

  function pick(row: LibraryRow) {
    const item = toItem(row)
    if (props.mode === 'single') {
      if (props.canInsert && !props.canInsert(referenceText(item))) {
        setTooLong(true)
        return
      }
      props.onPick(item)
      onOpenChange(false)
      return
    }
    const key = refKey(item)
    setChosen((now) => (now.some((c) => refKey(c) === key) ? now.filter((c) => refKey(c) !== key) : [...now, item]))
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{mode === 'single' ? 'Insert from Library' : 'Choose Library items'}</DialogTitle>
        <DialogDescription className="sr-only">Search the Library, move with the arrow keys and press Enter to choose.</DialogDescription>
      </DialogHeader>

      {library.isPending ? (
        <div aria-busy="true" aria-label="Loading Library" className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : !rows ? (
        <ErrorState title="Couldn't load the Library" onRetry={() => void library.refetch()} retrying={library.isFetching} />
      ) : sections.length === 0 ? (
        <EmptyState
          icon={Library}
          title="Nothing in the Library yet"
          hint="Add commands, skills and connectors on the Library page."
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/library">Open Library</Link>
            </Button>
          }
        />
      ) : (
        <Command label="Library items" value={highlight} onValueChange={setHighlight} className="rounded-md border">
          <CommandInput
            aria-label="Search Library items"
            placeholder="Search Library items"
            autoFocus
            value={search}
            onValueChange={(value) => {
              setSearch(value)
              setTooLong(false)
            }}
          />
          <CommandList className="max-h-[60vh]">
            <CommandEmpty>{`No items match "${search.trim()}"`}</CommandEmpty>
            {sections.map((section) => (
              <CommandGroup key={section.key} heading={section.heading}>
                {section.rows.map((row) => {
                  const item = toItem(row)
                  const isChosen = chosenKeys.has(refKey(item))
                  // At the limit only the chosen ones stay clickable, so they can be unchosen.
                  const disabled = mode === 'multi' && full && !isChosen
                  return (
                    <CommandItem
                      key={row.id}
                      value={row.id}
                      keywords={[row.name, row.plugin, row.description ?? '']}
                      disabled={disabled}
                      data-chosen={mode === 'multi' ? isChosen : undefined}
                      onSelect={() => pick(row)}
                      className="flex-wrap"
                    >
                      <RefLabel reference={item} />
                      {mode === 'multi' && isChosen && (
                        <>
                          <Check aria-hidden="true" className="ml-auto order-last text-primary" />
                          <span className="sr-only">selected</span>
                        </>
                      )}
                      {row.description && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{row.description}</span>}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      )}

      {tooLong && (
        <p role="alert" className="text-sm text-destructive">
          Can't insert. Use 100,000 characters or fewer.
        </p>
      )}

      {props.mode === 'single' ? (
        <p aria-live="polite" className="min-h-5 truncate font-mono text-xs text-muted-foreground">
          {highlighted ? `Inserts: ${referenceText(toItem(highlighted))}` : ''}
        </p>
      ) : (
        <DialogFooter className="items-center sm:justify-between">
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {full ? `Limit reached: ${LIBRARY_MAX_ITEMS_PER_TURN} items` : `${chosen.length} of ${LIBRARY_MAX_ITEMS_PER_TURN} selected`}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                props.onDone(chosen)
                onOpenChange(false)
              }}
            >
              Done
            </Button>
          </div>
        </DialogFooter>
      )}
    </>
  )
}

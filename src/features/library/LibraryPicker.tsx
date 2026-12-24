import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { referenceText, type LibraryItemInput } from '@shared/library'
import { BridgeError } from '@/lib/bridge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { useLibraryScan } from './hooks'
import { flattenScan, type LibraryRow } from './model'
import { RefLabel } from './RefChip'

export type LibraryPickerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called with the picked item; the picker closes after it. */
  onPick: (item: LibraryItemInput) => void
  /** False when inserting `text` would pass the content limit (LIB-E9): nothing is inserted, the picker stays open. */
  canInsert?: (text: string) => boolean
  onCloseAutoFocus?: (event: Event) => void
}

const toItem = (row: LibraryRow): LibraryItemInput => ({
  type: row.type,
  plugin: row.plugin,
  name: row.name,
  description: row.description,
})

type Section = { key: string; heading: string; rows: LibraryRow[] }

/** Groups for the picker (ST12): your Skills; one group per plugin (commands, then skills); MCP servers. Empty ones are left out. */
function sectionsOf(rows: readonly LibraryRow[]): Section[] {
  const plugins = [...new Set(rows.filter((r) => r.type !== 'mcp' && r.plugin).map((r) => r.plugin))].sort((a, b) => a.localeCompare(b))
  return [
    {
      key: 'skills',
      heading: 'Skills',
      rows: rows.filter((r) => r.type === 'skill' && !r.plugin),
    },
    ...plugins.map((plugin) => ({
      key: `plugin:${plugin}`,
      heading: `Plugin · ${plugin}`,
      rows: rows.filter((r) => r.type !== 'mcp' && r.plugin === plugin),
    })),
    {
      key: 'mcp',
      heading: 'MCP servers',
      rows: rows.filter((r) => r.type === 'mcp'),
    },
  ].filter((section) => section.rows.length > 0)
}

/** What to do about a failed scan, by the bridge's error code (design copy). */
function failureHint(error: unknown): string {
  const code = error instanceof BridgeError ? error.code : ''
  if (code === 'not_configured') return 'Connect the bridge in Settings, then retry.'
  if (code === 'unreachable') return 'Start the bridge on this machine, then retry.'
  if (code === 'unauthorized' || code === 'forbidden') return 'Check the bridge connection in Settings, then retry.'
  return 'Restart the bridge so it matches this app, then retry.'
}

/** The Library scan in a dialog: pick one item to insert as a reference (ADR-0022). */
export function LibraryPicker(props: LibraryPickerProps) {
  const { open, onOpenChange, onCloseAutoFocus } = props
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" onCloseAutoFocus={onCloseAutoFocus}>
        {/* Mounted only while open, so search and highlight reset on every open. */}
        <PickerBody {...props} />
      </DialogContent>
    </Dialog>
  )
}

function PickerBody({ onOpenChange, onPick, canInsert }: LibraryPickerProps) {
  const scan = useLibraryScan()
  const [search, setSearch] = useState('')
  const [highlight, setHighlight] = useState('')
  const [tooLong, setTooLong] = useState(false)

  const rows = useMemo(() => (scan.data ? flattenScan(scan.data) : undefined), [scan.data])
  const sections = useMemo(() => (rows ? sectionsOf(rows) : []), [rows])
  const incomplete = !!scan.data && (scan.data.truncated || scan.data.skipped.length > 0)
  const highlighted = rows?.find((row) => row.id === highlight)

  function pick(row: LibraryRow) {
    const item = toItem(row)
    if (canInsert && !canInsert(referenceText(item))) {
      setTooLong(true)
      return
    }
    onPick(item)
    onOpenChange(false)
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Insert from Library</DialogTitle>
        <DialogDescription className="sr-only">Search the Library, move with the arrow keys and press Enter to choose.</DialogDescription>
      </DialogHeader>

      {scan.isPending ? (
        <div aria-busy="true" aria-label="Scanning…" className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : !rows ? (
        <ErrorState
          title="Couldn't reach the bridge"
          description={failureHint(scan.error)}
          onRetry={() => void scan.refetch()}
          retrying={scan.isFetching}
        />
      ) : sections.length === 0 ? (
        <EmptyState
          icon="library"
          title="Nothing installed for your user"
          hint="Install a skill, plugin or MCP server for your user in Claude Code, then scan again."
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/library">Open Library</Link>
            </Button>
          }
        />
      ) : (
        <>
          {incomplete && <p className="text-xs text-muted-foreground">Some items couldn't be read. Open Library for details.</p>}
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
                    return (
                      <CommandItem
                        key={row.id}
                        value={row.id}
                        keywords={[row.name, row.plugin, row.description ?? '']}
                        onSelect={() => pick(row)}
                        className="flex-wrap"
                      >
                        <RefLabel reference={item} />
                        {row.disabled && <Badge variant="outline">Turned off</Badge>}
                        {row.description && (
                          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{row.description}</span>
                        )}
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </>
      )}

      {tooLong && (
        <p role="alert" className="text-sm text-destructive">
          Can't insert. Use 100,000 characters or fewer.
        </p>
      )}

      <p aria-live="polite" className="min-h-5 truncate font-mono text-xs text-muted-foreground">
        {highlighted ? `Inserts: ${referenceText(toItem(highlighted))}` : ''}
      </p>
    </>
  )
}

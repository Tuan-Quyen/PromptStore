import { Icon } from '@/components/Icon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { SelectionBar } from '@/components/SelectionBar'
import { Pager } from '@/components/Pager'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { Toggle } from '@/components/ui/toggle'
import { pageCount } from '@/lib/pagination'
import { useLibrary, useLibraryPage } from './hooks'
import { AddItemDialog } from './AddItemDialog'
import { DeleteLibraryItemsDialog } from './DeleteLibraryItemsDialog'
import { ImportDialog } from './ImportDialog'
import { LibraryDetail } from './LibraryDetail'
import { LibraryList } from './LibraryList'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CHIP_CLASS, CHIP_COUNT_CLASS } from '@/lib/chip'
import { pluginCounts, splitPage, type LibraryRow, type TypeFilter } from './model'

/** The search request waits this long after the last keystroke (the field itself updates at once). */
export const SEARCH_DEBOUNCE_MS = 300
const SKELETON_SECTIONS = 3
const SKELETON_ROWS = 3

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function isTypingTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function ListSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading the Library">
      {Array.from({ length: SKELETON_SECTIONS }, (_, section) => (
        <div key={section} className="space-y-2">
          <Skeleton className="h-4 w-24" />
          {Array.from({ length: SKELETON_ROWS }, (_, row) => (
            <Skeleton key={row} className="h-12 w-full" />
          ))}
        </div>
      ))}
    </div>
  )
}

type Deleting = { items: LibraryRow[]; opener: HTMLElement | null }

/** Where focus goes after a single row's delete: the next row's trash in its section, else the section heading. */
type FocusAfter = { trashOf: string | null; headingId: string | null }

function focusAfterRowDelete(trash: HTMLElement): FocusAfter {
  const section = trash.closest('section')
  const own = trash.closest('li')
  const next = [...(section?.querySelectorAll<HTMLElement>('[data-library-trash]') ?? [])].find(
    (el) => trash.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !own?.contains(el),
  )
  return { trashOf: next?.dataset.libraryTrash ?? null, headingId: section?.querySelector('h2')?.id ?? null }
}

const focusHeading = () => document.querySelector<HTMLElement>('#main-content h1')?.focus()

/**
 * Library (S-Library, `/library?item=<id>`): the admin's own list of commands and skills (LMAN-AC1).
 * Items are added by dropping files or a GitHub plugin (AddItemDialog, same on every build); "Import from Claude" copies items from your Claude setup in once and exists
 * only in the bridge build (LMAN-AC9). Rows can be deleted one by one or ticked and deleted together behind one confirm;
 * the selection is cleared when the search changes. The list is the admin's own rows (RLS).
 */
export function LibraryPage() {
  const library = useLibrary()
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('item')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [type, setType] = useState<TypeFilter>('all')
  const [chosenPlugins, setPlugins] = useState<readonly string[]>([])
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [deleting, setDeleting] = useState<Deleting | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [anchorId, setAnchorId] = useState<string | null>(null)
  // What the open delete dialog needs when it closes (read after it has unmounted): did anything go, and where focus lands.
  const closing = useRef({ deleted: false, after: null as FocusAfter | null, opener: null as HTMLElement | null })
  // The selection is ids of the rows in view: a new search drops it.
  // A chip that left the Library (its last row was deleted) no longer filters: only plugins still present count.
  const plugins = useMemo(() => {
    const present = new Set(pluginCounts(library.data ?? []).map((c) => c.plugin))
    const kept = chosenPlugins.filter((p) => present.has(p))
    return kept.length === chosenPlugins.length ? chosenPlugins : kept
  }, [library.data, chosenPlugins])
  // The request follows the search 300 ms after the last keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])
  // A new filter goes back to page 1; any change of filter or page drops the ticks.
  const [seen, setSeen] = useState({ search, type, plugins, page })
  if (seen.search !== search || seen.type !== type || seen.plugins !== plugins) {
    setSeen({ search, type, plugins, page: 1 })
    setPage(1)
    if (ticked.size) setTicked(new Set())
    setAnchorId(null)
  } else if (seen.page !== page) {
    setSeen({ ...seen, page })
    if (ticked.size) setTicked(new Set())
    setAnchorId(null)
  }
  const searchInput = useRef<HTMLInputElement>(null)
  const listPane = useRef<HTMLDivElement>(null)

  // The full list feeds the chips, the detail pane and the dialogs; the list pane shows one server page.
  const rows = library.data
  const paged = useLibraryPage({ q: search, type, plugins, page })
  const data = paged.data
  // The api serves the last page when the asked one is past the end (a delete emptied it): follow it.
  if (data && !paged.isPlaceholderData && data.page !== page) setPage(data.page)
  const view = useMemo(() => ({ ...splitPage(data?.rows ?? []), matches: data?.total ?? 0 }), [data])
  const chips = useMemo(() => pluginCounts(rows ?? []), [rows])
  const hasFilter = type !== 'all' || plugins.length > 0
  const filtered = search.trim() !== '' || hasFilter
  const empty = rows !== undefined && rows.length === 0
  const loadFailed = rows === undefined && library.isError
  const loading = rows === undefined && !loadFailed
  const listLoading = loading || (data === undefined && !paged.isError)

  /** The rows of this page, in the order shown. */
  const topLevel = data?.rows ?? []
  // What the bar counts: ticked rows still in the Library.
  const chosen = useMemo(() => (rows ?? []).filter((r) => ticked.has(r.id)), [rows, ticked])

  /** A click on a box: toggles it; with Shift, ticks (or unticks) the rows from the last click to this one. */
  function toggleRow(id: string, shiftKey: boolean) {
    const adding = !ticked.has(id)
    const from = anchorId ? topLevel.findIndex((r) => r.id === anchorId) : -1
    const to = topLevel.findIndex((r) => r.id === id)
    const span = shiftKey && from >= 0 && to >= 0 ? topLevel.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.id) : [id]
    setTicked((current) => {
      const next = new Set(current)
      for (const rowId of span) {
        if (adding) next.add(rowId)
        else next.delete(rowId)
      }
      return next
    })
    setAnchorId(id)
  }

  const allTicked = topLevel.length > 0 && topLevel.every((r) => ticked.has(r.id))

  function toggleAll() {
    setAnchorId(null)
    setTicked(allTicked ? new Set() : new Set(topLevel.map((r) => r.id)))
  }

  function openDelete(items: LibraryRow[], opener: HTMLElement | null, single = false) {
    const after = single && opener?.dataset.libraryTrash ? focusAfterRowDelete(opener) : null
    closing.current = { deleted: false, after, opener }
    setDeleting({ items, opener })
  }

  /** Delete dialog closed: cancel returns to its opener; after a single row delete the next row's trash (else its section heading); after a bulk delete the page heading. */
  function returnDeleteFocus(event: Event) {
    event.preventDefault()
    const { deleted, after, opener } = closing.current
    if (!deleted) {
      if (opener?.isConnected) opener.focus()
      else focusHeading()
      return
    }
    const next = after?.trashOf ? document.querySelector<HTMLElement>(`[data-library-trash="${CSS.escape(after.trashOf)}"]`) : null
    const heading = after?.headingId ? document.getElementById(after.headingId) : null
    ;(next ?? heading)?.focus()
    if (!next && !heading) focusHeading()
  }

  // Rows still in the Library: a partial delete leaves only the failed ones in the open dialog.
  const deletingItems = deleting && rows ? deleting.items.filter((item) => rows.some((r) => r.id === item.id)) : []

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return
      if (!searchInput.current) return
      event.preventDefault()
      searchInput.current.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  function select(id: string | null) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (id) next.set('item', id)
        else next.delete('item')
        return next
      },
      { replace: id === null },
    )
  }

  function goToPage(next: number) {
    setPage(next)
    if (listPane.current) listPane.current.scrollTop = 0
  }

  const matchText = filtered ? `${plural(view.matches, 'item')} ${view.matches === 1 ? 'matches' : 'match'}` : ''

  const addButton = (
    <Button type="button" onClick={() => setAdding(true)}>
      <Icon name="plus" play="hover" aria-hidden="true" />
      Add item
    </Button>
  )
  const importButton = __BRIDGE_ENABLED__ ? (
    <Button type="button" variant="outline" onClick={() => setImporting(true)}>
      <Icon name="upload" play="hover" aria-hidden="true" />
      Import from Claude
    </Button>
  ) : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Library"
        description="Commands and skills you can reference from prompts."
        actions={
          rows !== undefined && !empty ? (
            <>
              {importButton}
              {addButton}
            </>
          ) : undefined
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pt-4">
        {loadFailed && (
          <ErrorState
            title="Couldn't load the Library"
            description="Check your connection, then try again."
            retrying={library.isFetching}
            onRetry={() => void library.refetch()}
          />
        )}

        {empty && (
          <EmptyState
            icon="library"
            title="Add your first item"
            hint={__BRIDGE_ENABLED__ ? 'Drop a file to add one, or import them from your Claude setup.' : undefined}
            action={
              <div className="flex items-center gap-2">
                {addButton}
                {importButton}
              </div>
            }
          />
        )}

        {(loading || (rows !== undefined && rows.length > 0)) && (
          <>
            <div role="search" className="relative max-w-md">
              <label htmlFor="library-search" className="sr-only">
                Search Library
              </label>
              <Icon name="search"
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
              />
              {query === '' && (
                <Kbd aria-hidden="true" className="absolute top-2 right-2">
                  /
                </Kbd>
              )}
              <Input
                id="library-search"
                ref={searchInput}
                type="search"
                autoComplete="off"
                placeholder="Search Library (press / to focus)"
                className="pl-8"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <p role="status" aria-live="polite" className="sr-only">
                {matchText}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                aria-label="Type"
                value={type}
                onValueChange={(value) => value && setType(value as TypeFilter)}
              >
                <ToggleGroupItem value="all" className={CHIP_CLASS}>All</ToggleGroupItem>
                <ToggleGroupItem value="command" className={CHIP_CLASS}>Commands</ToggleGroupItem>
                <ToggleGroupItem value="skill" className={CHIP_CLASS}>Skills</ToggleGroupItem>
              </ToggleGroup>
              {chips.length > 0 && (
                <div role="group" aria-label="Plugins" className="flex flex-wrap gap-1.5">
                  {chips.map(({ plugin, count }) => {
                    const on = plugins.includes(plugin)
                    return (
                      <Toggle
                        key={plugin}
                        variant="outline"
                        size="sm"
                        pressed={on}
                        onPressedChange={() => setPlugins(on ? plugins.filter((p) => p !== plugin) : [...plugins, plugin])}
                        className={CHIP_CLASS}
                      >
                        {plugin}
                        <span className={CHIP_COUNT_CLASS}>{count}</span>
                      </Toggle>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-2 gap-6 pb-4">
              <div ref={listPane} aria-busy={paged.isPlaceholderData || undefined} className="min-h-0 overflow-y-auto pr-1" data-testid="library-list-pane">
                {listLoading ? (
                  <ListSkeleton />
                ) : paged.isError && !data ? (
                  <ErrorState
                    title="Couldn't load this page"
                    description="Check your connection, then try again."
                    retrying={paged.isFetching}
                    onRetry={() => void paged.refetch()}
                  />
                ) : view.matches === 0 ? (
                  <EmptyState
                    icon="search-x"
                    title={hasFilter ? 'No items match the filters' : `No items match "${search.trim()}"`}
                    action={
                      hasFilter ? (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setQuery('')
                            setSearch('')
                            setType('all')
                            setPlugins([])
                          }}
                        >
                          Clear filters
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setQuery('')
                            setSearch('')
                            searchInput.current?.focus()
                          }}
                        >
                          Clear search
                        </Button>
                      )
                    }
                  />
                ) : (
                  <>
                    {chosen.length > 0 && (
                      <SelectionBar
                        count={chosen.length}
                        total={topLevel.length}
                        allSelected={allTicked}
                        onToggleAll={toggleAll}
                        onClear={() => {
                          setTicked(new Set())
                          setAnchorId(null)
                        }}
                        onDelete={(opener) => openDelete(chosen, opener)}
                      />
                    )}
                    <LibraryList
                      view={view}
                      counts={data}
                      type={type}
                      selectedId={selectedId}
                      onSelect={select}
                      ticked={ticked}
                      onToggle={toggleRow}
                      onDelete={(row, opener) => openDelete([row], opener, true)}
                    />
                    <Pager page={page} pageCount={pageCount(view.matches)} onPageChange={goToPage} />
                  </>
                )}
              </div>
              <div className="min-h-0 overflow-y-auto rounded-lg border bg-card shadow-xs inset-shadow-glass" data-testid="library-detail-pane">
                <LibraryDetail selectedId={selectedId} rows={rows} onClear={() => select(null)} />
              </div>
            </div>
          </>
        )}
      </div>
      <AddItemDialog open={adding} rows={rows ?? []} onClose={() => setAdding(false)} />
      {__BRIDGE_ENABLED__ && <ImportDialog open={importing} rows={rows ?? []} onClose={() => setImporting(false)} />}
      {deleting && rows && deletingItems.length > 0 && (
        <DeleteLibraryItemsDialog
          items={deletingItems}
          onDeleted={(ids) => {
            const gone = new Set(ids)
            closing.current.deleted = true
            setTicked((current) => new Set([...current].filter((id) => !gone.has(id))))
            if (selectedId && gone.has(selectedId)) select(null)
          }}
          onClose={() => setDeleting(null)}
          onCloseAutoFocus={returnDeleteFocus}
        />
      )}
    </div>
  )
}

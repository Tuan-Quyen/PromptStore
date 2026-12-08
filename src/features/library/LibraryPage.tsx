import { AlertTriangle, Library as LibraryIcon, Loader2, RefreshCw, Search, SearchX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { LIBRARY_MAX_ITEMS, type SkipReason, type SkippedEntry } from '@shared/library'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { useLibrary, useSyncLibrary, type SyncOutcome } from './hooks'
import { LibraryDetail } from './LibraryDetail'
import { LibraryList } from './LibraryList'
import { LibrarySaveError, buildLibraryView, lastSyncedAt, syncErrorCopy } from './model'

const SKELETON_SECTIONS = 3
const SKELETON_ROWS = 3
/** A skip summary names this many sources, then "and N more". */
const SKIP_NAMES_SHOWN = 5

const REASON_LABELS: Record<SkipReason, string> = {
  unreadable: 'unreadable',
  not_found: 'not found',
  too_large: 'too large',
  invalid: 'invalid',
  outside_root: 'outside ~/.claude',
  symlink: 'symlink',
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function skipList(entries: SkippedEntry[]): string {
  const shown = entries.slice(0, SKIP_NAMES_SHOWN).map((entry) => `${entry.name} (${REASON_LABELS[entry.reason]})`)
  const more = entries.length - shown.length
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ')
}

type Notice = { variant: 'warning' | 'error'; title: string; lines: string[] }

/** The Alert that stays until the next sync: skipped sources (LIB-AC7, LIB-AC31), the item cap (LIB-E7). */
function warningFor(outcome: SyncOutcome): Notice | null {
  const extras = outcome.skipped.filter((entry) => entry.scope.kind === 'extra_dirs')
  const others = outcome.skipped.filter((entry) => entry.scope.kind !== 'extra_dirs')
  const lines: string[] = []
  if (outcome.truncated) lines.push(`Stopped at ${LIBRARY_MAX_ITEMS} items. Too many items.`)
  if (others.length > 0) lines.push(`Synced ${outcome.upserted}, skipped ${others.length}: ${skipList(others)}`)
  if (extras.length > 0) lines.push(`Skipped ${plural(extras.length, 'extra folder')}: ${skipList(extras)}`)
  return lines.length > 0 ? { variant: 'warning', title: 'Sync finished with warnings', lines } : null
}

/** "Last synced 5 min ago" (full date in the `title`). */
function relativeTime(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return `${Math.round(hours / 24)} d ago`
}

/** Whole seconds since `active` became true, for "Reading ~/.claude… 4 s". */
function useElapsedSeconds(active: boolean): number {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!active) return
    const start = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => {
      clearInterval(timer)
      setSeconds(0)
    }
  }, [active])
  return seconds
}

function isTypingTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function SyncButton({ pending, onClick }: { pending: boolean; onClick: () => void }) {
  return (
    <Button type="button" disabled={pending} aria-busy={pending} onClick={onClick}>
      {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <RefreshCw aria-hidden="true" />}
      {pending ? 'Syncing…' : 'Sync'}
    </Button>
  )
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

/**
 * Library (S-Library, `/library?item=<id>`): the plugins, skills and MCP connectors synced from `~/.claude`
 * (LIB-AC10). Sync reads them through the bridge and saves them (LIB-AC1-AC8, LIB-E11); a missing item can be
 * removed (LIB-AC28). The list is the admin's own rows (LIB-AC27, RLS).
 */
export function LibraryPage() {
  const library = useLibrary()
  const sync = useSyncLibrary()
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('item')
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const elapsed = useElapsedSeconds(sync.isPending)

  const rows = library.data
  const view = useMemo(() => buildLibraryView(rows ?? [], query), [rows, query])
  const filtered = query.trim() !== ''
  const empty = rows !== undefined && rows.length === 0
  const loadFailed = rows === undefined && library.isError
  const loading = rows === undefined && !loadFailed
  const synced = rows ? lastSyncedAt(rows) : null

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

  async function runSync() {
    setNotice(null)
    try {
      const outcome = await sync.mutateAsync()
      toast.success(`Library synced: ${plural(outcome.upserted, 'item')}`)
      setNotice(warningFor(outcome))
    } catch (error) {
      const copy = syncErrorCopy(error)
      // A failed save is an error toast (LIB-E14); a failed scan is an Alert with "Sync again" (LIB-AC8).
      if (error instanceof LibrarySaveError) toast.error(copy.title)
      else setNotice({ variant: 'error', title: copy.title, lines: copy.description ? [copy.description] : [] })
    }
  }

  const matchText = filtered ? `${plural(view.matches, 'item')} ${view.matches === 1 ? 'matches' : 'match'}` : ''

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Library"
        description="Plugins, skills and MCP servers from your Claude Code install."
        actions={
          <>
            {rows !== undefined && (
              <span className="text-sm text-muted-foreground tabular-nums">
                {synced ? (
                  <>
                    Last synced <time dateTime={synced} title={new Date(synced).toLocaleString('en-US')}>{relativeTime(synced)}</time>
                  </>
                ) : (
                  'Never synced'
                )}
              </span>
            )}
            {__BRIDGE_ENABLED__ && !empty && <SyncButton pending={sync.isPending} onClick={() => void runSync()} />}
          </>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pt-4">
        {sync.isPending && !empty && (
          <p role="status" className="text-sm text-muted-foreground tabular-nums">
            Reading ~/.claude… {elapsed} s
          </p>
        )}
        {notice?.variant === 'error' && (
          <ErrorState
            title={notice.title}
            description={notice.lines.join(' ') || undefined}
            retryLabel="Sync again"
            retrying={sync.isPending}
            onRetry={() => void runSync()}
          />
        )}
        {notice?.variant === 'warning' && (
          <Alert variant="warning">
            <AlertTriangle aria-hidden="true" />
            <AlertTitle>{notice.title}</AlertTitle>
            <AlertDescription>
              {notice.lines.map((line) => (
                <p key={line} className="[overflow-wrap:anywhere]">
                  {line}
                </p>
              ))}
            </AlertDescription>
          </Alert>
        )}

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
            icon={LibraryIcon}
            title="Nothing synced yet"
            hint={__BRIDGE_ENABLED__ ? 'Sync reads the plugins, skills and MCP servers in ~/.claude.' : undefined}
            action={
              __BRIDGE_ENABLED__ ? (
                <div className="flex flex-col items-center gap-2">
                  <SyncButton pending={sync.isPending} onClick={() => void runSync()} />
                  {sync.isPending && (
                    <p role="status" className="text-sm text-muted-foreground tabular-nums">
                      Reading ~/.claude… {elapsed} s
                    </p>
                  )}
                </div>
              ) : undefined
            }
          />
        )}

        {(loading || (rows !== undefined && rows.length > 0)) && (
          <>
            <div role="search" className="relative max-w-md">
              <label htmlFor="library-search" className="sr-only">
                Search Library
              </label>
              <Search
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
            <div className="grid min-h-0 flex-1 grid-cols-2 gap-6 pb-4">
              <div className="min-h-0 overflow-y-auto pr-1" data-testid="library-list-pane">
                {loading ? (
                  <ListSkeleton />
                ) : view.matches === 0 ? (
                  <EmptyState
                    icon={SearchX}
                    title={`No items match "${query.trim()}"`}
                    action={
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setQuery('')
                          searchInput.current?.focus()
                        }}
                      >
                        Clear search
                      </Button>
                    }
                  />
                ) : (
                  <LibraryList view={view} filtered={filtered} selectedId={selectedId} onSelect={select} />
                )}
              </div>
              <div className="min-h-0 overflow-y-auto rounded-lg border bg-card shadow-xs inset-shadow-glass" data-testid="library-detail-pane">
                <LibraryDetail selectedId={selectedId} rows={rows} onSelect={select} onClear={() => select(null)} />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

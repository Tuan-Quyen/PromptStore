import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { LibraryScan, SkippedEntry, SkipReason } from '@shared/library'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Icon } from '@/components/Icon'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { BridgeError } from '@/lib/bridge'
import { CHIP_CLASS, CHIP_COUNT_CLASS } from '@/lib/chip'
import { useLibraryScan } from './hooks'
import { LibraryDetail } from './LibraryDetail'
import { LibraryList } from './LibraryList'
import { buildMirror, flattenScan, mirrorCounts, type MirrorType } from './model'

const SKELETON_SECTIONS = 3
const SKELETON_ROWS = 3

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

const SOURCE_LABEL: Record<SkippedEntry['source'], string> = {
  installed_plugins: 'Installed plugins',
  user_skills: 'Your skills',
  claude_settings: 'Plugin on/off settings',
  claude_json: 'MCP servers',
}

const REASON_TEXT: Record<SkipReason, string> = {
  unreadable: "couldn't be read",
  too_large: 'file too large',
  invalid: 'not in the expected format',
  symlink: 'a link, skipped for safety',
  outside_root: 'points outside the Claude folder, skipped',
  not_found: 'not found',
}

/** ST5 and ST6: what the scan could not read, and the 500 / 2,000 stop. One Alert; the list below shows what was read. */
function ScanNotes({ scan }: { scan: LibraryScan }) {
  if (scan.skipped.length === 0 && !scan.truncated) return null
  const partial = scan.skipped.length > 0
  return (
    <Alert variant="warning" role="status">
      <Icon name="triangle-exclamation-point" aria-hidden="true" />
      <AlertTitle>{partial ? "Some of your Claude setup couldn't be read" : 'Not everything is listed'}</AlertTitle>
      <AlertDescription>
        {scan.skipped.map(({ source, reason }) => (
          <p key={`${source}-${reason}`}>
            {SOURCE_LABEL[source]}: {REASON_TEXT[reason]}. Items from it may be missing below.
          </p>
        ))}
        {scan.truncated && (
          <p>
            {partial && <strong>Not everything is listed. </strong>}
            The scan stops at 500 items or 2,000 files. Items after that aren't shown.
          </p>
        )}
      </AlertDescription>
    </Alert>
  )
}

/** ST7 and ST9: why the scan failed and what to do. The bridge's own words never reach the page. */
function failure(error: unknown): { title: string; description: string } {
  const code = error instanceof BridgeError ? error.code : ''
  switch (code) {
    case 'not_configured':
      return { title: 'Bridge not connected', description: 'The Library reads Claude on this machine through the bridge. Connect it in Settings, then scan again.' }
    case 'unreachable':
      return { title: "Can't reach the bridge", description: 'Start the bridge on this machine, then scan again.' }
    case 'unauthorized':
      return { title: "Can't use the bridge", description: 'The bridge rejected the token. Reconnect it in Settings.' }
    case 'forbidden':
      return { title: "Can't use the bridge", description: "The bridge doesn't accept this page's address." }
    default:
      return { title: "Couldn't scan Claude", description: 'Restart the bridge so it matches this app, then scan again.' }
  }
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/**
 * Library (S1, `/library?item=<key>`): a live, read-only mirror of what Claude Code has installed for your user on this
 * machine (ADR-0022): skills, plugins with their commands and skills, MCP server names, and the claude.ai connectors
 * the account once had. Scans on every open and on Scan again; nothing is stored or edited here.
 */
export function LibraryPage() {
  const scan = useLibraryScan({ fresh: true })
  const [params, setParams] = useSearchParams()
  const selectedKey = params.get('item')
  const [query, setQuery] = useState('')
  const [type, setType] = useState<MirrorType>('all')
  const [rescanned, setRescanned] = useState(false)
  const searchInput = useRef<HTMLInputElement>(null)
  const detailPane = useRef<HTMLDivElement>(null)

  const data = scan.data
  const rows = useMemo(() => (data ? flattenScan(data) : undefined), [data])
  const counts = useMemo(() => (data ? mirrorCounts(data) : undefined), [data])
  const mirror = useMemo(() => (data ? buildMirror(data, query, type) : undefined), [data, query, type])
  const failed = scan.isError ? failure(scan.error) : null
  const noClaudeDir = scan.isError && scan.error instanceof BridgeError && scan.error.code === 'claude_dir_not_found'
  const loading = scan.isPending && scan.fetchStatus !== 'idle'
  const scanning = scan.isFetching
  const empty = data !== undefined && counts?.all === 0 && data.skipped.length === 0
  const filtered = query.trim() !== '' || type !== 'all'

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

  function select(key: string | null) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (key) next.set('item', key)
        else next.delete('item')
        return next
      },
      { replace: key === null },
    )
    // Below `md` the detail sits under the list: bring it into view and name it (Layout).
    if (key && typeof window.matchMedia === 'function' && !window.matchMedia('(min-width: 768px)').matches) {
      setTimeout(() => {
        detailPane.current?.scrollIntoView?.({ block: 'start' })
        detailPane.current?.querySelector<HTMLElement>('h2')?.focus()
      })
    }
  }

  async function scanAgain() {
    const result = await scan.refetch()
    if (result.isSuccess) setRescanned(true)
  }

  const status = loading
    ? 'Scanning Claude on this machine…'
    : data && counts
      ? filtered && mirror
        ? `${mirror.matches} of ${counts.all} ${counts.all === 1 ? 'item' : 'items'} match`
        : rescanned
          ? `Scanned again. ${counts.all} ${counts.all === 1 ? 'item' : 'items'} found.`
          : `${counts.all} ${counts.all === 1 ? 'item' : 'items'} · scanned at ${time(scan.dataUpdatedAt)}`
      : ''

  const scanButton = (
    <Button type="button" disabled={scanning && loading} aria-busy={scanning || undefined} onClick={() => void scanAgain()}>
      <Icon name="rotate-ccw-clock" play="hover" aria-hidden="true" />
      {scanning ? 'Scanning…' : 'Scan again'}
    </Button>
  )

  const showList = !noClaudeDir && !empty && (loading || (data !== undefined && mirror !== undefined))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Library"
        description="What Claude Code has installed for your user on this machine. Read live, never stored."
        actions={scanButton}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pt-4">
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
          {status}
        </p>

        {failed && !noClaudeDir && (
          <ErrorState title={failed.title} description={failed.description} retrying={scanning} retryLabel="Scan again" onRetry={() => void scanAgain()} />
        )}
        {data && !noClaudeDir && <ScanNotes scan={data} />}

        {noClaudeDir && (
          <EmptyState icon="library" title="Claude Code isn't set up for your user" hint="No Claude folder was found on this machine. Install Claude Code, then scan again." />
        )}

        {empty && (
          <EmptyState icon="library" title="Nothing installed for your user" hint="Install a skill, plugin or MCP server for your user in Claude Code, then scan again." />
        )}

        {showList && (
          <>
            <div role="search" className="relative max-w-md">
              <label htmlFor="library-search" className="sr-only">
                Search the Library
              </label>
              <Icon name="search" aria-hidden="true" className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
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
                placeholder="Search the Library (press / to focus)"
                className="pl-8"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {counts && (
              <ToggleGroup type="single" variant="outline" size="sm" aria-label="Type" value={type} onValueChange={(value) => value && setType(value as MirrorType)} className="flex-wrap justify-start">
                <ToggleGroupItem value="all" className={CHIP_CLASS}>
                  All <span className={CHIP_COUNT_CLASS}>{counts.all}</span>
                </ToggleGroupItem>
                <ToggleGroupItem value="skill" className={CHIP_CLASS}>
                  Skills <span className={CHIP_COUNT_CLASS}>{counts.skill}</span>
                </ToggleGroupItem>
                <ToggleGroupItem value="plugin" className={CHIP_CLASS}>
                  Plugins <span className={CHIP_COUNT_CLASS}>{counts.plugin}</span>
                </ToggleGroupItem>
                <ToggleGroupItem value="mcp" className={CHIP_CLASS}>
                  MCP servers <span className={CHIP_COUNT_CLASS}>{counts.mcp}</span>
                </ToggleGroupItem>
                {counts.claude_ai > 0 && (
                  <ToggleGroupItem value="claude_ai" className={CHIP_CLASS}>
                    claude.ai <span className={CHIP_COUNT_CLASS}>{counts.claude_ai}</span>
                  </ToggleGroupItem>
                )}
              </ToggleGroup>
            )}
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 pb-4 md:grid-cols-2">
              <div aria-busy={scanning || undefined} className="min-h-0 overflow-y-auto pr-1" data-testid="library-list-pane">
                {!mirror ? (
                  <ListSkeleton />
                ) : mirror.matches === 0 ? (
                  <EmptyState
                    icon="search-x"
                    title={query.trim() ? `No items match "${query.trim()}"` : 'No items match the filters'}
                    action={
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setQuery('')
                          setType('all')
                          searchInput.current?.focus()
                        }}
                      >
                        {query.trim() && type === 'all' ? 'Clear search' : 'Clear filters'}
                      </Button>
                    }
                  />
                ) : (
                  <LibraryList mirror={mirror} selectedKey={selectedKey} onSelect={select} />
                )}
              </div>
              <div ref={detailPane} className="min-h-0 overflow-y-auto rounded-lg border bg-card shadow-xs inset-shadow-glass" data-testid="library-detail-pane">
                <LibraryDetail selectedKey={selectedKey} scan={data} rows={rows} onSelect={select} onClear={() => select(null)} />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

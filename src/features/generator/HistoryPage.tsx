import { Icon } from '@/components/Icon'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { listSessions, type SessionStatus, type SessionSummary } from './api'
import { DeleteSessionDialog } from './DeleteSessionDialog'
import { generatorKeys } from './keys'

const SKELETON_ROWS = 6
/** The idea cell shows this many characters, then an ellipsis (PROM-AC60). */
const EXCERPT_CHARS = 100

const STATUS_LABELS: Record<SessionStatus, string> = {
  clarifying: 'Clarifying', // only rows saved before the clarify step was removed
  generating: 'Generating',
  ready: 'Ready',
  error: 'Error',
  canceled: 'Canceled',
}

const excerptOf = (intent: string) =>
  intent.length > EXCERPT_CHARS ? `${intent.slice(0, EXCERPT_CHARS)}…` : intent

const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

function relativeTime(iso: string, now = Date.now()) {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000)
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit)
  }
  return 'just now'
}

const absoluteTime = (iso: string) => new Date(iso).toLocaleString('en-US')

type DeleteState = { session: SessionSummary; opener: HTMLElement | null } | null

const focusHeading = () => document.querySelector<HTMLElement>('#main-content h1')?.focus()

function SessionRow({ session, onDelete }: { session: SessionSummary; onDelete: (opener: HTMLElement | null) => void }) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Set when the Delete item opened the dialog: the dialog, not the menu, then decides where focus goes.
  const openedDialog = useRef(false)
  const excerpt = excerptOf(session.intent)
  const href = `/generator/${session.id}`
  return (
    <TableRow data-icon-host>
      <TableCell className="w-full max-w-0 px-4 whitespace-normal">
        <Link
          to={href}
          data-session-link={session.id}
          className="rounded-sm font-medium [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {excerpt}
        </Link>
      </TableCell>
      <TableCell>
        <Badge variant="secondary">{STATUS_LABELS[session.status]}</Badge>
      </TableCell>
      <TableCell className="text-muted-foreground tabular-nums">
        <time dateTime={session.updated_at} title={absoluteTime(session.updated_at)}>
          {relativeTime(session.updated_at)}
        </time>
      </TableCell>
      <TableCell className="w-10 px-4">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={triggerRef}
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`More actions for session "${excerpt}"`}
            >
              <Icon name="ellipsis" aria-hidden="true" play="hover" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (!openedDialog.current) triggerRef.current?.focus()
              openedDialog.current = false
            }}
          >
            <DropdownMenuItem asChild>
              <Link to={href}>
                <Icon name="external-link" aria-hidden="true" play="hover" />
                Open
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                openedDialog.current = true
                onDelete(triggerRef.current)
              }}
            >
              <Icon name="trash-2" aria-hidden="true" play="hover" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  )
}

/**
 * `/generator/history` (PROM-AC60 to AC64): the newest 100 sessions, newest first. The idea link opens the
 * session at its status step; delete sits behind a confirm (PROM-AC63).
 */
export function HistoryPage() {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: generatorKeys.sessions, queryFn: listSessions, retry: false })
  const sessions = query.data
  const [deleting, setDeleting] = useState<DeleteState>(null)
  // Where focus goes once the dialog has closed after a delete: the next row's link, else the heading.
  const focusAfterDelete = useRef<string | null>(null)

  function onDeleted(id: string) {
    const index = sessions?.findIndex((s) => s.id === id) ?? -1
    const next = index >= 0 ? sessions?.[index + 1] : undefined
    focusAfterDelete.current = next?.id ?? 'heading'
    queryClient.setQueryData<SessionSummary[]>(generatorKeys.sessions, (old) => old?.filter((s) => s.id !== id))
  }

  function returnFocus(event: Event) {
    event.preventDefault()
    const target = focusAfterDelete.current
    focusAfterDelete.current = null
    if (target === 'heading') return focusHeading()
    if (target) {
      const link = document.querySelector<HTMLElement>(`[data-session-link="${target}"]`)
      return link ? link.focus() : focusHeading()
    }
    const opener = deleting?.opener
    if (opener?.isConnected) opener.focus()
    else focusHeading()
  }

  const newSession = (
    <Button asChild>
      <Link to="/generator">
        <Icon name="plus" play="hover" aria-hidden="true" />
        New generator session
      </Link>
    </Button>
  )

  let body
  if (query.isPending) {
    body = (
      <div className="space-y-2" aria-busy="true">
        <span className="sr-only">Loading sessions…</span>
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <Skeleton key={i} className="h-12 rounded-lg" />
        ))}
      </div>
    )
  } else if (query.isError || !sessions) {
    body = (
      <ErrorState
        title="Couldn't load sessions"
        description="Check your connection and try again."
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    )
  } else if (sessions.length === 0) {
    body = (
      <EmptyState
        icon="rotate-ccw-clock"
        title="No sessions yet"
        hint="Sessions appear here after you generate a prompt."
        action={newSession}
      />
    )
  } else {
    body = (
      <>
        <p role="status" className="mb-4 text-sm text-muted-foreground tabular-nums">
          {sessions.length === 1 ? '1 session' : `${sessions.length} sessions`}
        </p>
        <div className="overflow-hidden rounded-lg border bg-card shadow-xs inset-shadow-glass">
        <Table>
          <TableCaption className="sr-only">Generator sessions</TableCaption>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="h-10 px-4 text-xs font-medium text-muted-foreground">Idea</TableHead>
              <TableHead className="h-10 text-xs font-medium text-muted-foreground">Status</TableHead>
              <TableHead className="h-10 text-xs font-medium text-muted-foreground">Updated</TableHead>
              <TableHead className="h-10 w-10 px-4 text-xs font-medium text-muted-foreground">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map((session) => (
              <SessionRow key={session.id} session={session} onDelete={(opener) => setDeleting({ session, opener })} />
            ))}
          </TableBody>
        </Table>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Generator history"
        description="Resume or delete past Generator sessions."
        actions={sessions?.length === 0 ? undefined : newSession} />
      <div className="min-h-0 flex-1 overflow-y-auto p-6">{body}</div>
      {deleting && (
        <DeleteSessionDialog
          session={deleting.session}
          excerpt={excerptOf(deleting.session.intent)}
          onDeleted={onDeleted}
          onClose={() => setDeleting(null)}
          onCloseAutoFocus={returnFocus}
        />
      )}
    </>
  )
}

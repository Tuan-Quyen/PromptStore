import { useQuery } from '@tanstack/react-query'
import { CircleCheck, CircleDashed, CircleX, KeyRound, ShieldX, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { healthQueryOptions, toHealthState, type HealthState } from '@/lib/bridge'
import { cn } from '@/lib/utils'

type StateView = { label: string; Icon: LucideIcon; tone: string; reason: string | null }

// Copy and colours from DESIGN.md (Copy: Health labels / reasons). Icon + text, never colour alone.
const VIEWS: Record<HealthState, StateView> = {
  loading: { label: 'Checking…', Icon: CircleDashed, tone: 'text-muted-foreground', reason: null },
  ok: { label: 'Bridge OK', Icon: CircleCheck, tone: 'text-success', reason: null },
  claude_missing: {
    label: 'Claude CLI missing',
    Icon: TriangleAlert,
    tone: 'text-warning',
    reason: 'Install the Claude CLI (see README), then check again.',
  },
  not_configured: {
    label: 'Bridge not connected',
    Icon: CircleDashed,
    tone: 'text-muted-foreground',
    reason: 'Connect the bridge to use Import, the Generator and the Inbox.',
  },
  unreachable: {
    label: 'Bridge unreachable',
    Icon: CircleX,
    tone: 'text-destructive',
    reason: 'Start the bridge, then check again.',
  },
  unauthorized: {
    label: 'Bridge rejected the token',
    Icon: KeyRound,
    tone: 'text-destructive',
    reason: 'The bridge rejected the token. Reconnect it in Settings.',
  },
  forbidden: {
    label: 'Wrong address',
    Icon: ShieldX,
    tone: 'text-destructive',
    reason: "The bridge doesn't accept this page's address.",
  },
}

/**
 * Bridge and Claude CLI status (PROM-AC46): polls through `healthQueryOptions`, renders the six
 * `HealthState`s. In-flight refetches keep the last state, so there is no "Checking…" flicker. With `onConnect`
 * (the shell), a missing or rejected pairing offers "Connect…", which opens the Bridge dialog in Settings.
 */
export function HealthBadge({ className, onConnect }: { className?: string; onConnect?: () => void }) {
  const query = useQuery(healthQueryOptions)
  const state = toHealthState(query)
  const view = VIEWS[state]

  // Announce a state change only: never the first `loading`, never an unchanged poll.
  const [lastState, setLastState] = useState<HealthState>(state)
  const [announcement, setAnnouncement] = useState('')
  if (state !== lastState) {
    setLastState(state)
    if (state !== 'loading') setAnnouncement(`Bridge status: ${view.label}`)
  }

  const version = query.data?.claude.version
  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className={cn('justify-start gap-2 px-2', view.tone, className)}>
            <view.Icon aria-hidden="true" />
            <span className="group-data-[collapsible=icon]:sr-only">{view.label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-3 text-sm">
          {state === 'ok' ? (
            <p>{version ? `Claude CLI ${version}` : 'Claude CLI available'}</p>
          ) : state === 'loading' ? (
            <p>Checking the bridge…</p>
          ) : (
            <p>{view.reason}</p>
          )}
          {state === 'forbidden' && <p className="text-muted-foreground">This page: {window.location.origin}</p>}
          {onConnect && (state === 'not_configured' || state === 'unauthorized') && (
            <Button variant="outline" size="sm" onClick={onConnect}>
              Connect…
            </Button>
          )}
          {/* A 403 is about this page's origin; a retry cannot change it. */}
          {state !== 'forbidden' && (
            <Button
              variant="outline"
              size="sm"
              disabled={query.isFetching}
              aria-busy={query.isFetching}
              onClick={() => void query.refetch()}
            >
              Check again
            </Button>
          )}
        </PopoverContent>
      </Popover>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </>
  )
}

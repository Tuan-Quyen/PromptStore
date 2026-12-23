import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { healthQueryOptions, toHealthState, type HealthState } from '@/lib/bridge'
import { cn } from '@/lib/utils'

type StateView = { label: string; icon: IconName; tone: string; reason: string }

// Copy and colours from DESIGN.md (Copy: Health labels / reasons), the Generator reads it too. Icon + text, never colour alone.
const VIEWS: Record<HealthState, StateView> = {
  loading: { label: 'Checking…', icon: 'circle-dashed', tone: 'text-muted-foreground', reason: 'Checking the bridge…' },
  ok: { label: 'Bridge OK', icon: 'circle-check', tone: 'text-success', reason: '' },
  claude_missing: {
    label: 'Claude CLI missing',
    icon: 'triangle-exclamation-point',
    tone: 'text-warning',
    reason: 'Install the Claude CLI (see README), then check again.',
  },
  not_configured: {
    label: 'Bridge not connected',
    icon: 'circle-dashed',
    tone: 'text-muted-foreground',
    reason: 'Connect the bridge to use the Library, the Generator and the Inbox.',
  },
  unreachable: {
    label: 'Bridge unreachable',
    icon: 'circle-x',
    tone: 'text-destructive',
    reason: 'Start the bridge, then check again.',
  },
  unauthorized: {
    label: 'Bridge rejected the token',
    icon: 'key-round',
    tone: 'text-destructive',
    reason: 'The bridge rejected the token. Reconnect it in Settings.',
  },
  forbidden: {
    label: 'Wrong address',
    icon: 'shield-x',
    tone: 'text-destructive',
    reason: "The bridge doesn't accept this page's address.",
  },
}

/** Label and reason of a state that is not `ok`; the same words wherever the bridge state is shown. */
export function healthCopy(state: Exclude<HealthState, 'ok'>) {
  return VIEWS[state]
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
            <Icon name={view.icon} aria-hidden="true" play="once" />
            <span className="group-data-[collapsible=icon]:sr-only">{view.label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-3 text-sm">
          {state === 'ok' ? (
            <p>{version ? `Claude CLI ${version}` : 'Claude CLI available'}</p>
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

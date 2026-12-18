import { Icon } from '@/components/Icon'
import { useEffect, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { HealthState } from '@/lib/bridge'
import { recoveryFor, type TurnErrorCode } from './machine'

/** Health labels and reasons, same wording as HealthBadge (DESIGN.md Copy: Health). `ok` has none. */
const HEALTH_COPY: Record<Exclude<HealthState, 'ok'>, { label: string; reason: string }> = {
  loading: { label: 'Checking…', reason: 'Checking the bridge…' },
  claude_missing: { label: 'Claude CLI missing', reason: 'Install the Claude CLI (see README), then check again.' },
  not_configured: { label: 'Bridge not connected', reason: 'Connect the bridge to use the Library, the Generator and the Inbox.' },
  unreachable: { label: 'Bridge unreachable', reason: 'Start the bridge, then check again.' },
  unauthorized: {
    label: 'Bridge rejected the token',
    reason: 'The bridge rejected the token. Reconnect it in Settings.',
  },
  forbidden: {
    label: 'Wrong address',
    reason: "The bridge doesn't accept this page's address.",
  },
}

export function healthCopy(state: Exclude<HealthState, 'ok'>) {
  return HEALTH_COPY[state]
}

/** User-facing line for a failed turn (DESIGN.md Copy: Generator errors, E14). */
export function turnErrorMessage(code: TurnErrorCode): string {
  switch (code) {
    case 'timeout':
      return 'Claude took longer than 120 s and was stopped.'
    case 'schema_violation':
      return 'Unexpected response from Claude.'
    case 'session_busy':
      return 'A request is already running for this session.'
    case 'session_expired':
      return 'This Claude session has expired.'
    case 'not_configured':
      return HEALTH_COPY.not_configured.reason
    case 'unreachable':
      return HEALTH_COPY.unreachable.reason
    case 'unauthorized':
      return HEALTH_COPY.unauthorized.reason
    case 'forbidden':
      return HEALTH_COPY.forbidden.reason
    case 'interrupted':
      return 'The last request did not finish.'
    case 'persist_failed':
      return "Couldn't save the session. Try again."
    default:
      return 'Claude returned an error. Try again.'
  }
}

type BridgeProgressProps = {
  /** e.g. "Generating files…", "Applying your changes…" */
  label: string
  onCancel: () => void
  canceling: boolean
}

/** Spinner, status sentence, seconds since it appeared and [Cancel] (PROM-AC40). */
export function BridgeProgress({ label, onCancel, canceling }: BridgeProgressProps) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border bg-card p-4 shadow-xs inset-shadow-glass">
      <div role="status" aria-live="polite" className="flex items-center gap-3 text-sm">
        <Icon name="loader-circle" play="loop" className="size-4" aria-hidden="true" />
        {/* Keyed by the text: a changed status crossfades in (fast); the seconds counter stays still. */}
        <span key={canceling ? 'canceling' : label} className="animate-in fade-in-0 duration-(--motion-duration-fast)">
          {canceling ? 'Canceling…' : label}
        </span>
        <span className="text-muted-foreground tabular-nums">{elapsed} s</span>
      </div>
      <Button type="button" variant="outline" size="sm" disabled={canceling} onClick={onCancel}>
        {canceling ? 'Canceling…' : 'Cancel'}
      </Button>
    </div>
  )
}

type TurnErrorAlertProps = {
  code: TurnErrorCode
  onRetry: () => void
  onRestart: () => void
  /** Why the recovery button is disabled (the bridge is not OK, PROM-D7). */
  blockedReason?: string | null
}

/** Failed turn: message plus the recovery `recoveryFor` allows (Retry, or restart with history for E14). */
export function TurnErrorAlert({ code, onRetry, onRestart, blockedReason = null }: TurnErrorAlertProps) {
  const restart = recoveryFor(code) === 'restart_with_history'
  return (
    <Alert variant="destructive">
      <Icon name="triangle-exclamation-point" aria-hidden="true" />
      <AlertTitle>{turnErrorMessage(code)}</AlertTitle>
      {/* A 403 is about this page's origin; a retry cannot change it (as HealthBadge). */}
      {(restart || code !== 'forbidden') && (
        <AlertDescription>
          {restart ? (
            <Button type="button" size="sm" disabled={blockedReason !== null} onClick={onRestart}>
              Start new session with the saved conversation as context
            </Button>
          ) : (
            <Button type="button" size="sm" variant="outline" disabled={blockedReason !== null} onClick={onRetry}>
              Retry
            </Button>
          )}
          {blockedReason && <p className="text-sm">{blockedReason}</p>}
        </AlertDescription>
      )}
    </Alert>
  )
}

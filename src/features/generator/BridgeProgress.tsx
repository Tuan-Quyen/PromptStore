import { Icon } from '@/components/Icon'
import { useEffect, useRef, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { healthCopy } from '@/components/HealthBadge'
import { Button } from '@/components/ui/button'
import { recoveryFor, type TurnErrorCode } from './machine'

export { healthCopy }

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
      return healthCopy('not_configured').reason
    case 'unreachable':
      return healthCopy('unreachable').reason
    case 'unauthorized':
      return healthCopy('unauthorized').reason
    case 'forbidden':
      return healthCopy('forbidden').reason
    case 'interrupted':
      return 'The last request did not finish.'
    case 'persist_failed':
      return "Couldn't save the session. Try again."
    default:
      return 'Claude returned an error. Try again.'
  }
}

/** After the run appears, a fresh Enter or Space this soon is the second press of a double press. */
const KEY_GRACE_MS = 500

type BridgeProgressProps = {
  /** e.g. "Generating files…", "Applying your changes…" */
  label: string
  onCancel: () => void
  canceling: boolean
}

/** Spinner, status sentence, seconds since it appeared and [Cancel] (PROM-AC40). */
export function BridgeProgress({ label, onCancel, canceling }: BridgeProgressProps) {
  const [elapsed, setElapsed] = useState(0)
  // Focus Cancel once, when the run appears; later label changes leave focus where the user put it.
  const cancel = useRef<HTMLButtonElement>(null)
  // Cancel takes focus under the user's fingers, so a key only presses it after a fresh keydown past the grace.
  // Clicks (mouse, assistive tech) are not guarded.
  const shownAt = useRef(0)
  const freshPress = useRef(false)
  useEffect(() => {
    shownAt.current = Date.now()
    cancel.current?.focus()
  }, [])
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
      <Button
        ref={cancel}
        type="button"
        variant="outline"
        size="sm"
        disabled={canceling}
        onClick={onCancel}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          if (event.repeat || Date.now() - shownAt.current < KEY_GRACE_MS) event.preventDefault()
          else freshPress.current = true
        }}
        onKeyUp={(event) => {
          // Space clicks on keyup, and Firefox does so even when the keydown was prevented.
          if (event.key === ' ' && !freshPress.current) event.preventDefault()
          freshPress.current = false
        }}
      >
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

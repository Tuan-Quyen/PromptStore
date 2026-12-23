import { Icon } from '@/components/Icon'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { z } from 'zod'
import { LinkRefs, type LinkRef } from '@shared/library'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { healthQueryOptions, toHealthState } from '@/lib/bridge'
import { BridgeProgress, healthCopy, TurnErrorAlert } from './BridgeProgress'
import type { MachineState, TurnErrorCode } from './machine'
import { refineTurns } from './RefineChat'
import { ResultView } from './ResultView'
import { useGeneratorSession } from './useGeneratorSession'

/** What the idea page hands over in the navigation state (the user's own browser history: parsed, not trusted). Only the start flag: the Generator chooses the rest. */
const StartState = z.object({ autostart: z.literal(true) })

/** What the Generator linked for a result: the installed items (stored on the first generate message). */
function chosenFor(state: MachineState) {
  const messages = state.session?.messages ?? []
  const stored = messages.find((m) => m.role === 'user' && m.step === 'generate')?.payload as { links?: unknown } | undefined
  return { links: LinkRefs.catch([] as LinkRef[]).parse(stored?.links ?? []) }
}

/** `/generator/:sessionId` (PROM-D5): the step comes from the stored messages, not from the URL. */
export function SessionPage() {
  const { sessionId = '' } = useParams()
  // Keyed: another session id is a fresh page (its own load, machine and in-flight call).
  return <Session key={sessionId} sessionId={sessionId} />
}

function Heading() {
  return (
    <PageHeader
      title="Generate with Claude"
      description="Write one idea. Claude turns it into a professional prompt."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/generator/history">
            <Icon name="rotate-ccw-clock" play="hover" aria-hidden="true" />
            History
          </Link>
        </Button>
      }
    />
  )
}

function Session({ sessionId }: { sessionId: string }) {
  const navigate = useNavigate()
  const location = useLocation()
  const health = toHealthState(useQuery(healthQueryOptions))
  const blockedReason = health === 'ok' ? null : healthCopy(health).reason
  const session = useGeneratorSession(sessionId)
  const { state, ready, submitIdea } = session

  // Coming from the idea page: start the first generate turn once, then drop the flag so a reload does not repeat it.
  const autostarted = useRef(false)
  const start = StartState.safeParse(location.state)
  const autostart = start.success
  useEffect(() => {
    if (!autostart || autostarted.current || !ready || !state) return
    autostarted.current = true
    if (state.base.kind === 'idea' && state.session?.messages.length === 0) submitIdea()
    void navigate(location.pathname, { replace: true, state: null })
  }, [autostart, ready, state, submitIdea, navigate, location.pathname])

  if (session.notFound) {
    return (
      <>
        <Heading />
        <EmptyState
          icon="search-x"
          title="Session not found"
          hint="It may have been deleted."
          action={
            <Button asChild>
              <Link to="/generator/history">Go to history</Link>
            </Button>
          }
        />
      </>
    )
  }
  if (session.loadError) {
    return (
      <>
        <Heading />
        <div className="mx-auto w-full max-w-[720px] p-6">
          <ErrorState title="Couldn't load the session" onRetry={() => void session.refetch()} />
        </div>
      </>
    )
  }
  if (!state || !session.row) {
    return (
      <>
        <Heading />
        <div className="mx-auto w-full max-w-[720px] space-y-4 p-6" aria-busy="true">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-10 w-1/2" />
        </div>
      </>
    )
  }

  const { turn } = state
  const busy = session.busy
  const canceling = turn.kind === 'canceling'
  // A new session reads as `interrupted` until the autostart effect has submitted it: that is not a failure to show.
  const awaitingAutostart = autostart && turn.kind === 'error' && turn.code === 'interrupted' && state.session?.messages.length === 0
  const error = turn.kind === 'error' && !awaitingAutostart ? turn : null
  const retryAlert = (code: TurnErrorCode) => (
    <TurnErrorAlert
      code={code}
      blockedReason={blockedReason}
      onRetry={session.retry}
      onRestart={session.restartWithHistory}
    />
  )

  if (state.base.kind === 'result' && state.session) {
    const refineFailed = error?.step === 'refine'
    const chosen = chosenFor(state)
    return (
      <div className="p-6">
        <ResultView
          result={state.base.result}
          links={chosen.links}
          sessionId={sessionId}
          refining={busy && turn.kind !== 'idle' && turn.step === 'refine'}
          canceling={canceling}
          turns={refineTurns(state.session.messages)}
          blockedReason={blockedReason}
          refineError={refineFailed && error ? retryAlert(error.code) : undefined}
          onRefine={session.refine}
          onCancelRefine={session.cancel}
          onNewIdea={() => void navigate('/generator')}
        />
      </div>
    )
  }

  const row = session.row
  return (
    <>
      <Heading />
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-6 pt-6">
        {busy && <BridgeProgress label={progressLabel(state)} canceling={canceling} onCancel={session.cancel} />}
        {error && retryAlert(error.code)}
        {state.base.kind === 'idea' && (
          <section aria-label="Your idea" className="space-y-3 rounded-lg border bg-card p-4 shadow-xs inset-shadow-glass">
            <h2 className="text-base font-semibold">Your idea</h2>
            <p className="text-sm whitespace-pre-wrap">{row.intent}</p>
            {turn.kind === 'idle' && (
              <Button type="button" disabled={blockedReason !== null} onClick={() => submitIdea()}>
                Generate
              </Button>
            )}
            {turn.kind === 'idle' && blockedReason && (
              <Alert variant={health === 'claude_missing' ? 'warning' : 'destructive'}>
                <AlertTitle>{healthCopy(health as Exclude<typeof health, 'ok'>).label}</AlertTitle>
                <AlertDescription>{blockedReason}</AlertDescription>
              </Alert>
            )}
          </section>
        )}
      </div>
    </>
  )
}

function progressLabel(state: MachineState): string {
  const { turn } = state
  if (turn.kind !== 'running' && turn.kind !== 'canceling') return ''
  if (turn.step === 'refine') return 'Applying your changes…'
  return turn.choosing ? 'Choosing the right keywords for your idea…' : 'Writing your prompt…'
}

import { useQuery } from '@tanstack/react-query'
import { History, SearchX } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { RefChip } from '@/features/library'
import { refKey } from '@shared/library'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { healthQueryOptions, toHealthState } from '@/lib/bridge'
import { BridgeProgress, healthCopy, TurnErrorAlert } from './BridgeProgress'
import { ClarifyStep } from './ClarifyStep'
import type { MachineState, TurnErrorCode } from './machine'
import { refineTurns } from './RefineChat'
import { ResultView } from './ResultView'
import { useGeneratorSession } from './useGeneratorSession'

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
      description="Turn an idea into one prompt that names your Library items."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/generator/history">
            <History aria-hidden="true" />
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

  // Coming from the idea page: start the first clarify turn once, then drop the flag so a reload does not repeat it.
  const autostarted = useRef(false)
  const autostart = (location.state as { autostart?: boolean } | null)?.autostart === true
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
          icon={SearchX}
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
  const error = turn.kind === 'error' ? turn : null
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
    return (
      <div className="p-6">
        <ResultView
          result={state.base.result}
          libraryItems={state.session.libraryItems}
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
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Library items:</span>
              {row.library_items.length === 0 ? (
                <span>None</span>
              ) : (
                <ul aria-label="Library items" className="flex flex-wrap gap-2">
                  {row.library_items.map((item) => (
                    <li key={refKey(item)} className="max-w-full">
                      <RefChip reference={item} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {turn.kind === 'idle' && (
              <Button type="button" disabled={blockedReason !== null} onClick={submitIdea}>
                Analyze idea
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
      {state.base.kind === 'clarify' && state.base.response.questions.length > 0 && (
        <ClarifyStep
          round={state.base.round}
          response={state.base.response}
          busy={busy}
          blockedReason={blockedReason}
          onContinue={session.submitAnswers}
          onGenerateNow={session.generateNow}
        />
      )}
    </>
  )
}

function progressLabel(state: MachineState): string {
  const { turn, base } = state
  if (turn.kind !== 'running' && turn.kind !== 'canceling') return ''
  if (turn.step === 'clarify') return base.kind === 'idea' ? 'Analyzing your idea…' : 'Thinking about your answers…'
  return turn.step === 'refine' ? 'Applying your changes…' : 'Generating files…'
}

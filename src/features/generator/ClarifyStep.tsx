import { useState } from 'react'
import type { Answer, ClarifyResponse } from '@shared/generator'
import { Button } from '@/components/ui/button'
import { ClarifyQuestion, defaultAnswer } from './ClarifyQuestion'
import { MAX_CLARIFY_ROUNDS, type Round } from './machine'

export type ClarifyStepProps = {
  round: Round
  response: ClarifyResponse
  /** A bridge call is running (or canceling): everything is disabled (PROM-E15). */
  busy: boolean
  /** Why Continue and Generate now are disabled (the bridge is not OK, PROM-D7); shown as a hint. */
  blockedReason?: string | null
  onContinue: (answers: Answer[]) => void
  onGenerateNow: (answers: Answer[]) => void
}

const initialAnswers = (response: ClarifyResponse): Answer[] => response.questions.map(defaultAnswer)

/** One clarify round (PROM-AC31, AC33, AC34). Answers live here; the parent only sees them on submit. */
export function ClarifyStep({ round, response, busy, blockedReason = null, onContinue, onGenerateNow }: ClarifyStepProps) {
  const [answers, setAnswers] = useState(() => initialAnswers(response))
  // A new round brings a new response: start from its recommended options. `busy` changes keep the answers.
  const [seen, setSeen] = useState(response)
  if (seen !== response) {
    setSeen(response)
    setAnswers(initialAnswers(response))
  }

  const last = round === MAX_CLARIFY_ROUNDS
  return (
    <section aria-label="Clarifying questions" className="mx-auto w-full max-w-[720px] space-y-6 p-6">
      <p className="text-sm text-muted-foreground">
        Round {round} of {MAX_CLARIFY_ROUNDS}
      </p>
      <div className="space-y-1">
        <h2 className="text-base font-semibold">Summary</h2>
        <p className="text-sm">{response.summary}</p>
      </div>
      {response.assumptions.length > 0 && (
        <div className="space-y-1">
          <h2 className="text-base font-semibold">Assumptions</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {response.assumptions.map((assumption, index) => (
              <li key={index}>{assumption}</li>
            ))}
          </ul>
        </div>
      )}
      {response.questions.map((question, index) => (
        <ClarifyQuestion
          key={question.id}
          question={question}
          value={answers[index] ?? defaultAnswer(question)}
          disabled={busy}
          onChange={(answer) => setAnswers((current) => current.map((a, i) => (i === index ? answer : a)))}
        />
      ))}
      {blockedReason && (
        <p id="clarify-hint" className="text-sm text-muted-foreground">
          {blockedReason}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={busy || blockedReason !== null}
          aria-describedby={blockedReason ? 'clarify-hint' : undefined}
          onClick={() => onGenerateNow(answers)}
        >
          Generate now
        </Button>
        <Button
          type="button"
          disabled={busy || blockedReason !== null}
          aria-describedby={blockedReason ? 'clarify-hint' : undefined}
          onClick={() => onContinue(answers)}
        >
          {last ? 'Generate' : 'Continue'}
        </Button>
      </div>
    </section>
  )
}

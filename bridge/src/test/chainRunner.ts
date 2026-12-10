import { generationJsonSchema, libraryChoiceJsonSchema, promptSpecJsonSchema, type LibraryChoice, type PromptSpec } from '@shared/generator'
import type { ClaudeRunInput, ClaudeRunResult } from '../claude/run'

/** The three calls of step `generate` (GSPLIT): P1 chon-library-item, P2 viet-prompt-spec, P3 dong-goi-ket-qua. */
export type ChainStep = 'p1' | 'p2' | 'p3'

export const P1_SID = 'a1111111-1111-4111-8111-111111111111'
export const P2_SID = 'b2222222-2222-4222-8222-222222222222'
export const P3_SID = 'c3333333-3333-4333-8333-333333333333'

export const noChoice: LibraryChoice = { items: [], missing_items: [], note: null }
export const spec: PromptSpec = { prompt_body: 'BODY-FROM-P2', assumptions: [] }
export const result = { name: 'my-prompt', summary: 'S', files: [{ path: 'prompt.md', content: 'Hello' }] }

/** Which step a `--json-schema` belongs to; compared by content so a schema parsed back from argv matches too. */
export function stepOfSchema(schema: unknown): ChainStep {
  const text = JSON.stringify(schema)
  if (text === JSON.stringify(libraryChoiceJsonSchema)) return 'p1'
  if (text === JSON.stringify(promptSpecJsonSchema)) return 'p2'
  if (text === JSON.stringify(generationJsonSchema)) return 'p3'
  throw new Error('chainRunner: unknown schema')
}

export type StepAnswer = {
  /** The `structured_output` of this step. */
  out?: unknown
  claudeSessionId?: string
  /** Replaces the whole answer (to throw a ClaudeError or hang until the signal aborts). */
  run?: (input: ClaudeRunInput) => Promise<ClaudeRunResult>
}

/** The default `structured_output` of each step. */
export const defaultOut = (step: ChainStep): unknown => (step === 'p1' ? noChoice : step === 'p2' ? spec : result)
const defaultSid: Record<ChainStep, string> = { p1: P1_SID, p2: P2_SID, p3: P3_SID }

/** A fake runner for a three-call chain: answers each call by its `schema`, and records the calls in order. */
export function chainRunner(answers: Partial<Record<ChainStep, StepAnswer>> = {}) {
  const calls: { step: ChainStep; input: ClaudeRunInput }[] = []
  const runner = async (input: ClaudeRunInput): Promise<ClaudeRunResult> => {
    const step = stepOfSchema(input.schema)
    calls.push({ step, input })
    const answer = answers[step] ?? {}
    if (answer.run) return answer.run(input)
    return { claudeSessionId: answer.claudeSessionId ?? defaultSid[step], structuredOutput: 'out' in answer ? answer.out : defaultOut(step) }
  }
  return {
    runner,
    calls,
    steps: () => calls.map((c) => c.step),
    input: (step: ChainStep) => calls.find((c) => c.step === step)?.input,
    prompt: (step: ChainStep) => calls.find((c) => c.step === step)?.input.prompt,
  }
}

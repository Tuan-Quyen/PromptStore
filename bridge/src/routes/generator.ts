import { Hono, type Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import {
  CancelRequest,
  LibraryChoice,
  PromptResult,
  PromptSpec,
  TurnRequest,
  generationJsonSchema,
  libraryChoiceJsonSchema,
  promptSpecJsonSchema,
} from '@shared/generator'
import { CLAUDE_MAX_TURNS } from '../claude/args'
import { ClaudeError, type ClaudeRunInput, type ClaudeRunResult } from '../claude/run'
import { errorBody } from '../guard'
import { buildChoosePrompt, buildPackagePrompt, buildRefinePrompt, buildSpecPrompt } from '../prompts'
import type { RunRegistry } from '../runs'

export type ClaudeRunner = (input: ClaudeRunInput) => Promise<ClaudeRunResult>

export type GeneratorRouteDeps = {
  runner: ClaudeRunner
  runs: RunRegistry
  bin: string
  /** Read per run, so a settings change applies to the next run. */
  getTimeoutMs: () => number
}

const invalid = (c: Context, message = 'Invalid request') => c.json(errorBody('invalid_request', message), 400)

/** Parses the body as JSON and validates it; null when it is not valid JSON or fails the schema. */
async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    return null
  }
  const parsed = schema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** One `claude -p` call of a turn: bin, max turns, timeout and signal are fixed by the route. */
type Call = (args: { prompt: string; schema: Record<string, unknown>; resumeId?: string | undefined }) => Promise<ClaudeRunResult>

/** What a turn answers with; null when a Claude answer fails its schema (422 schema_violation). */
type Outcome = { claudeSessionId: string; data: PromptResult } | null

/**
 * Step `generate` (GSPLIT, ADR-0020): P1 picks a Library item, P2 writes the prompt body, P3 packages the result.
 * Each call starts after the previous one validated; any throw ends the chain. Only P1 resumes the user's Claude
 * session (it alone needs the Library block a resumed session holds), so the session id returned is P1's, else P2's.
 */
async function runGenerate(req: TurnRequest, libraryResumed: boolean, call: Call): Promise<Outcome> {
  const { libraryItems, categories, tags, intent, history } = req

  let choice: LibraryChoice | null = null
  let claudeSessionId: string | undefined
  // P1 runs only when a Library block can exist: items sent now, or a resumed session that holds one.
  if (libraryItems.length > 0 || libraryResumed) {
    const p1 = await call({
      prompt: buildChoosePrompt({ intent, libraryItems, libraryResumed }),
      schema: libraryChoiceJsonSchema,
      resumeId: req.claudeSessionId ?? undefined,
    })
    const parsed = LibraryChoice.safeParse(p1.structuredOutput)
    if (!parsed.success) return null
    choice = parsed.data
    claudeSessionId = p1.claudeSessionId
  }

  const p2 = await call({ prompt: buildSpecPrompt({ intent, history, choice }), schema: promptSpecJsonSchema })
  const spec = PromptSpec.safeParse(p2.structuredOutput)
  if (!spec.success) return null
  claudeSessionId ??= p2.claudeSessionId

  const p3 = await call({ prompt: buildPackagePrompt({ spec: spec.data, choice, categories, tags }), schema: generationJsonSchema })
  const data = PromptResult.safeParse(p3.structuredOutput)
  if (!data.success) return null
  return { claudeSessionId, data: data.data }
}

/** The turn to run by step; null when a refine request lacks its files or message. */
function plan(req: TurnRequest): ((call: Call) => Promise<Outcome>) | null {
  const { libraryItems, categories, tags, intent, history } = req
  // GLEAN-AC9: an empty list on a resumed turn means "unchanged" only when the browser says so (libraryResumed true);
  // an explicit false means the user emptied the Library; no flag (older client) means neither notice.
  const libraryResumed = libraryItems.length === 0 && req.libraryResumed === true
  const libraryEmptied = libraryItems.length === 0 && req.libraryResumed === false && req.claudeSessionId != null
  switch (req.step) {
    case 'generate':
      return (call) => runGenerate(req, libraryResumed, call)
    case 'refine': {
      const { files, message } = req
      if (!files || !message) return null
      const prompt = buildRefinePrompt({ libraryItems, libraryResumed, libraryEmptied, categories, tags, intent, files, message, history })
      return async (call) => {
        const result = await call({ prompt, schema: generationJsonSchema, resumeId: req.claudeSessionId ?? undefined })
        const data = PromptResult.safeParse(result.structuredOutput)
        return data.success ? { claudeSessionId: result.claudeSessionId, data: data.data } : null
      }
    }
  }
}

export function generatorRoute({ runner, runs, bin, getTimeoutMs }: GeneratorRouteDeps) {
  const app = new Hono()

  app.post('/generator/turn', async (c) => {
    const req = await parseBody(c, TurnRequest)
    if (!req) return invalid(c)
    const turn = plan(req)
    if (!turn) return invalid(c, 'files and message are required for refine')

    const run = runs.register(req.sessionId)
    if (!run) return c.json(errorBody('session_busy', 'A request is already running for this session'), 409)

    // A client that disconnects aborts its run (the cancel route and the timeout use the same controller).
    const clientSignal = c.req.raw.signal
    const onClientAbort = () => run.controller.abort()
    if (clientSignal.aborted) onClientAbort()
    else clientSignal.addEventListener('abort', onClientAbort, { once: true })

    try {
      // Read once per turn; every call of the chain gets the same limit.
      const timeoutMs = getTimeoutMs()
      const outcome = await turn((args) =>
        runner({ bin, maxTurns: CLAUDE_MAX_TURNS, timeoutMs, signal: run.controller.signal, ...args }),
      )
      if (!outcome) return c.json(errorBody('schema_violation', 'Unexpected response from Claude'), 422)
      return c.json(outcome)
    } catch (err) {
      if (err instanceof ClaudeError) {
        return c.json(errorBody(err.code, err.message), err.status as ContentfulStatusCode)
      }
      // Anything else is an internal fault: fixed text, never the raw error (PROM-E13).
      return c.json(errorBody('claude_failed', 'Claude failed to produce a result'), 502)
    } finally {
      clientSignal.removeEventListener('abort', onClientAbort)
      run.release()
    }
  })

  app.post('/generator/cancel', async (c) => {
    const req = await parseBody(c, CancelRequest)
    if (!req) return invalid(c)
    return c.json({ canceled: await runs.cancel(req.sessionId) })
  })

  return app
}

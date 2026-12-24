import { Hono, type Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import {
  CancelRequest,
  KeywordChoice,
  KeywordsRequest,
  PromptResult,
  PromptSpec,
  TurnRequest,
  generationJsonSchema,
  keywordChoiceJsonSchema,
  promptSpecJsonSchema,
} from '@shared/generator'
import { CLAUDE_MAX_TURNS } from '../claude/args'
import { ClaudeError, type ClaudeRunInput, type ClaudeRunResult } from '../claude/run'
import { errorBody } from '../guard'
import { buildKeywordsPrompt, buildPackagePrompt, buildRefinePrompt, buildSpecPrompt, checkKeywordChoice } from '../prompts'
import { callLinesPrefix } from '../prompts/shared'
import type { RunRegistry } from '../runs'

export type ClaudeRunner = (input: ClaudeRunInput) => Promise<ClaudeRunResult>

export type GeneratorRouteDeps = {
  runner: ClaudeRunner
  runs: RunRegistry
  bin: string
  /** Read per run, so a settings change applies to the next run. */
  getTimeoutMs: () => number
}

/** Step K never blocks a generate for long: its own limit, or the bridge setting when that is smaller. */
export const KEYWORDS_TIMEOUT_MS = 45_000

const invalid = (c: Context, message = 'Invalid request') => c.json(errorBody('invalid_request', message), 400)

/**
 * The one validation failure the caller is told about: a history message over its size limit (I18). Path and limit are ours, never
 * the content.
 */
function sizeMessage(error: z.ZodError): string | undefined {
  const issue = error.issues.find(
    (i) => i.path[0] === 'history' && (i.path[2] === 'payload' || i.path[2] === 'at') && (i.code === 'custom' || i.code === 'too_big'),
  )
  return issue && `${issue.path.join('.')}: ${issue.message}`
}

/** Parses the body as JSON and validates it; `data` is null when it is not valid JSON or fails the schema. */
async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<{ data: z.infer<T> | null; reason?: string | undefined }> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    return { data: null }
  }
  const parsed = schema.safeParse(raw)
  return parsed.success ? { data: parsed.data } : { data: null, reason: sizeMessage(parsed.error) }
}

/** One `claude -p` call of a turn: bin, max turns, timeout and signal are fixed by the route. */
type Call = (args: { prompt: string; schema: Record<string, unknown>; resumeId?: string | undefined }) => Promise<ClaudeRunResult>

/** What a turn answers with; null when a Claude answer fails its schema (422 schema_violation). */
type Outcome = { claudeSessionId: string; data: PromptResult } | null

/**
 * Step `generate` (ADR-0023): P2 writes the prompt body, P3 packages the result, then the bridge puts the linked items'
 * call lines (one per link, then a blank line) before the file and re-validates it. Neither call resumes the user's
 * Claude session (history carries a restart), so the session id returned is P2's. No call sees a Library list.
 */
async function runGenerate(req: TurnRequest, call: Call): Promise<Outcome> {
  const { categories, tags, intent, history, keywords, links } = req

  const p2 = await call({ prompt: buildSpecPrompt({ intent, history, keywords, links }), schema: promptSpecJsonSchema })
  const spec = PromptSpec.safeParse(p2.structuredOutput)
  if (!spec.success) return null

  const p3 = await call({ prompt: buildPackagePrompt({ spec: spec.data, intent, categories, tags }), schema: generationJsonSchema })
  const packaged = PromptResult.safeParse(p3.structuredOutput)
  if (!packaged.success) return null

  const prefix = callLinesPrefix(links)
  if (!prefix) return { claudeSessionId: p2.claudeSessionId, data: packaged.data }
  // The lines go in front of the one file; the whole result must still fit PromptResult (size, one file).
  const [file] = packaged.data.files
  const data = PromptResult.safeParse({ ...packaged.data, files: [{ ...file, content: prefix + file!.content }] })
  if (!data.success) return null
  return { claudeSessionId: p2.claudeSessionId, data: data.data }
}

/** The turn to run by step; null when a refine request lacks its files or message. */
function plan(req: TurnRequest): ((call: Call) => Promise<Outcome>) | null {
  const { categories, tags, intent, history } = req
  switch (req.step) {
    case 'generate':
      return (call) => runGenerate(req, call)
    case 'refine': {
      const { files, message } = req
      if (!files || !message) return null
      const prompt = buildRefinePrompt({ categories, tags, intent, files, message, history })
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

  /**
   * Registers the session in the run registry (409 when busy), aborts the run when the client disconnects (the cancel
   * route and the timeout use the same controller), maps errors to fixed texts (PROM-E13) and releases the session.
   */
  async function withRun(c: Context, sessionId: string, work: (signal: AbortSignal) => Promise<Response>): Promise<Response> {
    const run = runs.register(sessionId)
    if (!run) return c.json(errorBody('session_busy', 'A request is already running for this session'), 409)

    const clientSignal = c.req.raw.signal
    const onClientAbort = () => run.controller.abort()
    if (clientSignal.aborted) onClientAbort()
    else clientSignal.addEventListener('abort', onClientAbort, { once: true })

    try {
      return await work(run.controller.signal)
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
  }

  app.post('/generator/turn', async (c) => {
    const { data: req, reason } = await parseBody(c, TurnRequest)
    if (!req) return invalid(c, reason)
    const turn = plan(req)
    if (!turn) return invalid(c, 'files and message are required for refine')

    return withRun(c, req.sessionId, async (signal) => {
      // Read once per turn; every call of the chain gets the same limit.
      const timeoutMs = getTimeoutMs()
      const outcome = await turn((args) => runner({ bin, maxTurns: CLAUDE_MAX_TURNS, timeoutMs, signal, ...args }))
      if (!outcome) return c.json(errorBody('schema_violation', 'Unexpected response from Claude'), 422)
      return c.json(outcome)
    })
  })

  // Step K (ADR-0023): choose keywords for the idea from the names the browser sends. Only pairs that were sent come back.
  app.post('/generator/keywords', async (c) => {
    const { data: req } = await parseBody(c, KeywordsRequest)
    if (!req) return invalid(c)

    return withRun(c, req.sessionId, async (signal) => {
      const timeoutMs = Math.min(getTimeoutMs(), KEYWORDS_TIMEOUT_MS)
      const answer = await runner({
        bin,
        maxTurns: CLAUDE_MAX_TURNS,
        timeoutMs,
        signal,
        prompt: buildKeywordsPrompt(req),
        schema: keywordChoiceJsonSchema,
      })
      const choice = KeywordChoice.safeParse(answer.structuredOutput)
      if (!choice.success) return c.json(errorBody('schema_violation', 'Unexpected response from Claude'), 422)
      return c.json({ keywords: checkKeywordChoice(req.dictionary, choice.data) })
    })
  })

  app.post('/generator/cancel', async (c) => {
    const { data: req } = await parseBody(c, CancelRequest)
    if (!req) return invalid(c)
    return c.json({ canceled: await runs.cancel(req.sessionId) })
  })

  return app
}

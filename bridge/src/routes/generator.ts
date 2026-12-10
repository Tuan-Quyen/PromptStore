import { Hono, type Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import {
  CancelRequest,
  ClarifyResponse,
  TurnRequest,
  clarifyJsonSchema,
  generationJsonSchema,
  PromptResult,
} from '@shared/generator'
import { CLAUDE_MAX_TURNS } from '../claude/args'
import { ClaudeError, type ClaudeRunInput, type ClaudeRunResult } from '../claude/run'
import { errorBody } from '../guard'
import { buildClarifyPrompt, buildGeneratePrompt, buildRefinePrompt } from '../prompts'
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

/** Prompt + JSON schema by step; null when a refine request lacks its files or message. */
function plan(req: TurnRequest): { prompt: string; schema: Record<string, unknown> } | null {
  const { libraryItems, categories, intent, answers, history } = req
  switch (req.step) {
    case 'clarify':
      return { prompt: buildClarifyPrompt({ libraryItems, intent, answers, history }), schema: clarifyJsonSchema }
    case 'generate':
      return { prompt: buildGeneratePrompt({ libraryItems, categories, intent, answers, history }), schema: generationJsonSchema }
    case 'refine': {
      const { files, message } = req
      if (!files || !message) return null
      return { prompt: buildRefinePrompt({ libraryItems, categories, intent, files, message, history }), schema: generationJsonSchema }
    }
  }
}

export function generatorRoute({ runner, runs, bin, getTimeoutMs }: GeneratorRouteDeps) {
  const app = new Hono()

  app.post('/generator/turn', async (c) => {
    const req = await parseBody(c, TurnRequest)
    if (!req) return invalid(c)
    const built = plan(req)
    if (!built) return invalid(c, 'files and message are required for refine')

    const run = runs.register(req.sessionId)
    if (!run) return c.json(errorBody('session_busy', 'A request is already running for this session'), 409)

    // A client that disconnects aborts its run (the cancel route and the timeout use the same controller).
    const clientSignal = c.req.raw.signal
    const onClientAbort = () => run.controller.abort()
    if (clientSignal.aborted) onClientAbort()
    else clientSignal.addEventListener('abort', onClientAbort, { once: true })

    try {
      const result = await runner({
        bin,
        prompt: built.prompt,
        schema: built.schema,
        maxTurns: CLAUDE_MAX_TURNS,
        resumeId: req.claudeSessionId ?? undefined,
        timeoutMs: getTimeoutMs(),
        signal: run.controller.signal,
      })
      const schema = req.step === 'clarify' ? ClarifyResponse : PromptResult
      const data = schema.safeParse(result.structuredOutput)
      if (!data.success) return c.json(errorBody('schema_violation', 'Unexpected response from Claude'), 422)
      return c.json({ claudeSessionId: result.claudeSessionId, data: data.data })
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

import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { InboxGenerated, InboxSendRequest, inboxGeneratedJsonSchema } from '@shared/inbox'
import { CLAUDE_MAX_TURNS } from '../claude/args'
import { ClaudeError } from '../claude/run'
import { errorBody } from '../guard'
import { buildInboxPrompt } from '../inbox/prompt'
import { InboxFullError, type InboxStore } from '../inbox/store'
import type { ClaudeRunner } from './generator'

export type InboxRouteDeps = {
  store: InboxStore
  runner: ClaudeRunner
  bin: string
  /** Read per run, so a settings change applies to the next run. */
  getTimeoutMs: () => number
}

/**
 * GET /inbox lists pending drafts; POST /inbox adds ready drafts or asks Claude to write one from an intent;
 * DELETE /inbox/:id drops a draft (after the app saved it, or the admin discarded it).
 */
export function inboxRoute({ store, runner, bin, getTimeoutMs }: InboxRouteDeps) {
  const app = new Hono()

  app.get('/inbox', async (c) => c.json({ drafts: await store.list() }))

  app.post('/inbox', async (c) => {
    let raw: unknown
    try {
      raw = await c.req.json()
    } catch {
      return c.json(errorBody('invalid_request', 'Invalid request'), 400)
    }
    const parsed = InboxSendRequest.safeParse(raw)
    if (!parsed.success) return c.json(errorBody('invalid_request', 'Invalid request'), 400)
    const req = parsed.data

    try {
      if ('drafts' in req) {
        const saved = await store.add(req.drafts.map((d) => ({ ...d, source: 'import' as const })))
        return c.json({ drafts: saved }, 201)
      }

      const controller = new AbortController()
      const clientSignal = c.req.raw.signal
      const onAbort = () => controller.abort()
      if (clientSignal.aborted) onAbort()
      else clientSignal.addEventListener('abort', onAbort, { once: true })
      let output: unknown
      try {
        const result = await runner({
          bin,
          prompt: buildInboxPrompt({ intent: req.intent, category: req.category }),
          schema: inboxGeneratedJsonSchema,
          maxTurns: CLAUDE_MAX_TURNS,
          timeoutMs: getTimeoutMs(),
          signal: controller.signal,
        })
        output = result.structuredOutput
      } finally {
        clientSignal.removeEventListener('abort', onAbort)
      }
      const generated = InboxGenerated.safeParse(output)
      if (!generated.success) return c.json(errorBody('schema_violation', 'Unexpected response from Claude'), 422)
      const saved = await store.add([{ ...generated.data, source: 'generated', intent: req.intent }])
      return c.json({ drafts: saved }, 201)
    } catch (err) {
      if (err instanceof InboxFullError) return c.json(errorBody('inbox_full', err.message), 409)
      if (err instanceof ClaudeError) return c.json(errorBody(err.code, err.message), err.status as ContentfulStatusCode)
      return c.json(errorBody('claude_failed', 'Claude failed to produce a result'), 502)
    }
  })

  app.delete('/inbox/:id', async (c) => {
    const removed = await store.remove(c.req.param('id'))
    return removed ? c.json({ removed: true }) : c.json(errorBody('not_found', 'Draft not found'), 404)
  })

  return app
}

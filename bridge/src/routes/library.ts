import { Hono } from 'hono'
import { errorBody } from '../guard'
import type { ScanOutcome } from '../library/scan'

export type LibraryRouteDeps = {
  /** Runs one scan; the roots are fixed by the server (ADR-0006), never by the request. */
  scan: () => Promise<ScanOutcome>
}

/**
 * GET /library/scan: read-only metadata of the local Claude Code install (ADR-0006). Reads no body, no query
 * and no header of the request, spawns no Claude, and answers a fixed text on failure so no path leaks.
 */
export function libraryRoute({ scan }: LibraryRouteDeps) {
  // Concurrent requests share one running scan; nothing is kept once it settles.
  let running: Promise<ScanOutcome> | null = null
  const sharedScan = () =>
    (running ??= (async () => scan())().finally(() => {
      running = null
    }))

  return new Hono().get('/library/scan', async (c) => {
    let outcome: ScanOutcome
    try {
      outcome = await sharedScan()
    } catch {
      return c.json(errorBody('internal_error', 'Internal error'), 500)
    }
    if (!outcome.found) return c.json(errorBody('claude_dir_not_found', 'Claude Code folder not found'), 404)
    return c.json(outcome.response)
  })
}

import { Hono } from 'hono'
import os from 'node:os'
import type { AllowedOrigin } from '@shared/allowedOrigin'
import { createHealthChecker, type ClaudeHealth } from './claude/health'
import { runClaude } from './claude/run'
import { errorBody, guardChain } from './guard'
import { generatorRoute, type ClaudeRunner } from './routes/generator'
import { createInboxStore, type InboxStore } from './inbox/store'
import { scanLibrary, type ScanOutcome } from './library/scan'
import { healthRoute } from './routes/health'
import { inboxRoute } from './routes/inbox'
import { libraryRoute } from './routes/library'
import { createRunRegistry } from './runs'

// Same default as BRIDGE_CLAUDE_TIMEOUT_MS in env.ts; index.ts passes the configured value.
const DEFAULT_CLAUDE_TIMEOUT_MS = 120_000
/** The Claude CLI is the user's default install, resolved through PATH. */
const CLAUDE_BIN_DEFAULT = 'claude'

export type AppOptions = {
  token: string
  allowed: AllowedOrigin
  /** Test seam; defaults to `claude`, found via PATH (spawned with shell:false, ADR-0003). */
  claudeBin?: string | undefined
  /** Test seam; defaults to a cached `claude --version` check. */
  checkClaude?: () => Promise<ClaudeHealth>
  /** Per-run Claude timeout (BRIDGE_CLAUDE_TIMEOUT_MS). */
  claudeTimeoutMs?: number | undefined
  /** Test seam; defaults to runClaude. */
  runner?: ClaudeRunner
  /** Test seam; defaults to a file store under `.data/inbox`. */
  inbox?: InboxStore
  /** Absolute dirs from LIBRARY_EXTRA_PLUGIN_DIRS (server env only; never from a request). */
  extraPluginDirs?: readonly string[] | undefined
  /** Test seam; defaults to a read-only scan of the real home folder. */
  libraryScan?: () => Promise<ScanOutcome>
}

export function createApp(opts: AppOptions) {
  const bin = opts.claudeBin ?? CLAUDE_BIN_DEFAULT
  const checkClaude = opts.checkClaude ?? createHealthChecker({ bin })
  const runner: ClaudeRunner = opts.runner ?? ((input) => runClaude(input))
  const app = new Hono()

  app.use('/api/*', ...guardChain({ token: opts.token, allowed: opts.allowed }))
  app.route('/api', healthRoute(checkClaude))
  app.route(
    '/api',
    generatorRoute({ runner, runs: createRunRegistry(), bin, timeoutMs: opts.claudeTimeoutMs ?? DEFAULT_CLAUDE_TIMEOUT_MS }),
  )
  app.route(
    '/api',
    inboxRoute({
      store: opts.inbox ?? createInboxStore(),
      runner,
      bin,
      timeoutMs: opts.claudeTimeoutMs ?? DEFAULT_CLAUDE_TIMEOUT_MS,
    }),
  )

  app.route(
    '/api',
    libraryRoute({
      scan: opts.libraryScan ?? (() => scanLibrary({ claudeHome: os.homedir(), extraPluginDirs: opts.extraPluginDirs ?? [] })),
    }),
  )

  app.notFound((c) => c.json(errorBody('not_found', 'Not found'), 404))
  app.onError((_err, c) => c.json(errorBody('internal_error', 'Internal error'), 500))
  return app
}

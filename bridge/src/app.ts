import { Hono } from 'hono'
import os from 'node:os'
import type { AllowedOrigin } from '@shared/allowedOrigin'
import { createHealthChecker, type ClaudeHealth } from './claude/health'
import { runClaude } from './claude/run'
import { defaultConfigPath, saveBridgeSettings } from './config'
import { errorBody, guardChain } from './guard'
import { generatorRoute, type ClaudeRunner } from './routes/generator'
import { createInboxStore, type InboxStore } from './inbox/store'
import { scanLibrary, type ScanOutcome } from './library/scan'
import { healthRoute } from './routes/health'
import { inboxRoute } from './routes/inbox'
import { libraryRoute } from './routes/library'
import { createSettingsStore, settingsRoute } from './routes/settings'
import { createRunRegistry } from './runs'

// Same default as claudeTimeoutMs in config.ts; index.ts passes the configured value.
const DEFAULT_CLAUDE_TIMEOUT_MS = 120_000
/** The Claude CLI is the user's default install, resolved through PATH. */
const CLAUDE_BIN_DEFAULT = 'claude'

export type AppOptions = {
  token: string
  /** The one browser origin allowed to call the bridge (CORS), from the config file. */
  allowed: AllowedOrigin
  /** The port the bridge listens on: the Host header must name it (never the dev server's port). */
  port: number
  /** Test seam; defaults to `claude`, found via PATH (spawned with shell:false, ADR-0003). */
  claudeBin?: string | undefined
  /** Test seam; defaults to a cached `claude --version` check. */
  checkClaude?: () => Promise<ClaudeHealth>
  /** Initial per-run Claude timeout (claudeTimeoutMs in bridge.json); PUT /api/settings changes it live. */
  claudeTimeoutMs?: number | undefined
  /** Test seam; defaults to runClaude. */
  runner?: ClaudeRunner
  /** Test seam; defaults to a file store under `.data/inbox`. */
  inbox?: InboxStore
  /** Initial absolute dirs (extraPluginDirs in bridge.json); PUT /api/settings changes them live. */
  extraPluginDirs?: readonly string[] | undefined
  /** Test seam; defaults to a read-only scan of the real home folder. */
  libraryScan?: () => Promise<ScanOutcome>
}

export function createApp(opts: AppOptions) {
  const bin = opts.claudeBin ?? CLAUDE_BIN_DEFAULT
  const checkClaude = opts.checkClaude ?? createHealthChecker({ bin })
  const runner: ClaudeRunner = opts.runner ?? ((input) => runClaude(input))
  const app = new Hono()
  // Live settings: routes read them per run / per scan; a valid PUT writes the config file first.
  const configPath = defaultConfigPath()
  const settings = createSettingsStore(
    {
      claudeTimeoutMs: opts.claudeTimeoutMs ?? DEFAULT_CLAUDE_TIMEOUT_MS,
      extraPluginDirs: opts.extraPluginDirs ?? [],
    },
    (patch) => saveBridgeSettings(patch, configPath),
  )

  app.use('/api/*', ...guardChain({ token: opts.token, allowed: opts.allowed, port: opts.port }))
  app.route('/api', healthRoute(checkClaude))
  app.route(
    '/api',
    generatorRoute({ runner, runs: createRunRegistry(), bin, getTimeoutMs: () => settings.get().claudeTimeoutMs }),
  )
  app.route(
    '/api',
    inboxRoute({
      store: opts.inbox ?? createInboxStore(),
      runner,
      bin,
      getTimeoutMs: () => settings.get().claudeTimeoutMs,
    }),
  )

  app.route(
    '/api',
    libraryRoute({
      scan:
        opts.libraryScan ??
        (() => scanLibrary({ claudeHome: os.homedir(), extraPluginDirs: settings.get().extraPluginDirs })),
    }),
  )
  app.route('/api', settingsRoute({ store: settings, port: opts.port, allowedOrigin: opts.allowed.origin }))

  app.notFound((c) => c.json(errorBody('not_found', 'Not found'), 404))
  app.onError((_err, c) => c.json(errorBody('internal_error', 'Internal error'), 500))
  return app
}

import path from 'node:path'
import { Hono, type Context } from 'hono'
import { BridgeSettingsPatch, describePatchIssue, type BridgeSettingsView } from '@shared/bridgeSettings'
import { errorBody } from '../guard'

/** The two settings that change while the bridge runs; routes read them per run / per scan. */
export type LiveSettings = {
  claudeTimeoutMs: number
  /** Absolute folders, at most 20. */
  extraPluginDirs: readonly string[]
}

export type SettingsStore = {
  get: () => LiveSettings
  /** Persists first, then swaps the live value; throws (store unchanged) when the write fails. */
  update: (patch: Partial<LiveSettings>) => void
}

/** `persist` writes the patch to the config file (see saveBridgeSettings). */
export function createSettingsStore(
  initial: LiveSettings,
  persist: (patch: { claudeTimeoutMs?: number; extraPluginDirs?: string[] }) => void,
): SettingsStore {
  let current: LiveSettings = { ...initial }
  return {
    get: () => current,
    update(patch) {
      persist({
        ...(patch.claudeTimeoutMs !== undefined && { claudeTimeoutMs: patch.claudeTimeoutMs }),
        ...(patch.extraPluginDirs !== undefined && { extraPluginDirs: [...patch.extraPluginDirs] }),
      })
      current = { ...current, ...patch }
    },
  }
}

export type SettingsRouteDeps = {
  store: SettingsStore
  /** What the bridge listens on and allows, fixed for this run: shown read-only, never writable over HTTP. */
  port: number
  allowedOrigin: string
}

const invalid = (c: Context, message: string) => c.json(errorBody('invalid_request', message), 400)

/**
 * GET /settings and PUT /settings (ADR-0010). The view never holds the token. PUT takes only the two live
 * fields; everything is validated here, the answer to a bad body names the field (and the line of a folder)
 * but never repeats the value.
 */
export function settingsRoute({ store, port, allowedOrigin }: SettingsRouteDeps) {
  const view = (): BridgeSettingsView => {
    const { claudeTimeoutMs, extraPluginDirs } = store.get()
    return { claudeTimeoutMs, extraPluginDirs: [...extraPluginDirs], port, allowedOrigin }
  }

  return new Hono()
    .get('/settings', (c) => c.json(view()))
    .put('/settings', async (c) => {
      let raw: unknown
      try {
        raw = await c.req.json()
      } catch {
        return invalid(c, 'body: must be valid JSON')
      }
      const parsed = BridgeSettingsPatch.safeParse(raw)
      if (!parsed.success) return invalid(c, describePatchIssue(parsed.error.issues[0]!))

      const { claudeTimeoutMs, extraPluginDirs } = parsed.data
      // The shared schema is platform-neutral; the bridge's own OS has the last word on "absolute".
      const relative = extraPluginDirs?.findIndex((dir) => !path.isAbsolute(dir)) ?? -1
      if (relative >= 0) return invalid(c, `extraPluginDirs.${relative}: must be an absolute folder`)

      try {
        store.update({
          ...(claudeTimeoutMs !== undefined && { claudeTimeoutMs }),
          ...(extraPluginDirs !== undefined && { extraPluginDirs }),
        })
      } catch {
        // Fixed text: the underlying error holds the config path.
        return c.json(errorBody('config_write_failed', 'Could not write the bridge settings'), 500)
      }
      return c.json(view())
    })
}

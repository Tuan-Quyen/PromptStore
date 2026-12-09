import { Hono, type Context } from 'hono'
import { BridgeSettingsPatch, describePatchIssue, type BridgeSettingsView } from '@shared/bridgeSettings'
import { errorBody } from '../guard'

/** The setting that changes while the bridge runs; routes read it per run. */
export type LiveSettings = {
  claudeTimeoutMs: number
}

export type SettingsStore = {
  get: () => LiveSettings
  /** Persists first, then swaps the live value; throws (store unchanged) when the write fails. */
  update: (patch: Partial<LiveSettings>) => void
}

/** `persist` writes the patch to the config file (see saveBridgeSettings). */
export function createSettingsStore(
  initial: LiveSettings,
  persist: (patch: { claudeTimeoutMs?: number }) => void,
): SettingsStore {
  let current: LiveSettings = { ...initial }
  return {
    get: () => current,
    update(patch) {
      persist({
        ...(patch.claudeTimeoutMs !== undefined && { claudeTimeoutMs: patch.claudeTimeoutMs }),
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
 * GET /settings and PUT /settings (ADR-0010). The view never holds the token. PUT takes only the live
 * field; everything is validated here, the answer to a bad body names the field but never repeats the value.
 */
export function settingsRoute({ store, port, allowedOrigin }: SettingsRouteDeps) {
  const view = (): BridgeSettingsView => {
    const { claudeTimeoutMs } = store.get()
    return { claudeTimeoutMs, port, allowedOrigin }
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

      const { claudeTimeoutMs } = parsed.data

      try {
        store.update({ ...(claudeTimeoutMs !== undefined && { claudeTimeoutMs }) })
      } catch {
        // Fixed text: the underlying error holds the config path.
        return c.json(errorBody('config_write_failed', 'Could not write the bridge settings'), 500)
      }
      return c.json(view())
    })
}

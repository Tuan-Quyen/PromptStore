import { z } from 'zod'

/** Limits of the settings the bridge lets a token holder change (ADR-0010); the bridge re-checks them. */
export const CLAUDE_TIMEOUT_MIN_MS = 1000
export const CLAUDE_TIMEOUT_MAX_MS = 3_600_000

/**
 * `PUT /api/settings` body. Strict on purpose: port, token and allowed origin are never writable over HTTP,
 * so any other key is an error.
 */
export const BridgeSettingsPatch = z.strictObject({
  claudeTimeoutMs: z.number().int().min(CLAUDE_TIMEOUT_MIN_MS).max(CLAUDE_TIMEOUT_MAX_MS).optional(),
})
export type BridgeSettingsPatch = z.infer<typeof BridgeSettingsPatch>

/** `GET /api/settings` and the answer of a valid PUT. Never carries the token. */
export const BridgeSettingsView = z.strictObject({
  claudeTimeoutMs: z.number().int(),
  port: z.number().int(),
  allowedOrigin: z.string(),
})
export type BridgeSettingsView = z.infer<typeof BridgeSettingsView>

/**
 * One line naming the field (`claudeTimeoutMs`). It states the rule, never the rejected value:
 * a body may hold a token or a path that must not come back in an error.
 */
export function describePatchIssue(issue: z.core.$ZodIssue): string {
  if (issue.code === 'unrecognized_keys') return `${issue.keys.join(', ')}: cannot be changed over HTTP`
  return `${issue.path.join('.') || 'body'}: ${issue.message}`
}

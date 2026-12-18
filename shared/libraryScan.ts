import { z } from 'zod'
import {
  Description,
  hasControlChar,
  LIBRARY_MAX_ARGUMENT_HINT,
  LIBRARY_MAX_CONNECTOR_NAME,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_SKIPPED,
  Name,
} from './library'

// The scan response schema. Kept out of shared/library.ts so the hosted build (no bridge) does not bundle it:
// src/lib/bridge.ts loads it with a dynamic import inside the bridge-only scanLibrary (scripts/verifyDist.ts checks).

/**
 * The Library: a live, read-only mirror of Claude user scope on this machine (ADR-0022). Every object is strict:
 * an unknown key (url, command, args, env, headers) is a schema error, so an MCP secret cannot pass through
 * this shape. An MCP server is its name only.
 */
export const ScanSkill = z.strictObject({ name: Name, description: Description })
export type ScanSkill = z.infer<typeof ScanSkill>

export const ScanCommand = z.strictObject({
  name: Name,
  description: Description,
  argument_hint: z.string().max(LIBRARY_MAX_ARGUMENT_HINT).nullable(),
})
export type ScanCommand = z.infer<typeof ScanCommand>

export const ScanMcpServer = z.strictObject({ name: Name })
export type ScanMcpServer = z.infer<typeof ScanMcpServer>

/** A plugin with a `scope: "user"` install; `disabled` = switched off in the user's settings. */
export const ScanPlugin = z.strictObject({
  name: Name,
  marketplace: Name,
  description: Description,
  disabled: z.boolean(),
  commands: z.array(ScanCommand).max(LIBRARY_MAX_ITEMS),
  skills: z.array(ScanSkill).max(LIBRARY_MAX_ITEMS),
  mcpServers: z.array(ScanMcpServer).max(LIBRARY_MAX_ITEMS),
})
export type ScanPlugin = z.infer<typeof ScanPlugin>

/** A claude.ai connector the account once had ("claude.ai, seen before"). A display name, not a reference. */
export const ScanConnector = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(LIBRARY_MAX_CONNECTOR_NAME)
    .refine((v) => !hasControlChar(v) && v === v.trim(), { message: 'printable text, trimmed' }),
})
export type ScanConnector = z.infer<typeof ScanConnector>

export const SkipReason = z.enum(['unreadable', 'not_found', 'too_large', 'invalid', 'outside_root', 'symlink'])
export type SkipReason = z.infer<typeof SkipReason>

/** A source the scan could not read; the rest of the scan is still returned. */
export const SkippedEntry = z.strictObject({
  source: z.enum(['installed_plugins', 'user_skills', 'claude_settings', 'claude_json']),
  reason: SkipReason,
})
export type SkippedEntry = z.infer<typeof SkippedEntry>

/** Entries that count toward `LIBRARY_MAX_ITEMS`: skills, plugin commands and skills, every MCP name, connectors. */
export function scanEntryCount(s: Pick<ScanBody, 'skills' | 'plugins' | 'mcpServers' | 'claudeAiConnectors'>): number {
  return (
    s.skills.length +
    s.mcpServers.length +
    s.claudeAiConnectors.length +
    s.plugins.reduce((n, p) => n + p.commands.length + p.skills.length + p.mcpServers.length, 0)
  )
}

const ScanBody = z.strictObject({
  skills: z.array(ScanSkill).max(LIBRARY_MAX_ITEMS),
  plugins: z.array(ScanPlugin).max(LIBRARY_MAX_ITEMS),
  /** Top-level `mcpServers` of `~/.claude.json`. */
  mcpServers: z.array(ScanMcpServer).max(LIBRARY_MAX_ITEMS),
  /** `claudeAiMcpEverConnected` of `~/.claude.json`. */
  claudeAiConnectors: z.array(ScanConnector).max(LIBRARY_MAX_ITEMS),
  skipped: z.array(SkippedEntry).max(LIBRARY_MAX_SKIPPED),
  truncated: z.boolean(),
})
type ScanBody = z.infer<typeof ScanBody>

export const LibraryScan = ScanBody.refine((s) => scanEntryCount(s) <= LIBRARY_MAX_ITEMS, { message: 'too many entries' })
export type LibraryScan = z.infer<typeof LibraryScan>

import { z } from 'zod'

// Limits shared by the bridge scanner, the browser and the database checks
// (supabase/migrations/0002_library_catalog.sql mirrors these numbers).
export const LIBRARY_MAX_ITEMS = 500
export const LIBRARY_MAX_SKIPPED = 100
export const LIBRARY_MAX_DESCRIPTION = 500
export const LIBRARY_MAX_SCOPES = 20
export const LIBRARY_MAX_PROJECTS = 20
export const LIBRARY_MAX_CONFIG_BYTES = 5 * 1024 * 1024
export const LIBRARY_MAX_FILE_BYTES = 100 * 1024
export const LIBRARY_MAX_FILES_READ = 2000
export const LIBRARY_MAX_REFS = 50
export const LIBRARY_MAX_ITEMS_PER_TURN = 10
const MAX_PATH = 4096

/** Identity text of a plugin, marketplace, command, skill or server; keeps inserted text and quotes safe. */
export const LIBRARY_NAME = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/

const Name = z.string().regex(LIBRARY_NAME)
/** '' = none. */
const OptionalName = z.union([z.literal(''), Name])
const Description = z.string().max(LIBRARY_MAX_DESCRIPTION).nullable()
const Path = z.string().min(1).max(MAX_PATH)

export const LibraryType = z.enum(['plugin', 'command', 'skill', 'mcp'])
export type LibraryType = z.infer<typeof LibraryType>

export const Transport = z.enum(['http', 'sse', 'stdio'])
export type Transport = z.infer<typeof Transport>

export const PluginScope = z.object({
  scope: z.enum(['user', 'project', 'local']),
  projectPath: Path.nullable(),
})

const ChildDetails = z.object({ origin: Path })

const PluginDetails = z.object({
  origin: Path,
  source: z.enum(['installed', 'extra_dir', 'synced']),
  version: z.string().max(128).nullable(),
  lastUpdated: z.string().max(64).nullable(),
  scopes: z.array(PluginScope).max(LIBRARY_MAX_SCOPES),
})

const McpDetails = z.object({
  origin: Path,
  source: z.enum(['user', 'project', 'plugin']),
  projects: z.array(Path).max(LIBRARY_MAX_PROJECTS),
})

/** Plugin skills carry no `source`; standalone skills are `user` or `synced`. */
const SkillDetails = z.object({
  origin: Path,
  source: z.enum(['user', 'synced']).optional(),
})

const itemBase = {
  plugin: OptionalName,
  marketplace: OptionalName,
  name: Name,
  description: Description,
}

/**
 * One scanned item. Metadata only: no url, command, args, env, headers or file body can be
 * expressed here, and zod strips unknown keys, so a parsed item never carries them (AC3).
 */
export const ScannedItem = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('plugin'), ...itemBase, transport: z.null(), details: PluginDetails })
    .refine((i) => i.plugin === i.name, { message: 'a plugin row has plugin = name', path: ['plugin'] }),
  z
    .object({ type: z.literal('command'), ...itemBase, transport: z.null(), details: ChildDetails })
    .refine((i) => i.plugin !== '', { message: 'a command belongs to a plugin', path: ['plugin'] }),
  z.object({ type: z.literal('skill'), ...itemBase, transport: z.null(), details: SkillDetails }),
  z.object({ type: z.literal('mcp'), ...itemBase, transport: Transport.nullable(), details: McpDetails }),
])
export type ScannedItem = z.infer<typeof ScannedItem>

export const SkipReason = z.enum([
  'unreadable',
  'not_found',
  'too_large',
  'invalid',
  'outside_root',
  'symlink',
])
export type SkipReason = z.infer<typeof SkipReason>

/** What a skip leaves unread; Sync never marks rows of a skipped source missing (LIB-E22). */
export const SkipScope = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('plugin'), marketplace: OptionalName, plugin: Name }),
  z.object({ kind: z.literal('installed_plugins') }),
  z.object({ kind: z.literal('extra_dirs') }),
  z.object({ kind: z.literal('synced_plugins') }),
  z.object({ kind: z.literal('user_skills') }),
  z.object({ kind: z.literal('claude_json') }),
  z.object({ kind: z.literal('none') }),
])
export type SkipScope = z.infer<typeof SkipScope>

export const SkippedEntry = z.object({
  name: z.string().max(MAX_PATH),
  reason: SkipReason,
  scope: SkipScope,
})
export type SkippedEntry = z.infer<typeof SkippedEntry>

export const ScanResponse = z.object({
  items: z.array(ScannedItem).max(LIBRARY_MAX_ITEMS),
  skipped: z.array(SkippedEntry).max(LIBRARY_MAX_SKIPPED),
  truncated: z.boolean(),
})
export type ScanResponse = z.infer<typeof ScanResponse>

/** A reference stored in a prompt. Plugins are not referenceable; marketplace is not part of identity. */
export const PromptRef = z.object({
  type: z.enum(['command', 'skill', 'mcp']),
  plugin: OptionalName,
  name: Name,
})
export type PromptRef = z.infer<typeof PromptRef>

/** A Library item snapshot sent to the generator and stored on its session. */
export const LibraryItemInput = PromptRef.extend({ description: Description })
export type LibraryItemInput = z.infer<typeof LibraryItemInput>

/** Identity of a reference: type + plugin + name. The separator cannot occur in a LIBRARY_NAME. */
export function refKey(ref: PromptRef): string {
  return `${ref.type}|${ref.plugin}|${ref.name}`
}

const unique = (list: readonly PromptRef[]) => new Set(list.map(refKey)).size === list.length
const uniqueMessage = { message: 'duplicate reference' }

/** `prompts.refs`: ≤ 50, no duplicate identity. */
export const PromptRefs = z.array(PromptRef).max(LIBRARY_MAX_REFS).refine(unique, uniqueMessage)

/** `libraryItems` of a generator turn and `generator_sessions.library_items`: ≤ 10, no duplicate identity. */
export const LibraryItemInputs = z
  .array(LibraryItemInput)
  .max(LIBRARY_MAX_ITEMS_PER_TURN)
  .refine(unique, uniqueMessage)

/**
 * Text inserted into a prompt for a reference (AC13-AC15). The only place that knows these forms.
 * A command without a plugin cannot occur in a scan; it falls back to `/<name>`.
 */
export function referenceText(ref: PromptRef): string {
  switch (ref.type) {
    case 'command':
      return ref.plugin ? `/${ref.plugin}:${ref.name}` : `/${ref.name}`
    case 'skill':
      return ref.plugin
        ? `Use the "${ref.name}" skill from the "${ref.plugin}" plugin.`
        : `Use the "${ref.name}" skill.`
    case 'mcp':
      return `Use the "${ref.name}" MCP server.`
  }
}

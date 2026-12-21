import { z } from 'zod'

// Limits shared by the bridge scanner, the browser and the database checks
// (supabase/migrations/0002_library_catalog.sql mirrors these numbers).
export const LIBRARY_MAX_ITEMS = 500
export const LIBRARY_MAX_SKIPPED = 100
export const LIBRARY_MAX_DESCRIPTION = 500
/** `library_items.argument_hint` (supabase/migrations/0005_library_argument_hint.sql mirrors it). */
export const LIBRARY_MAX_ARGUMENT_HINT = 200
export const LIBRARY_MAX_CONFIG_BYTES = 5 * 1024 * 1024
export const LIBRARY_MAX_FILE_BYTES = 100 * 1024
export const LIBRARY_MAX_FILES_READ = 2000
export const LIBRARY_MAX_REFS = 50
export const LIBRARY_MAX_ITEMS_PER_TURN = 10
/** A claude.ai connector display name, e.g. "claude.ai Google Drive". */
export const LIBRARY_MAX_CONNECTOR_NAME = 128

/** Identity text of a plugin, marketplace, command, skill or server; keeps inserted text and quotes safe. */
export const LIBRARY_NAME = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/

export const Name = z.string().regex(LIBRARY_NAME)
/** '' = none. */
const OptionalName = z.union([z.literal(''), Name])
export const Description = z.string().max(LIBRARY_MAX_DESCRIPTION).nullable()
/** Absent in rows and sessions saved before argument_hint existed; null = none. */
const ArgumentHint = z.string().max(LIBRARY_MAX_ARGUMENT_HINT).nullable().optional()

/** What a Library item is. A plugin is not an item: it is a field of one. MCP servers are not Library items (ADR-0019). */
export const LibraryType = z.enum(['command', 'skill'])
export type LibraryType = z.infer<typeof LibraryType>

/**
 * What a stored reference may name: `LibraryType` plus `mcp`, kept only so old `prompts.refs` and
 * `generator_sessions.library_items` still parse (ADR-0019). Nothing produces a new `mcp` reference.
 */
export const RefType = z.enum(['command', 'skill', 'mcp'])
export type RefType = z.infer<typeof RefType>

const itemFields = {
  type: LibraryType,
  plugin: OptionalName,
  name: Name,
  description: Description,
  argument_hint: ArgumentHint,
}

const commandNeedsPlugin = { message: 'a command belongs to a plugin', path: ['plugin'] }

/**
 * An item the user adds or imports (dropped files, a GitHub repository, the bridge scan). No marketplace, details or
 * user_id: the database defaults fill them.
 */
export const LibraryItemDraft = z
  .object(itemFields)
  .refine((i) => i.type !== 'command' || i.plugin !== '', commandNeedsPlugin)
export type LibraryItemDraft = z.infer<typeof LibraryItemDraft>

/** Control (Cc) and format (Cf: bidi marks, zero-width, soft hyphen) characters can disguise text. */
export const hasControlChar = (v: string) => /[\p{Cc}\p{Cf}]/u.test(v)

export type * from './libraryScan'

/** A reference stored in a prompt (a legacy `mcp` one still parses). Plugins are not referenceable; marketplace is not part of identity. */
export const PromptRef = z.object({
  type: RefType,
  plugin: OptionalName,
  name: Name,
})
export type PromptRef = z.infer<typeof PromptRef>

/** A Library item snapshot sent to the generator and stored on its session. */
export const LibraryItemInput = PromptRef.extend({ description: Description, argument_hint: ArgumentHint })
export type LibraryItemInput = z.infer<typeof LibraryItemInput>

/** Identity of a reference: type + plugin + name. The separator cannot occur in a LIBRARY_NAME. */
export function refKey(ref: PromptRef): string {
  return `${ref.type}|${ref.plugin}|${ref.name}`
}

const unique = (list: readonly PromptRef[]) => new Set(list.map(refKey)).size === list.length
const uniqueMessage = { message: 'duplicate reference' }

/** `prompts.refs`: ≤ 50, no duplicate identity. */
export const PromptRefs = z.array(PromptRef).max(LIBRARY_MAX_REFS).refine(unique, uniqueMessage)

/** `generator_sessions.library_items` (a column check of 10): ≤ 10, no duplicate identity. New sessions store []. */
export const LibraryItemInputs = z
  .array(LibraryItemInput)
  .max(LIBRARY_MAX_ITEMS_PER_TURN)
  .refine(unique, uniqueMessage)

/** A skill, plugin or MCP server the user links in the Generator: identity only, never a description. A command is not linkable (a plugin link covers it). */
export const LinkRef = z.strictObject({
  type: z.enum(['skill', 'plugin', 'mcp']),
  plugin: OptionalName,
  name: Name,
})
export type LinkRef = z.infer<typeof LinkRef>

/** `links` of a generator turn: ≤ 5 (MAX_LINKS in generator/schemas.ts), no duplicate identity. */
export const LinkRefs = z
  .array(LinkRef)
  .max(5)
  .refine((list) => new Set(list.map((l) => `${l.type}|${l.plugin}|${l.name}`)).size === list.length, uniqueMessage)

/** The one line Claude gets for a link. */
export function callLine(link: LinkRef): string {
  switch (link.type) {
    case 'skill':
      return `Use the Skill tool: ${link.plugin ? `${link.plugin}:` : ''}${link.name}`
    case 'plugin':
      return `Use the plugin: ${link.name}`
    case 'mcp':
      return `Use the MCP server: ${link.name}`
  }
}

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
    case 'mcp': // legacy stored reference
      return `Use the "${ref.name}" MCP server.`
  }
}

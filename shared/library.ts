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
/** Add by drop: entries visited in a dropped folder, plugins and raw files read from one GitHub repo. */
export const LIBRARY_MAX_DROP_ENTRIES = 500
export const LIBRARY_MAX_REPO_PLUGINS = 50
export const LIBRARY_MAX_REPO_FILES = 300
export const LIBRARY_MAX_ITEMS_PER_TURN = 10
/** Import scan: project folders read, origins shown per row, chars of a shown folder path. */
export const LIBRARY_MAX_PROJECTS = 100
export const LIBRARY_MAX_ORIGINS = 20
export const LIBRARY_MAX_PATH = 1024

/** Identity text of a plugin, marketplace, command, skill or server; keeps inserted text and quotes safe. */
export const LIBRARY_NAME = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/

const Name = z.string().regex(LIBRARY_NAME)
/** '' = none. */
const OptionalName = z.union([z.literal(''), Name])
const Description = z.string().max(LIBRARY_MAX_DESCRIPTION).nullable()
/** Absent in rows and sessions saved before argument_hint existed; null = none. */
const ArgumentHint = z.string().max(LIBRARY_MAX_ARGUMENT_HINT).nullable().optional()

/** What a Library item is. A plugin is not an item: it is a field of one. */
export const LibraryType = z.enum(['command', 'skill', 'mcp'])
export type LibraryType = z.infer<typeof LibraryType>

export const Transport = z.enum(['http', 'sse', 'stdio'])
export type Transport = z.infer<typeof Transport>

const itemFields = {
  type: LibraryType,
  plugin: OptionalName,
  name: Name,
  description: Description,
  argument_hint: ArgumentHint,
  transport: Transport.nullable(),
}

const commandNeedsPlugin = { message: 'a command belongs to a plugin', path: ['plugin'] }
const transportOnlyMcp = { message: 'only an mcp item has a transport', path: ['transport'] }

/**
 * An item the user adds or imports (dropped files, a GitHub repository, the bridge scan). No marketplace, details or
 * user_id: the database defaults fill them. `transport` is set only for an mcp item.
 */
export const LibraryItemDraft = z
  .object(itemFields)
  .refine((i) => i.type !== 'command' || i.plugin !== '', commandNeedsPlugin)
  .refine((i) => i.type === 'mcp' || i.transport === null, transportOnlyMcp)
export type LibraryItemDraft = z.infer<typeof LibraryItemDraft>

/** Where a scanned item was found. Shown in the Import dialog only; never stored. */
/** Control (Cc) and format (Cf: bidi marks, zero-width, soft hyphen) characters can disguise a path. */
const hasControlChar = (v: string) => /[\p{Cc}\p{Cf}]/u.test(v)

export const ScanOrigin = z
  .strictObject({
    scope: z.enum(['user', 'local', 'project', 'claude.ai']),
    /** Project folder, home prefix shortened to `~`; null for user and claude.ai. */
    path: z
      .string()
      .min(1)
      .max(LIBRARY_MAX_PATH)
      .refine((v) => !hasControlChar(v), { message: 'no control characters' })
      .nullable(),
    /** The folder does not exist. */
    missing: z.boolean(),
  })
  .refine((o) => (o.scope === 'local' || o.scope === 'project' ? o.path !== null : o.path === null && !o.missing), {
    message: 'a local or project origin has a path; user and claude.ai have none',
    path: ['path'],
  })
export type ScanOrigin = z.infer<typeof ScanOrigin>

const originKey = (o: ScanOrigin) => `${o.scope}|${o.path ?? ''}|${o.missing}`

/**
 * One item the bridge offers for import: one row per identity with every origin. Strict: an unknown key (url,
 * command, args, env, headers) is an error, so a secret cannot pass through this shape (AC14, AC20).
 * `origins` and `disabled` exist in the scan response only; the saved draft has neither.
 */
export const ScannedItem = z
  .strictObject({
    ...itemFields,
    origins: z
      .array(ScanOrigin)
      .min(1)
      .max(LIBRARY_MAX_ORIGINS)
      .refine((l) => new Set(l.map(originKey)).size === l.length, {
        message: 'duplicate origin',
      }),
    /** The plugin is switched off in the user's settings. Always false without a plugin. */
    disabled: z.boolean(),
  })
  .refine((i) => i.type !== 'command' || i.plugin !== '', commandNeedsPlugin)
  .refine((i) => i.type === 'mcp' || i.transport === null, transportOnlyMcp)
  .refine(
    (i) =>
      !i.origins.some((o) => o.scope === 'claude.ai') ||
      (i.type === 'mcp' && i.plugin === '' && i.transport === null && i.description === null),
    {
      message: 'a claude.ai connector is an mcp item without plugin, transport or description',
      path: ['origins'],
    },
  )
  .refine((i) => i.plugin !== '' || i.type === 'mcp' || i.origins.every((o) => o.scope === 'user'), {
    message: 'a standalone skill has only user origins',
    path: ['origins'],
  })
  .refine((i) => i.plugin !== '' || !i.disabled, {
    message: 'disabled needs a plugin',
    path: ['disabled'],
  })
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

/** A source the scan could not read; the rest of the scan is still returned. */
export const SkippedEntry = z.strictObject({
  source: z.enum(['installed_plugins', 'user_skills', 'claude_json', 'projects', 'claude_settings', 'plugin_json']),
  reason: SkipReason,
})
export type SkippedEntry = z.infer<typeof SkippedEntry>

export const ScanResponse = z.strictObject({
  items: z.array(ScannedItem).max(LIBRARY_MAX_ITEMS),
  skipped: z.array(SkippedEntry).max(LIBRARY_MAX_SKIPPED),
  truncated: z.boolean(),
})
export type ScanResponse = z.infer<typeof ScanResponse>

/** A reference stored in a prompt. Plugins are not referenceable; marketplace is not part of identity. */
export const PromptRef = z.object({
  type: LibraryType,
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

/** `libraryItems` of a generator turn: the user's whole Library, ≤ LIBRARY_MAX_ITEMS, no duplicate identity. */
export const LibraryCatalog = z.array(LibraryItemInput).max(LIBRARY_MAX_ITEMS).refine(unique, uniqueMessage)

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

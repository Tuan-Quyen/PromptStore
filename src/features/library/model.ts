import { LIBRARY_MAX_ITEMS, refKey, referenceText, type LibraryScan, type PromptRef, type RefType, type ScanConnector, type ScanPlugin, type SkippedEntry } from '@shared/library'

/** One referenceable entry of the scan: a skill, a plugin's command or skill, or an MCP server name. A plugin is not an entry. */
export type LibraryRow = {
  /** `refKey`: type + plugin + name. */
  id: string
  type: RefType
  /** '' = not from a plugin. A command always has one. */
  plugin: string
  name: string
  description: string | null
  /** Optional only so fixtures that omit it still type; null = none. */
  argument_hint?: string | null
  /** Its plugin is switched off in the user's Claude settings. */
  disabled: boolean
}

const row = (type: RefType, plugin: string, name: string, description: string | null, disabled: boolean, argument_hint?: string | null): LibraryRow => ({
  id: refKey({ type, plugin, name }),
  type,
  plugin,
  name,
  description,
  ...(argument_hint ? { argument_hint } : {}),
  disabled,
})

const skillRow = (s: LibraryScan['skills'][number]) => row('skill', '', s.name, s.description, false)
const mcpRow = (name: string, plugin = '', disabled = false) => row('mcp', plugin, name, null, disabled)
const commandRow = (p: ScanPlugin, c: ScanPlugin['commands'][number]) => row('command', p.name, c.name, c.description, p.disabled, c.argument_hint)
const pluginSkillRow = (p: ScanPlugin, s: ScanPlugin['skills'][number]) => row('skill', p.name, s.name, s.description, p.disabled)

const TYPE_ORDER: Record<RefType, number> = { command: 0, skill: 1, mcp: 2 }

/**
 * The scan as referenceable entries (ADR-0022): your skills, each plugin's commands and skills, and every MCP server
 * name; ordered by type (commands, skills, MCP), name, plugin. One per identity, at most LIBRARY_MAX_ITEMS. Plugins and
 * claude.ai connectors are not entries.
 */
export function flattenScan(scan: LibraryScan): LibraryRow[] {
  const all = [
    ...scan.skills.map(skillRow),
    ...scan.plugins.flatMap((p) => [...p.commands.map((c) => commandRow(p, c)), ...p.skills.map((s) => pluginSkillRow(p, s)), ...p.mcpServers.map((m) => mcpRow(m.name, p.name, p.disabled))]),
    ...scan.mcpServers.map((m) => mcpRow(m.name)),
  ]
  const seen = new Set<string>()
  return all
    .filter((r) => !seen.has(r.id) && seen.add(r.id))
    .sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || byName(a, b))
    .slice(0, LIBRARY_MAX_ITEMS)
}

// --- Reference status (LMAN-AC22) -----------------------------------------------------------------

/** `unknown` until the scan has loaded (or when it failed, or on the hosted build): no missing badge, plain "Copied" toast. */
export type RefStatus = 'unknown' | 'present' | 'missing'

type Completeness = Pick<LibraryScan, 'skipped' | 'truncated'>

/** The scan source a reference would come from; a scan that skipped it cannot say the reference is missing. */
function sourceOf(ref: PromptRef): SkippedEntry['source'] {
  if (ref.type === 'mcp') return ref.plugin ? 'installed_plugins' : 'claude_json'
  return ref.plugin ? 'installed_plugins' : 'user_skills'
}

/**
 * `library` = the scan's entries, or `undefined` while it loads or after a failed scan (nothing is known).
 * `present` iff an entry has the ref's `refKey`. Absent is `missing` only when the scan was complete: not truncated and
 * the ref's source was not skipped; given no `scan` it is taken as complete. Otherwise `unknown`.
 */
export function refStatus(ref: PromptRef, library: readonly LibraryRow[] | undefined, scan?: Completeness): RefStatus {
  if (!library) return 'unknown'
  const key = refKey(ref)
  if (library.some((entry) => entry.id === key)) return 'present'
  if (scan && (scan.truncated || scan.skipped.some((s) => s.source === sourceOf(ref)))) return 'unknown'
  return 'missing'
}

/** How many refs are missing; 0 while the status is unknown. */
export function countMissing(refs: readonly PromptRef[], library: readonly LibraryRow[] | undefined, scan?: Completeness): number {
  return refs.filter((ref) => refStatus(ref, library, scan) === 'missing').length
}

/** Copy toast (LIB-AC17); plain "Copied" when nothing is known to be missing (LIB-AC32). */
export function copiedMessage(missing: number): string {
  if (missing <= 0) return 'Copied'
  return missing === 1 ? 'Copied. 1 referenced item is missing' : `Copied. ${missing} referenced items are missing`
}

// --- List view for the picker: two flat sections, search ------------------------------------------------

export type LibraryView = {
  commands: LibraryRow[]
  skills: LibraryRow[]
  /** Rows whose name or description matched (all rows for an empty query). */
  matches: number
}

const byName = (a: LibraryRow, b: LibraryRow) =>
  a.name.localeCompare(b.name) || a.plugin.localeCompare(b.plugin) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

function matcher(query: string): (text: { name: string; description?: string | null }) => boolean {
  const q = query.trim().toLowerCase()
  if (!q) return () => true
  return (item) => item.name.toLowerCase().includes(q) || (item.description ?? '').toLowerCase().includes(q)
}

/** Commands and Skills, each sorted by name; search is case-insensitive on name + description. Any other type is in neither. */
export function buildLibraryView(rows: readonly LibraryRow[], query = ''): LibraryView {
  const matches = matcher(query)
  const kept = rows.filter(matches)
  const of = (t: LibraryRow['type']) => kept.filter((r) => r.type === t).sort(byName)
  const view = { commands: of('command'), skills: of('skill') }
  return { ...view, matches: view.commands.length + view.skills.length }
}

// --- The Library page: Skills, Plugins, MCP servers, claude.ai ------------------------------------------

export type MirrorType = 'all' | 'skill' | 'plugin' | 'mcp' | 'claude_ai'

export type MirrorPlugin = {
  /** `plugin||<name>`: the `?item=` key of a plugin. */
  id: string
  name: string
  description: string | null
  disabled: boolean
  /** Children that match the search (all of them without one). */
  commands: LibraryRow[]
  skills: LibraryRow[]
  /** Counts of the whole plugin, for its meta line. */
  commandTotal: number
  skillTotal: number
  /** A search hit inside it: the list opens it. */
  hit: boolean
}

export type Mirror = {
  skills: LibraryRow[]
  plugins: MirrorPlugin[]
  /** User MCP servers and the ones plugins bring. */
  mcp: LibraryRow[]
  connectors: ScanConnector[]
  /** Things listed: skills, plugins, MCP servers and connectors that match (children of plugins are not counted). */
  matches: number
}

/** What each type chip counts: the whole scan, not the search. */
export type MirrorCounts = { all: number; skill: number; plugin: number; mcp: number; claude_ai: number }

export const pluginId = (name: string) => `plugin||${name}`

/** Count of things the page lists (see `Mirror.matches`). */
export function mirrorCounts(scan: LibraryScan): MirrorCounts {
  const mcp = flattenScan(scan).filter((r) => r.type === 'mcp').length
  const counts = { skill: scan.skills.length, plugin: scan.plugins.length, mcp, claude_ai: scan.claudeAiConnectors.length }
  return { ...counts, all: counts.skill + counts.plugin + counts.mcp + counts.claude_ai }
}

/**
 * The page's sections, filtered by search (name + description of every item, plus plugin names) and by type chip.
 * A plugin stays when it or any child matches; with a child hit only matching children are shown (the plugin opens).
 */
export function buildMirror(scan: LibraryScan, query = '', type: MirrorType = 'all'): Mirror {
  const matches = matcher(query)
  const searching = query.trim() !== ''
  const rows = flattenScan(scan)
  const skills = type === 'all' || type === 'skill' ? rows.filter((r) => r.type === 'skill' && !r.plugin && matches(r)).sort(byName) : []
  const mcp = type === 'all' || type === 'mcp' ? rows.filter((r) => r.type === 'mcp' && matches(r)).sort(byName) : []
  const connectors = type === 'all' || type === 'claude_ai' ? scan.claudeAiConnectors.filter(matches) : []
  const plugins: MirrorPlugin[] = []
  if (type === 'all' || type === 'plugin') {
    for (const p of [...scan.plugins].sort((a, b) => a.name.localeCompare(b.name))) {
      const own = matches(p)
      const children = rows.filter((r) => r.plugin === p.name && r.type !== 'mcp')
      const hitChildren = children.filter(matches)
      if (!own && hitChildren.length === 0) continue
      const shown = searching && hitChildren.length > 0 && !own ? hitChildren : children
      plugins.push({
        id: pluginId(p.name),
        name: p.name,
        description: p.description,
        disabled: p.disabled,
        commands: shown.filter((r) => r.type === 'command').sort(byName),
        skills: shown.filter((r) => r.type === 'skill').sort(byName),
        commandTotal: p.commands.length,
        skillTotal: p.skills.length,
        hit: searching && hitChildren.length > 0,
      })
    }
  }
  return { skills, plugins, mcp, connectors, matches: skills.length + plugins.length + mcp.length + connectors.length }
}

// --- Used references (rule for the Generator save, LIB-AC23 / AC24) --------------------------------------

const NAME_CHAR = /[A-Za-z0-9_.:@-]/
const TAIL_CHAR = /[A-Za-z0-9_-]/

/** True when the reference text ending at `end` is followed by a boundary (design S9, S14). */
function endsAtBoundary(text: string, end: number): boolean {
  if (end >= text.length) return true
  const next = text[end]
  if (!NAME_CHAR.test(next)) return true
  // `.` `:` `@` close the reference only when they end the text or lead into a non-name char: "/p:feature." yes,
  // "/p:feature-dev" and "/p:feature.v2" no.
  if (next === '.' || next === ':' || next === '@') {
    const after = text[end + 1]
    return after === undefined || !TAIL_CHAR.test(after)
  }
  return false
}

/** The selected items whose `referenceText` occurs in `content` with a boundary after it. */
export function usedRefs<T extends PromptRef>(content: string, items: readonly T[]): T[] {
  return items.filter((item) => {
    const text = referenceText(item)
    for (let at = content.indexOf(text); at !== -1; at = content.indexOf(text, at + 1)) {
      if (endsAtBoundary(content, at + text.length)) return true
    }
    return false
  })
}

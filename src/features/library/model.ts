import { refKey, referenceText, type LibraryType, type PromptRef, type Transport } from '@shared/library'
import { BridgeError } from '@/lib/bridge'

/** A `library_items` row as the browser reads it (RLS scopes it to the signed-in admin, LIB-AC27). */
export type LibraryRow = {
  id: string
  type: LibraryType
  /** '' = none. A plugin row has `plugin = name`; its children carry the same `plugin` and `marketplace`. */
  plugin: string
  /** '' = none. */
  marketplace: string
  name: string
  description: string | null
  transport: Transport | null
  details: Record<string, unknown>
  /** True after a Sync that read the item's source successfully and did not find the item (LIB-AC6). */
  missing: boolean
  last_seen_at: string
}

// --- Reference status (LIB-AC17, LIB-AC32) ---------------------------------------------------------

/** `unknown` until the Library list has loaded: no missing badge, no chip warning, plain "Copied" toast (LIB-E13). */
export type RefStatus = 'unknown' | 'present' | 'missing'

/**
 * `library` is the loaded list, or `undefined` while it loads or after a load that failed (then nothing is known).
 * `missing` only when the list is loaded and holds no row of that identity (type + plugin + name; marketplace is
 * not part of a ref, LIB-E6) with `missing = false`. A removed or "Not found on last sync" item is missing (AC17).
 */
export function refStatus(ref: PromptRef, library: readonly LibraryRow[] | undefined): RefStatus {
  if (!library) return 'unknown'
  const key = refKey(ref)
  const present = library.some(
    (row) => !row.missing && row.type !== 'plugin' && refKey({ type: row.type, plugin: row.plugin, name: row.name }) === key,
  )
  return present ? 'present' : 'missing'
}

/** How many refs are missing; 0 while the status is unknown. */
export function countMissing(refs: readonly PromptRef[], library: readonly LibraryRow[] | undefined): number {
  return refs.filter((ref) => refStatus(ref, library) === 'missing').length
}

/** Copy toast (LIB-AC17); plain "Copied" when nothing is known to be missing (LIB-AC32). */
export function copiedMessage(missing: number): string {
  if (missing <= 0) return 'Copied'
  return missing === 1 ? 'Copied. 1 referenced item is missing' : `Copied. ${missing} referenced items are missing`
}

// --- List view: sections, search (LIB-AC10) --------------------------------------------------------

export type PluginGroup = { plugin: LibraryRow; children: LibraryRow[] }

export type LibraryView = {
  /** Standalone skills. */
  skills: LibraryRow[]
  plugins: PluginGroup[]
  /** Standalone MCP servers (from `~/.claude.json`). */
  connectors: LibraryRow[]
  /** Rows whose own name or description matched (all rows for an empty query). */
  matches: number
}

const TYPE_ORDER: Record<LibraryType, number> = { plugin: 0, command: 1, skill: 2, mcp: 3 }

const byName = (a: LibraryRow, b: LibraryRow) =>
  a.name.localeCompare(b.name) || a.marketplace.localeCompare(b.marketplace) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const byTypeThenName = (a: LibraryRow, b: LibraryRow) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || byName(a, b)

function matcher(query: string): (row: LibraryRow) => boolean {
  const q = query.trim().toLowerCase()
  if (!q) return () => true
  return (row) => row.name.toLowerCase().includes(q) || (row.description ?? '').toLowerCase().includes(q)
}

const groupKey = (row: Pick<LibraryRow, 'marketplace' | 'plugin'>) => `${row.marketplace}|${row.plugin}`

/**
 * Skills (n), Plugins (n), Connectors (n) for the list pane. Search is case-insensitive on name + description;
 * a plugin stays if it or any child matches, and only matching children are kept under it. A child whose plugin
 * row is absent (a scan never produces one) is shown with the standalone skills or connectors; an orphan command
 * has no section and is not shown.
 */
export function buildLibraryView(rows: readonly LibraryRow[], query = ''): LibraryView {
  const matches = matcher(query)
  const groups = new Map<string, PluginGroup>()
  for (const row of rows) if (row.type === 'plugin') groups.set(groupKey(row), { plugin: row, children: [] })

  const skills: LibraryRow[] = []
  const connectors: LibraryRow[] = []
  for (const row of rows) {
    if (row.type === 'plugin') continue
    const parent = row.plugin ? groups.get(groupKey(row)) : undefined
    if (parent) parent.children.push(row)
    else if (row.type === 'skill') skills.push(row)
    else if (row.type === 'mcp') connectors.push(row)
  }

  const plugins: PluginGroup[] = []
  let count = 0
  for (const group of groups.values()) {
    const children = group.children.filter(matches)
    const selfMatch = matches(group.plugin)
    if (!selfMatch && children.length === 0) continue
    count += children.length + (selfMatch ? 1 : 0)
    plugins.push({ plugin: group.plugin, children: children.sort(byTypeThenName) })
  }
  plugins.sort((a, b) => byName(a.plugin, b.plugin))

  const keptSkills = skills.filter(matches).sort(byName)
  const keptConnectors = connectors.filter(matches).sort(byName)
  count += keptSkills.length + keptConnectors.length
  return { skills: keptSkills, plugins, connectors: keptConnectors, matches: count }
}

/** The commands, skills and servers that belong to a plugin row (removed with it, LIB-AC28). */
export function childrenOf(plugin: Pick<LibraryRow, 'marketplace' | 'plugin'>, rows: readonly LibraryRow[]): LibraryRow[] {
  const key = groupKey(plugin)
  return rows.filter((row) => row.type !== 'plugin' && row.plugin !== '' && groupKey(row) === key)
}

/** Newest `last_seen_at` of any row, or null for an empty Library ("Never synced"). */
export function lastSyncedAt(rows: readonly LibraryRow[]): string | null {
  let best: string | null = null
  let bestTime = -Infinity
  for (const row of rows) {
    const time = Date.parse(row.last_seen_at)
    if (Number.isFinite(time) && time > bestTime) {
      best = row.last_seen_at
      bestTime = time
    }
  }
  return best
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

// --- Sync errors (LIB-AC8, LIB-E14) ----------------------------------------------------------------

/** The scan worked but saving it to Supabase failed; the RPC is one transaction, so the Library is unchanged. */
export class LibrarySaveError extends Error {
  constructor(cause: unknown) {
    super("Couldn't save the sync", { cause })
    this.name = 'LibrarySaveError'
  }
}

export type SyncErrorCopy = { title: string; description: string | null }

/** Alert / toast text for a failed Sync. */
export function syncErrorCopy(error: unknown): SyncErrorCopy {
  if (error instanceof LibrarySaveError) {
    return { title: "Couldn't save the sync. Sync again to finish.", description: null }
  }
  if (error instanceof BridgeError) {
    if (error.code === 'unreachable') {
      return { title: 'Bridge unreachable', description: 'Start it with npm run dev, then sync again.' }
    }
    if (error.code === 'claude_dir_not_found') {
      return {
        title: 'Claude Code folder not found',
        description: 'Prompt Store reads ~/.claude. Check that Claude Code is installed, then sync again.',
      }
    }
    return { title: "Couldn't read ~/.claude", description: error.message }
  }
  return { title: 'Sync failed', description: error instanceof Error ? error.message : null }
}

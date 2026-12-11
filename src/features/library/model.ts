import type { Built } from '@shared/libraryFiles'
import { LIBRARY_MAX_ITEMS, refKey, referenceText, type LibraryItemDraft, type PromptRef } from '@shared/library'

/** A `library_items` row as the browser reads it (RLS scopes it to the signed-in admin). */
export type LibraryRow = {
  id: string
  type: LibraryItemDraft['type']
  /** '' = none. A command always has one. */
  plugin: string
  name: string
  description: string | null
  /** Optional only so fixtures that predate the column still type; the table always returns it (null = none). */
  argument_hint?: string | null
}

// --- Reference status (LMAN-AC22) -----------------------------------------------------------------

/** `unknown` until the Library list has loaded: no missing badge, no chip warning, plain "Copied" toast. */
export type RefStatus = 'unknown' | 'present' | 'missing'

/**
 * `library` is the loaded list, or `undefined` while it loads or after a load that failed (then nothing is known).
 * `present` iff some row has the ref's `refKey` (type + plugin + name); any other state of a loaded list is `missing`.
 * Columns an old row may still carry (`missing`, `marketplace`) are not read.
 */
export function refStatus(ref: PromptRef, library: readonly LibraryRow[] | undefined): RefStatus {
  if (!library) return 'unknown'
  const key = refKey(ref)
  return library.some((row) => refKey(row) === key) ? 'present' : 'missing'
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

// --- List view: two flat sections, search -------------------------------------------------------

export type LibraryView = {
  commands: LibraryRow[]
  skills: LibraryRow[]
  /** Rows whose name or description matched (all rows for an empty query). */
  matches: number
}

const byName = (a: LibraryRow, b: LibraryRow) =>
  a.name.localeCompare(b.name) || a.plugin.localeCompare(b.plugin) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

function matcher(query: string): (row: LibraryRow) => boolean {
  const q = query.trim().toLowerCase()
  if (!q) return () => true
  return (row) => row.name.toLowerCase().includes(q) || (row.description ?? '').toLowerCase().includes(q)
}

export type TypeFilter = 'all' | 'command' | 'skill'

export type LibraryFilters = {
  /** One type's section only; default 'all'. */
  type?: TypeFilter
  /** Keep rows of any of these plugins (OR); none = no plugin filter. */
  plugins?: readonly string[]
}

/**
 * Commands and Skills for the list pane, each sorted by name. Search is case-insensitive on name +
 * description; `filters` narrow it further (type AND plugin, LMAN-AC47/48). The plugin is a field of a row, not a
 * section; a row of any other type (a legacy `plugin` row) is in none.
 */
export function buildLibraryView(rows: readonly LibraryRow[], query = '', filters: LibraryFilters = {}): LibraryView {
  const matches = matcher(query)
  const { type = 'all', plugins = [] } = filters
  const kept = rows.filter((row) => matches(row) && (plugins.length === 0 || plugins.includes(row.plugin)))
  const of = (t: LibraryRow['type']) => (type === 'all' || type === t ? kept.filter((row) => row.type === t).sort(byName) : [])
  const view = { commands: of('command'), skills: of('skill') }
  return { ...view, matches: view.commands.length + view.skills.length }
}

// --- One server page (PAGE) ---------------------------------------------------------------------------

/** What `listPage` asks for: the filters of the list pane plus the 1-based page. `q` is raw user text. */
export type LibraryPageArgs = { q: string; type: TypeFilter; plugins: readonly string[]; page: number }

/** One page of rows in server order (type, name, plugin, id), with the totals of the whole filtered view. */
export type LibraryPage = {
  rows: LibraryRow[]
  total: number
  /** Commands in the whole filtered view, not only on this page. */
  commands: number
  skills: number
  /** The page served; differs from the one asked for when it was past the end. */
  page: number
}

/** The rows of one page as the two sections, each keeping the server order. */
export function splitPage(rows: readonly LibraryRow[]): { commands: LibraryRow[]; skills: LibraryRow[] } {
  return { commands: rows.filter((row) => row.type === 'command'), skills: rows.filter((row) => row.type === 'skill') }
}

/** Every distinct non-empty plugin with its row count, sorted. Counts cover the whole Library, not the search or filters, so chips do not jump while filtering. */
export function pluginCounts(rows: readonly LibraryRow[]): { plugin: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const row of rows) if (row.plugin) counts.set(row.plugin, (counts.get(row.plugin) ?? 0) + 1)
  return [...counts].map(([plugin, count]) => ({ plugin, count })).sort((a, b) => a.plugin.localeCompare(b.plugin))
}

// --- The 500 cap (LMAN-AC7, LMAN-AC17) ---------------------------------------------------------------

/** The Library has no room for what was asked; `slots` = how many more items fit. */
export class LibraryFullError extends Error {
  readonly slots: number
  constructor(slots: number) {
    super(slots <= 0 ? `The Library holds up to ${LIBRARY_MAX_ITEMS} items` : `Only ${slots} more ${slots === 1 ? 'item fits' : 'items fit'}`)
    this.name = 'LibraryFullError'
    this.slots = Math.max(0, slots)
  }
}

/** Throws `LibraryFullError` unless `adding` more items fit beside the `have` that exist. The table has no cap of its own. */
export function checkRoom(have: number, adding: number): void {
  const slots = LIBRARY_MAX_ITEMS - have
  if (adding > slots) throw new LibraryFullError(slots)
}

// --- Preview: New / Update / Unchanged / Invalid (LMAN-AC30, AC34, E1) -----------------------------------

/** One preview row. `update` carries the id of the row it refreshes; `item` is what gets saved. */
export type Classified =
  | { status: 'new' | 'unchanged'; item: LibraryItemDraft; note: string | null }
  | { status: 'update'; id: string; item: LibraryItemDraft; note: string | null }
  | { status: 'invalid'; name: string; reason: string }

/**
 * Each candidate against the loaded rows; identity = `refKey` (type + plugin + name). Update = a non-empty new
 * description or argument_hint that differs, A null or empty incoming description or argument_hint never overwrites a stored one. A repeated `refKey` keeps the first and shows the rest as Invalid. Order kept.
 */
export function classify(candidates: readonly Built[], rows: readonly LibraryRow[]): Classified[] {
  const byKey = new Map(rows.map((row) => [refKey(row), row]))
  const seen = new Set<string>()
  const out: Classified[] = []
  for (const c of candidates) {
    if (!c.ok) {
      out.push({ status: 'invalid', name: c.name, reason: c.reason })
      continue
    }
    const key = refKey(c.item)
    if (seen.has(key)) {
      out.push({ status: 'invalid', name: c.item.name, reason: 'Duplicate in this drop' })
      continue
    }
    seen.add(key)
    const existing = byKey.get(key)
    if (!existing) {
      out.push({ status: 'new', item: c.item, note: c.note })
      continue
    }
    const incoming = c.item.description || null
    const descriptionChanged = incoming !== null && incoming !== existing.description
    const incomingHint = c.item.argument_hint || null
    const hintChanged = incomingHint !== null && incomingHint !== (existing.argument_hint ?? null)
    if (!descriptionChanged && !hintChanged) {
      out.push({ status: 'unchanged', item: c.item, note: c.note })
      continue
    }
    const item = { ...c.item, description: incoming ?? existing.description, argument_hint: incomingHint ?? existing.argument_hint ?? null }
    out.push({ status: 'update', id: existing.id, item, note: c.note })
  }
  return out
}

/** How many of the drafts are not in the list yet: only those take a slot under the 500 cap. */
export function countNew(drafts: readonly LibraryItemDraft[], rows: readonly LibraryRow[]): number {
  const have = new Set(rows.map(refKey))
  return drafts.filter((d) => !have.has(refKey(d))).length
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

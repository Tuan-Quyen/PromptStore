import { clampPage, pageRange } from '@/lib/pagination'
import type { LibraryPage, LibraryPageArgs, LibraryRow } from './model'

/**
 * Test double of `api.listPage` over in-memory rows: the same filters (type, any of the plugins, search in name or
 * description), order (type, name, plugin, id), 20 rows a page, and the last page when the asked one is past the end.
 */
export function servePage(rows: readonly LibraryRow[], { q, type, plugins, page }: LibraryPageArgs): LibraryPage {
  const needle = q.trim().toLowerCase()
  const view = rows
    .filter((r) => (type === 'all' || r.type === type) && (plugins.length === 0 || plugins.includes(r.plugin)))
    .filter((r) => !needle || r.name.toLowerCase().includes(needle) || (r.description ?? '').toLowerCase().includes(needle))
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name) || a.plugin.localeCompare(b.plugin) || a.id.localeCompare(b.id))
  const served = clampPage(page, view.length)
  const { from, to } = pageRange(served)
  const commands = view.filter((r) => r.type === 'command').length
  return { rows: view.slice(from, to + 1), total: view.length, commands, skills: view.length - commands, page: served }
}

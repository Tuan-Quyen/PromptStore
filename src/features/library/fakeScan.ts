import type { LibraryScan } from '@shared/library'
import type { LibraryRow } from './model'

/** Test double helpers: a `LibraryScan` as the bridge returns it, without touching the bridge. */
export const emptyScan = (): LibraryScan => ({ skills: [], plugins: [], mcpServers: [], claudeAiConnectors: [], skipped: [], truncated: false })

type RowLike = Pick<LibraryRow, 'type' | 'plugin' | 'name'> & Partial<Pick<LibraryRow, 'description' | 'argument_hint' | 'disabled'>>

/**
 * The scan that flattens to `rows`: a plugin-less skill or MCP is a user entry, anything with a plugin joins that
 * plugin (`disabled` of its first row). A row of another type (a legacy `plugin` row) is not an entry and is left out.
 */
export function scanOfRows(rows: readonly RowLike[], extra: Partial<LibraryScan> = {}): LibraryScan {
  const scan = emptyScan()
  const plugins = new Map<string, LibraryScan['plugins'][number]>()
  for (const row of rows) {
    const description = row.description ?? null
    if (!row.plugin) {
      if (row.type === 'skill') scan.skills.push({ name: row.name, description })
      else if (row.type === 'mcp') scan.mcpServers.push({ name: row.name })
      continue
    }
    let plugin = plugins.get(row.plugin)
    if (!plugin) {
      plugin = { name: row.plugin, marketplace: 'market', description: null, disabled: row.disabled ?? false, commands: [], skills: [], mcpServers: [] }
      plugins.set(row.plugin, plugin)
    }
    if (row.type === 'command') plugin.commands.push({ name: row.name, description, argument_hint: row.argument_hint ?? null })
    else if (row.type === 'skill') plugin.skills.push({ name: row.name, description })
    else if (row.type === 'mcp') plugin.mcpServers.push({ name: row.name })
  }
  scan.plugins = [...plugins.values()]
  return { ...scan, ...extra }
}

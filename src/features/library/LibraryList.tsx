import { AlertTriangle, BookOpen, ChevronRight, Package, Plug, SquareSlash } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { LibraryRow, LibraryView, PluginGroup } from './model'

const TYPE_ICON = { plugin: Package, command: SquareSlash, skill: BookOpen, mcp: Plug } as const
/** Type word for screen readers. */
const TYPE_WORD = { plugin: 'plugin', command: 'command', skill: 'skill', mcp: 'MCP server' } as const

/** True when a plugin is installed for a project (LIB-AC12); `details` is stored JSON, so it is read defensively. */
function hasProjectScope(row: LibraryRow): boolean {
  const scopes = row.details.scopes
  return (
    Array.isArray(scopes) &&
    scopes.some((scope) => typeof scope === 'object' && scope !== null && (scope as { scope?: unknown }).scope === 'project')
  )
}

/** "Not found on last sync" (LIB-AC6, LIB-E10): icon and text, never colour alone. */
export function MissingBadge() {
  return (
    <Badge variant="outline" className="border-warning text-warning">
      <AlertTriangle aria-hidden="true" />
      Not found on last sync
    </Badge>
  )
}

type RowProps = {
  row: LibraryRow
  selected: boolean
  onSelect: (id: string) => void
  /** A child under its plugin: shows the type icon and word, since no section names the type. */
  nested?: boolean
}

function ItemRow({ row, selected, onSelect, nested = false }: RowProps) {
  const Icon = TYPE_ICON[row.type]
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(row.id)}
      className={cn(
        'flex min-w-0 flex-1 flex-col gap-1 rounded-md px-3 py-2 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        selected && 'bg-accent shadow-xs ring-1 ring-border',
      )}
    >
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {nested && (
          <>
            <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="sr-only">{TYPE_WORD[row.type]} </span>
          </>
        )}
        <span className="truncate font-mono text-sm font-medium">
          {row.type === 'command' && row.plugin ? `/${row.plugin}:${row.name}` : row.name}
        </span>
        {row.type === 'plugin' && row.marketplace && (
          <span className="text-xs text-muted-foreground">@{row.marketplace}</span>
        )}
        {row.type === 'mcp' && row.transport && <Badge variant="outline">{row.transport}</Badge>}
        {row.type === 'mcp' && row.plugin && (
          <span className="text-xs text-muted-foreground">from plugin {row.plugin}</span>
        )}
        {row.type === 'plugin' && hasProjectScope(row) && <Badge variant="outline">Project</Badge>}
        {row.missing && <MissingBadge />}
      </span>
      {row.description ? (
        <span className="truncate text-sm text-muted-foreground">{row.description}</span>
      ) : (
        <span className="text-sm text-muted-foreground italic">No description</span>
      )}
    </button>
  )
}

type PluginProps = {
  group: PluginGroup
  selectedId: string | null
  expanded: boolean
  onToggle: () => void
  onSelect: (id: string) => void
}

function PluginItem({ group, selectedId, expanded, onToggle, onSelect }: PluginProps) {
  const { plugin, children } = group
  return (
    <li>
      <div className="flex items-start gap-1">
        {children.length > 0 ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Hide' : 'Show'} commands and skills of ${plugin.name}`}
            onClick={onToggle}
            className="mt-2 rounded-md p-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <ChevronRight aria-hidden="true" className={cn('size-4 transition-transform', expanded && 'rotate-90')} />
          </button>
        ) : (
          <span className="w-6 shrink-0" aria-hidden="true" />
        )}
        <ItemRow row={plugin} selected={selectedId === plugin.id} onSelect={onSelect} />
      </div>
      {expanded && children.length > 0 && (
        <ul aria-label={`Items of ${plugin.name}`} className="mt-1 ml-7 space-y-1 border-l pl-2">
          {children.map((child) => (
            <li key={child.id} className="flex">
              <ItemRow row={child} selected={selectedId === child.id} onSelect={onSelect} nested />
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

type Props = {
  view: LibraryView
  /** A search is active: matching children show expanded, others stay hidden (LIB-AC10). */
  filtered: boolean
  selectedId: string | null
  onSelect: (id: string) => void
}

/** The list pane (S-Library): Skills, Plugins and Connectors, each an `h2` with its count (LIB-AC10). */
export function LibraryList({ view, filtered, selectedId, onSelect }: Props) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())

  function toggle(id: string) {
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="library-skills">
        <h2 id="library-skills" className="mb-1 px-3 text-xs font-medium text-muted-foreground">
          Skills ({view.skills.length})
        </h2>
        <ul className="space-y-1">
          {view.skills.map((row) => (
            <li key={row.id} className="flex">
              <ItemRow row={row} selected={selectedId === row.id} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="library-plugins">
        <h2 id="library-plugins" className="mb-1 px-3 text-xs font-medium text-muted-foreground">
          Plugins ({view.plugins.length})
        </h2>
        <ul className="space-y-1">
          {view.plugins.map((group) => (
            <PluginItem
              key={group.plugin.id}
              group={group}
              selectedId={selectedId}
              expanded={filtered || open.has(group.plugin.id) || group.children.some((child) => child.id === selectedId)}
              onToggle={() => toggle(group.plugin.id)}
              onSelect={onSelect}
            />
          ))}
        </ul>
      </section>
      <section aria-labelledby="library-connectors">
        <h2 id="library-connectors" className="mb-1 px-3 text-xs font-medium text-muted-foreground">
          Connectors ({view.connectors.length})
        </h2>
        <ul className="space-y-1">
          {view.connectors.map((row) => (
            <li key={row.id} className="flex">
              <ItemRow row={row} selected={selectedId === row.id} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

import { AlertTriangle, BookOpen, ChevronRight, Package, Plug, SquareSlash, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { RippleLayer } from '@/components/RippleLayer'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ICON_TONE, type IconTone } from '@/lib/iconTone'
import { cn } from '@/lib/utils'
import type { LibraryRow, LibraryView, PluginGroup } from './model'

const TYPE_ICON = { plugin: Package, command: SquareSlash, skill: BookOpen, mcp: Plug } as const
const TYPE_TONE: Record<LibraryRow['type'], IconTone> = { plugin: 'violet', command: 'blue', skill: 'amber', mcp: 'teal' }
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

const REVEAL =
  'opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100'

/** What every row shares: tick, delete, and the ids the list reports back. */
type Actions = {
  /** Ticked row ids. A ticked plugin shows its children ticked too, locked. */
  ticked: ReadonlySet<string>
  /** A Sync is running (bridge build): boxes and trash are locked until it ends. */
  busy: boolean
  onToggle: (id: string, shiftKey: boolean) => void
  onDelete: (row: LibraryRow, opener: HTMLElement) => void
}

type EntryProps = {
  row: LibraryRow
  actions: Actions
  /** Ticked through the plugin above it: shown ticked, cannot be changed on its own. */
  locked?: boolean
  /** Before the row button: a plugin's chevron. */
  lead?: ReactNode
  children: ReactNode
}

/** One list row: checkbox, optional lead, the row button, and Delete. Box and trash show on hover or focus. */
function Entry({ row, actions, locked = false, lead, children }: EntryProps) {
  const checked = locked || actions.ticked.has(row.id)
  const anyTicked = actions.ticked.size > 0
  return (
    <div className="group/row flex min-w-0 flex-1 items-start gap-1">
      <Checkbox
        checked={checked}
        disabled={locked || actions.busy}
        title={locked ? `Included with ${row.plugin}` : undefined}
        aria-label={`Select "${row.name}"`}
        onClick={(event) => actions.onToggle(row.id, event.shiftKey)}
        className={cn('mt-3 ml-1', !checked && !anyTicked && REVEAL)}
      />
      {lead}
      {children}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Delete "${row.name}" from the Library`}
        data-library-trash={row.id}
        disabled={actions.busy}
        className={cn('mt-1.5 text-muted-foreground hover:text-destructive', REVEAL)}
        onClick={(event) => actions.onDelete(row, event.currentTarget)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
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
        'relative isolate flex min-w-0 flex-1 flex-col gap-1 rounded-md px-3 py-2 text-left outline-none motion-reduce:hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        selected && 'bg-accent shadow-xs ring-1 ring-border',
      )}
    >
      {!selected && <RippleLayer fillClassName="text-accent/60" />}
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {nested && (
          <>
            <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', ICON_TONE[TYPE_TONE[row.type]])} />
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
  actions: Actions
  onToggle: () => void
  onSelect: (id: string) => void
}

function PluginItem({ group, selectedId, expanded, actions, onToggle, onSelect }: PluginProps) {
  const { plugin, children } = group
  const chevron =
    children.length > 0 ? (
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
    )
  return (
    <li>
      <Entry row={plugin} actions={actions} lead={chevron}>
        <ItemRow row={plugin} selected={selectedId === plugin.id} onSelect={onSelect} />
      </Entry>
      {expanded && children.length > 0 && (
        <ul aria-label={`Items of ${plugin.name}`} className="mt-1 ml-7 space-y-1 border-l pl-2">
          {children.map((child) => (
            <li key={child.id} className="flex">
              <Entry row={child} actions={actions} locked={actions.ticked.has(plugin.id)}>
                <ItemRow row={child} selected={selectedId === child.id} onSelect={onSelect} nested />
              </Entry>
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
  ticked: ReadonlySet<string>
  /** A Sync is running: boxes and trash are locked. */
  busy?: boolean
  /** `shiftKey`: the click asks for a range from the last ticked row. */
  onToggle: (id: string, shiftKey: boolean) => void
  onDelete: (row: LibraryRow, opener: HTMLElement) => void
}

/** The list pane (S-Library): Skills, Plugins and Connectors, each an `h2` with its count (LIB-AC10). */
export function LibraryList({ view, filtered, selectedId, onSelect, ticked, busy = false, onToggle, onDelete }: Props) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const actions: Actions = { ticked, busy, onToggle, onDelete }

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
        <h2 id="library-skills" tabIndex={-1} className="outline-none mb-1 px-3 text-xs font-medium text-muted-foreground">
          Skills ({view.skills.length})
        </h2>
        <ul className="space-y-1">
          {view.skills.map((row) => (
            <li key={row.id} className="flex">
              <Entry row={row} actions={actions}>
                <ItemRow row={row} selected={selectedId === row.id} onSelect={onSelect} />
              </Entry>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="library-plugins">
        <h2 id="library-plugins" tabIndex={-1} className="outline-none mb-1 px-3 text-xs font-medium text-muted-foreground">
          Plugins ({view.plugins.length})
        </h2>
        <ul className="space-y-1">
          {view.plugins.map((group) => (
            <PluginItem
              key={group.plugin.id}
              group={group}
              selectedId={selectedId}
              expanded={
                filtered ||
                open.has(group.plugin.id) ||
                ticked.has(group.plugin.id) ||
                group.children.some((child) => child.id === selectedId)
              }
              actions={actions}
              onToggle={() => toggle(group.plugin.id)}
              onSelect={onSelect}
            />
          ))}
        </ul>
      </section>
      <section aria-labelledby="library-connectors">
        <h2 id="library-connectors" tabIndex={-1} className="outline-none mb-1 px-3 text-xs font-medium text-muted-foreground">
          Connectors ({view.connectors.length})
        </h2>
        <ul className="space-y-1">
          {view.connectors.map((row) => (
            <li key={row.id} className="flex">
              <Entry row={row} actions={actions}>
                <ItemRow row={row} selected={selectedId === row.id} onSelect={onSelect} />
              </Entry>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

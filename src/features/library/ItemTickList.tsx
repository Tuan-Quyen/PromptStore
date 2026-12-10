import { useState } from 'react'
import { ChevronDown, CircleCheck } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'

export type TickType = 'command' | 'skill' | 'mcp'

/** One tickable row. `key` is what `onToggle` reports (the item's `refKey`). */
export type TickEntry = {
  key: string
  type: TickType
  /** '' = no plugin. */
  plugin: string
  name: string
  /** The line under the name: a description, or a transport for a connector. */
  detail: string | null
  /** A word after the name: "New", "Update", "Unchanged", "Already in your list". */
  status?: string
  /** Not tickable (already there, unchanged). */
  disabled?: boolean
  /** Already in the Library: a disabled, unticked box with a small icon after the name. Never part of `selected`. */
  present?: boolean
  /** Where it was found (Import): "User", "Local: app"…; `originTitle` has the full paths. A plugin group shows it once on its header. */
  origin?: string
  originTitle?: string
  /** Small words after the name, e.g. "disabled". A plugin group shows "disabled" on its header when all its items have it. */
  marks?: readonly string[]
}

/** A row that cannot be added, with the reason; never has a tick. */
export type InvalidEntry = { name: string; reason: string }

type Props = {
  entries: readonly TickEntry[]
  invalid?: readonly InvalidEntry[]
  selected: ReadonlySet<string>
  onToggle: (keys: string[], on: boolean) => void
  /** Everything is locked (a save is running). */
  disabled?: boolean
  /** A line under a section heading of the items without a plugin. */
  sectionNotes?: Partial<Record<TickType, string>>
}

/** Headings for the items without a plugin (a command always has one, so it has no section here). */
const SECTIONS: { type: TickType; title: string }[] = [
  { type: 'skill', title: 'Skills' },
  { type: 'mcp', title: 'Connectors' },
]
const TYPE_LABEL: Record<TickType, string> = { command: 'Command', skill: 'Skill', mcp: 'Connector' }
const TYPE_ORDER: TickType[] = ['command', 'skill', 'mcp']

/** Green = the user's own ticks (checked or mixed), readable in light and dark. */
const TICK_GREEN =
  'data-[state=checked]:border-emerald-700 data-[state=checked]:bg-emerald-700 data-[state=checked]:text-white data-[state=indeterminate]:border-emerald-700 data-[state=indeterminate]:bg-emerald-700 data-[state=indeterminate]:text-white'

/** The "already in the Library" mark after a name. */
function InListIcon({ label }: { label: string }) {
  return (
    <span title={label} className="ml-2 inline-flex align-middle text-emerald-600 dark:text-emerald-400">
      <CircleCheck aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{label}</span>
    </span>
  )
}

/** The chevron button that collapses a group; `controls` is the id of the list it hides. Collapse is visual only. */
function CollapseToggle({ label, open, controls, onClick, children }: { label?: string; open: boolean; controls: string; onClick: () => void; children?: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      aria-controls={controls}
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronDown aria-hidden="true" className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? '' : '-rotate-90'}`} />
      {children}
    </button>
  )
}

const SHOWN_ORIGINS = 2

/** Distinct origin labels, first two then "+N more"; the tooltip keeps the full list. */
function summariseOrigins(origin: string): string {
  const labels = [...new Set(origin.split(/[,;]\s*/).map((l) => l.trim()).filter(Boolean))]
  if (labels.length <= SHOWN_ORIGINS) return labels.join(', ')
  return `${labels.slice(0, SHOWN_ORIGINS).join(', ')} +${labels.length - SHOWN_ORIGINS} more`
}

/** Origin and marks after a name; the full paths are the tooltip. */
function Origin({ origin, title, marks = [], inline = false }: { origin?: string; title?: string; marks?: readonly string[]; inline?: boolean }) {
  return (
    <>
      {origin && (
        <span title={title ?? origin} className={`ml-2 text-xs text-muted-foreground ${inline ? 'min-w-0 truncate' : ''}`}>
          {summariseOrigins(origin)}
        </span>
      )}
      {marks.map((mark) => (
        <span key={mark} className="ml-2 shrink-0 rounded-sm border px-1 text-xs text-muted-foreground">
          {mark}
        </span>
      ))}
    </>
  )
}

const distinct = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))].join('; ') || undefined

const byName = (a: TickEntry, b: TickEntry) => a.name.localeCompare(b.name)
const byTypeThenName = (a: TickEntry, b: TickEntry) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || byName(a, b)

/** One group per plugin (sorted by name), each with all its items. Items without a plugin are not here. */
function groupByPlugin(entries: readonly TickEntry[]): { plugin: string; entries: TickEntry[] }[] {
  const plugins = [...new Set(entries.filter((e) => e.plugin !== '').map((e) => e.plugin))].sort((a, b) => a.localeCompare(b))
  return plugins.map((plugin) => ({ plugin, entries: entries.filter((e) => e.plugin === plugin).sort(byTypeThenName) }))
}

/**
 * The tick list of Import and Add item: one group per plugin with ONE tick for all its tickable items (each item can
 * still be unticked), then the items without a plugin in Skills and Connectors, then the rows that cannot be added.
 * It owns no state: the dialog holds `selected`.
 */
export function ItemTickList({ entries, invalid = [], selected, onToggle, disabled = false, sectionNotes = {} }: Props) {
  // Collapse is plain UI state; ticking (group tick, parent select-all) acts on all items whether shown or not.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const toggleCollapsed = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  /** One tickable item; inside a plugin group it shows its type, and its accessible name always does (names stay unique). */
  function renderItem(entry: TickEntry, showType = false) {
    return (
      <li key={entry.key}>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            className={`mt-0.5 ${TICK_GREEN}`}
            aria-label={`${TYPE_LABEL[entry.type]} ${entry.name}`}
            disabled={entry.disabled === true || entry.present === true || disabled}
            checked={entry.present !== true && selected.has(entry.key)}
            onCheckedChange={(on) => onToggle([entry.key], on === true)}
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {showType && <span className="mr-2 text-xs text-muted-foreground">{TYPE_LABEL[entry.type]}</span>}
            <span className="font-medium">{entry.name}</span>
            {entry.status && <span className="ml-2 text-muted-foreground">{entry.status}</span>}
            {entry.present && <InListIcon label="Already in your list" />}
            {!showType && <Origin origin={entry.origin} title={entry.originTitle} marks={entry.marks} />}
            {entry.detail && <span className="block text-muted-foreground">{entry.detail}</span>}
          </span>
        </label>
      </li>
    )
  }

  return (
    <div className="space-y-4">
      {groupByPlugin(entries).map((group) => {
        const free = group.entries.filter((e) => !e.disabled && !e.present)
        const allPresent = group.entries.every((e) => e.present)
        const ticked = free.filter((e) => selected.has(e.key)).length
        const gid = `plugin:${group.plugin}`
        const listId = `ticklist-${gid}`
        return (
          <section key={group.plugin} className="space-y-1">
            <div className="flex items-center gap-1">
              <CollapseToggle label={`${group.plugin} (${group.entries.length})`} open={!collapsed.has(gid)} controls={listId} onClick={() => toggleCollapsed(gid)} />
            <label className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <Checkbox
                aria-label={group.plugin}
                className={TICK_GREEN}
                disabled={free.length === 0 || disabled}
                checked={free.length > 0 && ticked === free.length ? true : ticked > 0 ? 'indeterminate' : false}
                onCheckedChange={(on) => onToggle(free.map((e) => e.key), on === true)}
              />
              <span className="shrink-0 whitespace-nowrap">{`${group.plugin} (${group.entries.length})`}</span>
              {allPresent && <InListIcon label="All in your list" />}
              <Origin
                inline
                origin={distinct(group.entries.map((e) => e.origin))}
                title={distinct(group.entries.map((e) => e.originTitle))}
                marks={group.entries.every((e) => e.marks?.includes('disabled')) ? ['disabled'] : []}
              />
            </label>
            </div>
            <ul id={listId} hidden={collapsed.has(gid)} className="space-y-1 pl-6">{group.entries.map((e) => renderItem(e, true))}</ul>
          </section>
        )
      })}
      {SECTIONS.map(({ type, title }) => {
        const loose = entries.filter((e) => e.plugin === '' && e.type === type).sort(byName)
        if (loose.length === 0) return null
        const listId = `ticklist-type:${type}`
        return (
          <section key={type} aria-label={title} className="space-y-1">
            <h3 className="text-sm font-medium">
              <CollapseToggle open={!collapsed.has(type)} controls={listId} onClick={() => toggleCollapsed(type)}>
                {title}
              </CollapseToggle>
            </h3>
            {sectionNotes[type] && <p className="text-xs text-muted-foreground">{sectionNotes[type]}</p>}
            <ul id={listId} hidden={collapsed.has(type)} className="space-y-1">{loose.map((e) => renderItem(e))}</ul>
          </section>
        )
      })}
      {invalid.length > 0 && (
        <section aria-label="Not added" className="space-y-1">
          <h3 className="text-sm font-medium">Not added</h3>
          <ul className="space-y-1">
            {invalid.map((row, i) => (
              <li key={`${i}:${row.name}`} className="text-sm [overflow-wrap:anywhere]">
                <span className="font-medium">{row.name}</span>
                <span className="block text-muted-foreground">{row.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

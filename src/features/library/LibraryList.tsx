import { useState } from 'react'
import { Icon, type IconName } from '@/components/Icon'
import { RippleLayer } from '@/components/RippleLayer'
import { Badge } from '@/components/ui/badge'
import { ICON_TONE, type IconTone } from '@/lib/iconTone'
import { cn } from '@/lib/utils'
import type { LibraryRow, Mirror, MirrorPlugin } from './model'

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

const ROW =
  'relative isolate flex min-w-0 flex-1 flex-col gap-1 rounded-md px-3 py-2 text-left outline-none motion-reduce:hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'
const ENTER =
  'flex animate-in fade-in-0 fill-mode-backwards duration-(--motion-duration-base) [--tw-enter-translate-y:var(--motion-shift)]'
const stagger = (index: number) => ({ animationDelay: `calc(${Math.min(index, 8)} * var(--motion-stagger))` })

type RowButtonProps = {
  selected: boolean
  onSelect: () => void
  icon: IconName
  tone: IconTone
  /** Type word for screen readers (not by colour or icon alone). */
  word: string
  title: string
  mono?: boolean
  second: string | null
  badge?: string
}

/** One selectable row: icon, type word, name, one muted line. Text is plain text from disk. */
function RowButton({ selected, onSelect, icon, tone, word, title, mono, second, badge }: RowButtonProps) {
  return (
    <button type="button" aria-current={selected ? 'true' : undefined} onClick={onSelect} className={cn(ROW, selected && 'bg-accent shadow-xs ring-1 ring-border')}>
      {!selected && <RippleLayer fillClassName="text-accent/60" />}
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Icon name={icon} aria-hidden="true" play="hover" className={cn('size-4 shrink-0', ICON_TONE[tone])} />
        <span className="sr-only">{word} </span>
        <span className={cn('truncate text-sm font-medium [overflow-wrap:anywhere]', mono && 'font-mono')}>{title}</span>
        {badge && <Badge variant="outline">{badge}</Badge>}
      </span>
      {second === null ? (
        <span className="text-sm text-muted-foreground italic">No description</span>
      ) : (
        <span className="truncate text-sm text-muted-foreground">{second}</span>
      )}
    </button>
  )
}

function Entry({ index, children }: { index: number; children: React.ReactNode }) {
  return (
    <li data-icon-host className={ENTER} style={stagger(index)}>
      {children}
    </li>
  )
}

type SelectProps = { selectedKey: string | null; onSelect: (key: string) => void }

const description = (row: LibraryRow) => row.description || null

function PluginEntry({ plugin, index, open, onToggle, selectedKey, onSelect }: SelectProps & { plugin: MirrorPlugin; index: number; open: boolean; onToggle: () => void }) {
  const panel = `library-plugin-${plugin.name}`
  return (
    <li data-icon-host className={cn(ENTER, 'flex-col')} style={stagger(index)}>
      <div className="flex min-w-0 items-start gap-1">
        <button
          type="button"
          aria-label={`Show ${plugin.name} items`}
          aria-expanded={open}
          aria-controls={panel}
          onClick={onToggle}
          className="mt-2 grid size-6 shrink-0 place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="chevron-right" aria-hidden="true" className={cn('size-3.5 transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
        </button>
        <button
          type="button"
          aria-current={selectedKey === plugin.id ? 'true' : undefined}
          onClick={() => onSelect(plugin.id)}
          className={cn(ROW, selectedKey === plugin.id && 'bg-accent shadow-xs ring-1 ring-border')}
        >
          {selectedKey !== plugin.id && <RippleLayer fillClassName="text-accent/60" />}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Icon name="folder" aria-hidden="true" play="hover" className={cn('size-4 shrink-0', ICON_TONE.violet)} />
            <span className="sr-only">plugin </span>
            <span className="truncate text-sm font-medium [overflow-wrap:anywhere]">{plugin.name}</span>
            {plugin.disabled && <Badge variant="outline">Turned off</Badge>}
          </span>
          <span className="truncate text-sm text-muted-foreground">
            {plural(plugin.commandTotal, 'command')} · {plural(plugin.skillTotal, 'skill')}
          </span>
        </button>
      </div>
      <ul id={panel} hidden={!open} className="ml-9 space-y-1">
        {plugin.commands.map((row) => (
          <li key={row.id}>
            <RowButton selected={selectedKey === row.id} onSelect={() => onSelect(row.id)} icon="square-slash" tone="blue" word="command" title={`/${row.plugin}:${row.name}`} mono second={description(row)} />
          </li>
        ))}
        {plugin.skills.map((row) => (
          <li key={row.id}>
            <RowButton selected={selectedKey === row.id} onSelect={() => onSelect(row.id)} icon="book-open" tone="amber" word="skill" title={row.name} second={description(row)} />
          </li>
        ))}
      </ul>
    </li>
  )
}

type Props = SelectProps & { mirror: Mirror }

/** The list pane (S1): Skills, Plugins (with their commands and skills), MCP servers, claude.ai connectors; an empty section is left out. */
export function LibraryList({ mirror, selectedKey, onSelect }: Props) {
  // Collapse is plain UI state (not persisted). A plugin with a search hit inside opens on its own until the user toggles it.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map())
  const toggleSection = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const sections = [
    { id: 'library-skills', title: 'Skills', count: mirror.skills.length },
    { id: 'library-plugins', title: 'Plugins', count: mirror.plugins.length },
    { id: 'library-mcp', title: 'MCP servers', count: mirror.mcp.length },
    { id: 'library-claude-ai', title: 'claude.ai, seen before', count: mirror.connectors.length },
  ].filter((section) => section.count > 0)
  return (
    <div className="space-y-6">
      {sections.map(({ id, title, count }) => {
        const open = !collapsed.has(id)
        return (
          <section key={id} aria-labelledby={id}>
            <h2 id={id} tabIndex={-1} className="mb-1 text-xs font-medium text-muted-foreground outline-none">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`${id}-rows`}
                onClick={() => toggleSection(id)}
                className="flex w-full items-center gap-1 rounded-md px-3 py-1 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="chevron-down" aria-hidden="true" play="hover" className={cn('size-3.5 shrink-0 transition-transform motion-reduce:transition-none', !open && '-rotate-90')} />
                {title} ({count})
              </button>
            </h2>
            <ul id={`${id}-rows`} hidden={!open} className="space-y-1">
              {id === 'library-skills' &&
                mirror.skills.map((row, index) => (
                  <Entry key={row.id} index={index}>
                    <RowButton selected={selectedKey === row.id} onSelect={() => onSelect(row.id)} icon="book-open" tone="amber" word="skill" title={row.name} second={description(row)} />
                  </Entry>
                ))}
              {id === 'library-plugins' &&
                mirror.plugins.map((plugin, index) => (
                  <PluginEntry
                    key={plugin.id}
                    plugin={plugin}
                    index={index}
                    open={toggled.get(plugin.id) ?? plugin.hit}
                    onToggle={() => setToggled((prev) => new Map(prev).set(plugin.id, !(prev.get(plugin.id) ?? plugin.hit)))}
                    selectedKey={selectedKey}
                    onSelect={onSelect}
                  />
                ))}
              {id === 'library-mcp' &&
                mirror.mcp.map((row, index) => (
                  <Entry key={row.id} index={index}>
                    <RowButton
                      selected={selectedKey === row.id}
                      onSelect={() => onSelect(row.id)}
                      icon="plug"
                      tone="teal"
                      word="MCP server"
                      title={row.name}
                      second={row.plugin ? `Name only · from plugin ${row.plugin}` : 'Name only'}
                      badge={row.disabled ? 'Turned off' : undefined}
                    />
                  </Entry>
                ))}
              {id === 'library-claude-ai' &&
                mirror.connectors.map((connector, index) => (
                  <Entry key={connector.name} index={index}>
                    <div className={cn(ROW, 'cursor-default')}>
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon name="cable" aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                        <span className="sr-only">claude.ai connector </span>
                        <span className="truncate text-sm font-medium [overflow-wrap:anywhere]">{connector.name}</span>
                      </span>
                      <span className="truncate text-sm text-muted-foreground">Name only · a prompt can't reference it</span>
                    </div>
                  </Entry>
                ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

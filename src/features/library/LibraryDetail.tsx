import type { ReactNode } from 'react'
import { Icon } from '@/components/Icon'
import { CopyButton } from '@/components/CopyButton'
import { Button } from '@/components/ui/button'
import { referenceText, type LibraryScan } from '@shared/library'
import { pluginId, type LibraryRow } from './model'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

type Props = {
  /** `?item=`: null when nothing is selected. */
  selectedKey: string | null
  /** The last scan, or undefined while it loads or when none succeeded. */
  scan: LibraryScan | undefined
  /** Its entries (`flattenScan`). */
  rows: readonly LibraryRow[] | undefined
  onSelect: (key: string) => void
  onClear: () => void
}

function Line({ row }: { row: LibraryRow }) {
  const text = referenceText(row)
  return (
    <Field label="Line a prompt uses">
      <div className="flex items-start gap-2">
        <pre className="min-w-0 flex-1 rounded-md border bg-muted/50 px-3 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap">{text}</pre>
        <CopyButton text={text} label={`Copy "${row.name}"`} />
      </div>
    </Field>
  )
}

function meta(row: LibraryRow): string {
  if (row.type === 'mcp') return row.plugin ? `MCP server · from plugin ${row.plugin}` : 'MCP server'
  const word = row.type === 'command' ? 'Command' : 'Skill'
  return row.plugin ? `${word} · from plugin ${row.plugin}` : `${word} · in your skills`
}

/** The right pane (S1): the line a prompt uses for a skill, command or MCP server; a plugin lists its children. Text renders as plain text. */
export function LibraryDetail({ selectedKey, scan, rows, onSelect, onClear }: Props) {
  if (!selectedKey) {
    return <p className="p-6 text-sm text-muted-foreground">Select an item to see the line a prompt uses.</p>
  }
  if (!scan || !rows) {
    return <div className="p-6 text-sm text-muted-foreground">Loading…</div>
  }
  const pluginName = selectedKey.startsWith('plugin||') ? selectedKey.slice('plugin||'.length) : null
  const plugin = pluginName === null ? undefined : scan.plugins.find((p) => pluginId(p.name) === selectedKey)
  const row = pluginName === null ? rows.find((r) => r.id === selectedKey) : undefined
  // An old `?item=<uuid>` is not a key of any kind: it is just "nothing selected".
  const isKey = pluginName !== null || /^(command|skill|mcp)\|[^|]*\|/.test(selectedKey)
  if (!isKey) {
    return <p className="p-6 text-sm text-muted-foreground">Select an item to see the line a prompt uses.</p>
  }
  if (!plugin && !row) {
    return (
      <div className="space-y-2 p-6">
        <h2 className="text-base font-medium">No longer installed</h2>
        <p className="text-sm text-muted-foreground">This item wasn't found in the last scan.</p>
        <Button type="button" variant="link" className="h-auto p-0" onClick={onClear}>
          Clear selection
        </Button>
      </div>
    )
  }

  if (plugin) {
    const children = rows.filter((r) => r.plugin === plugin.name)
    return (
      <article aria-labelledby="library-detail-title" className="space-y-5 p-6">
        <header className="min-w-0 space-y-1">
          <h2 id="library-detail-title" tabIndex={-1} className="text-lg font-semibold outline-none [overflow-wrap:anywhere]">
            {plugin.name}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>Plugin</span>
            {plugin.disabled && (
              <span className="inline-flex items-center gap-1 text-warning">
                <Icon name="triangle-exclamation-point" aria-hidden="true" className="size-3.5" />
                Turned off in your Claude settings
              </span>
            )}
          </div>
        </header>
        <p className="text-sm [overflow-wrap:anywhere]">{plugin.description ?? <span className="text-muted-foreground italic">No description</span>}</p>
        <dl className="space-y-4">
          <Field label="Contains">
            {plural(plugin.commands.length, 'command')} · {plural(plugin.skills.length, 'skill')}
            {plugin.mcpServers.length > 0 && ` · ${plural(plugin.mcpServers.length, 'MCP server')}`}
          </Field>
          {children.length > 0 && (
            <Field label="Items">
              <ul className="space-y-1">
                {children.map((child) => (
                  <li key={child.id}>
                    <Button type="button" variant="link" className="h-auto p-0 font-mono" onClick={() => onSelect(child.id)}>
                      {child.type === 'command' ? `/${child.plugin}:${child.name}` : child.name}
                    </Button>
                  </li>
                ))}
              </ul>
            </Field>
          )}
        </dl>
        <p className="text-sm text-muted-foreground">A plugin has no line of its own. Use one of its commands or skills.</p>
      </article>
    )
  }

  if (!row) return null
  return (
    <article aria-labelledby="library-detail-title" className="space-y-5 p-6">
      <header className="min-w-0 space-y-1">
        <h2 id="library-detail-title" tabIndex={-1} className="text-lg font-semibold outline-none [overflow-wrap:anywhere]">
          {row.name}
        </h2>
        <p className="text-sm text-muted-foreground">{meta(row)}</p>
      </header>
      {row.type === 'mcp' ? (
        <p className="text-sm text-muted-foreground">PromptStore reads only the name. The server's command, address and keys are never read.</p>
      ) : (
        <p className="text-sm [overflow-wrap:anywhere]">{row.description ?? <span className="text-muted-foreground italic">No description</span>}</p>
      )}
      <dl className="space-y-4">
        <Line row={row} />
        {row.argument_hint && (
          <Field label="Argument hint">
            <span className="font-mono text-xs">{row.argument_hint}</span>
          </Field>
        )}
        {row.plugin && (
          <Field label="Plugin">
            <Button type="button" variant="link" className="h-auto p-0" onClick={() => onSelect(pluginId(row.plugin))}>
              {row.plugin}
            </Button>
          </Field>
        )}
      </dl>
    </article>
  )
}

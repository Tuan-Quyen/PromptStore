import { AlertTriangle } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { referenceText, type LibraryType } from '@shared/library'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DeleteLibraryItemsDialog } from './DeleteLibraryItemsDialog'
import { childrenOf, type LibraryRow } from './model'
import { RefLabel } from './RefChip'

const TYPE_WORD: Record<LibraryType, string> = { plugin: 'Plugin', command: 'Command', skill: 'Skill', mcp: 'MCP connector' }

// `details` is stored JSON: every read is checked, a wrong shape shows nothing instead of crashing.
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)
const textList = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap((v) => text(v) ?? []) : [])

type Scope = { scope: string; projectPath: string | null }
function scopesOf(value: unknown): Scope[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return []
    const { scope, projectPath } = entry as Record<string, unknown>
    return typeof scope === 'string' ? [{ scope, projectPath: text(projectPath) }] : []
  })
}

/** "User", "Project: D:\code\app" (paths as stored, LIB-AC12, LIB-E15). */
function scopeLabel({ scope, projectPath }: Scope): string {
  const word = scope === 'user' ? 'User' : scope === 'project' ? 'Project' : scope === 'local' ? 'Local' : scope
  return projectPath ? `${word}: ${projectPath}` : word
}

function formatDate(value: string): string {
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toLocaleString('en-US') : value
}

function sourceLabel(row: LibraryRow): string | null {
  const source = text(row.details.source)
  if (row.type === 'plugin') {
    if (source === 'extra_dir') return 'Extra plugin folder'
    if (source === 'synced') return 'Synced from claude.ai'
    return source === 'installed' ? 'Installed plugins' : null
  }
  if (row.type === 'skill') {
    if (row.plugin) return `Plugin ${row.plugin}`
    return source === 'synced' ? '~/.claude/skills/synced' : '~/.claude/skills'
  }
  if (row.type === 'mcp') return source === 'plugin' || row.plugin ? `Plugin ${row.plugin}` : '~/.claude.json'
  return `Plugin ${row.plugin}`
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

type ChildListProps = { title: string; rows: LibraryRow[]; onSelect: (id: string) => void }

function ChildList({ title, rows, onSelect }: ChildListProps) {
  if (rows.length === 0) return null
  return (
    <Field label={`${title} (${rows.length})`}>
      <ul className="space-y-1">
        {rows.map((child) => (
          <li key={child.id}>
            <Button type="button" variant="link" className="h-auto min-w-0 p-0" onClick={() => onSelect(child.id)}>
              {child.type === 'mcp' ? (
                child.name
              ) : (
                <RefLabel reference={{ type: child.type === 'command' ? 'command' : 'skill', plugin: child.plugin, name: child.name }} />
              )}
            </Button>
          </li>
        ))}
      </ul>
    </Field>
  )
}

type DeleteMissingProps = { row: LibraryRow; rows: readonly LibraryRow[]; onDeleted: (id: string) => void }

/** "Delete from Library" for a missing item, with its confirm. Cancel and Esc put focus back on the button. */
function DeleteMissing({ row, rows, onDeleted }: DeleteMissingProps) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="outline"
        className="border-destructive text-destructive hover:text-destructive"
        onClick={() => setOpen(true)}
      >
        Delete from Library
      </Button>
      {open && (
        <DeleteLibraryItemsDialog
          items={[row]}
          rows={rows}
          onDeleted={(ids) => ids.includes(row.id) && onDeleted(row.id)}
          onClose={() => setOpen(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            button.current?.focus()
          }}
        />
      )}
    </>
  )
}

type Props = {
  /** `?item=`: null when nothing is selected. */
  selectedId: string | null
  /** The loaded Library, or undefined while it loads. */
  rows: readonly LibraryRow[] | undefined
  onSelect: (id: string) => void
  onClear: () => void
}

/**
 * The right pane (S-Library, read-only, LIB-AC12): what the item is, its reference text, where it was read from
 * (LIB-AC30). All text comes from disk and renders as plain text (LIB-E12).
 */
export function LibraryDetail({ selectedId, rows, onSelect, onClear }: Props) {
  if (!selectedId) {
    return <p className="p-6 text-sm text-muted-foreground">Select an item to see its details.</p>
  }
  if (!rows) {
    return <div className="p-6 text-sm text-muted-foreground">Loading…</div>
  }
  const row = rows.find((candidate) => candidate.id === selectedId)
  if (!row) {
    return (
      <div className="space-y-2 p-6">
        <h2 className="text-base font-medium">Item not found</h2>
        <Button type="button" variant="link" className="h-auto p-0" onClick={onClear}>
          Clear selection
        </Button>
      </div>
    )
  }

  const children = row.type === 'plugin' ? childrenOf(row, rows) : []
  const origin = text(row.details.origin)
  const source = sourceLabel(row)
  const scopes = scopesOf(row.details.scopes)
  const projects = textList(row.details.projects)
  const version = text(row.details.version)
  const lastUpdated = text(row.details.lastUpdated)

  return (
    <article aria-labelledby="library-detail-title" className="space-y-5 p-6">
      <header className="space-y-1">
        <h2 id="library-detail-title" className="text-lg font-semibold [overflow-wrap:anywhere]">
          {row.name}
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{TYPE_WORD[row.type]}</span>
          {row.type === 'mcp' && row.transport && <Badge variant="outline">{row.transport}</Badge>}
        </div>
      </header>

      {row.missing && (
        <Alert variant="warning">
          <AlertTriangle aria-hidden="true" />
          <AlertTitle>Not found on last sync</AlertTitle>
          <AlertDescription className="gap-3">
            <p>Prompts that use it keep their text.</p>
            {/* Both builds: the Library rows live in Supabase (ADR-0009, amended). */}
            <div>
              <DeleteMissing
                row={row}
                rows={rows}
                onDeleted={(id) => {
                  if (id === selectedId) onClear()
                }}
              />
            </div>
          </AlertDescription>
        </Alert>
      )}

      <p className="text-sm [overflow-wrap:anywhere]">
        {row.description ?? <span className="text-muted-foreground italic">No description</span>}
      </p>

      <dl className="space-y-4">
        {row.type !== 'plugin' && (
          <Field label="Reference">
            <pre className="rounded-md border bg-muted/50 px-3 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap">
              {referenceText({ type: row.type, plugin: row.plugin, name: row.name })}
            </pre>
          </Field>
        )}
        {row.type === 'plugin' && (
          <>
            {row.marketplace && <Field label="Marketplace">{row.marketplace}</Field>}
            {version && <Field label="Version">{version}</Field>}
            {lastUpdated && <Field label="Last updated">{formatDate(lastUpdated)}</Field>}
            {scopes.length > 0 && (
              <Field label="Scopes">
                <ul>
                  {scopes.map((scope, i) => (
                    <li key={i}>{scopeLabel(scope)}</li>
                  ))}
                </ul>
              </Field>
            )}
          </>
        )}
        {row.type === 'mcp' && (
          <>
            {projects.length > 0 && (
              <Field label="Projects">
                <ul>
                  {projects.map((path) => (
                    <li key={path}>Project: {path}</li>
                  ))}
                </ul>
              </Field>
            )}
          </>
        )}
        {source && <Field label="Source">{source}</Field>}
        {origin && <Field label="Read from">{origin}</Field>}
        {row.type === 'plugin' && (
          <>
            <ChildList title="Commands" rows={children.filter((c) => c.type === 'command')} onSelect={onSelect} />
            <ChildList title="Skills" rows={children.filter((c) => c.type === 'skill')} onSelect={onSelect} />
            <ChildList title="Connectors" rows={children.filter((c) => c.type === 'mcp')} onSelect={onSelect} />
          </>
        )}
      </dl>

      {row.type === 'mcp' && (
        <p className="text-sm text-muted-foreground">
          Only the name and transport are read. URLs, commands and secrets are never stored.
        </p>
      )}
    </article>
  )
}

import type { ReactNode } from 'react'
import { referenceText, type LibraryType } from '@shared/library'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { LibraryRow } from './model'

const TYPE_WORD: Record<LibraryType, string> = { command: 'Command', skill: 'Skill', mcp: 'MCP connector' }

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

type Props = {
  /** `?item=`: null when nothing is selected. */
  selectedId: string | null
  /** The loaded Library, or undefined while it loads. */
  rows: readonly LibraryRow[] | undefined
  onClear: () => void
}

/** The right pane (S-Library): name, type, plugin, description and Reference text (LMAN-AC24); items change by adding them again. Text renders as plain text. */
export function LibraryDetail({ selectedId, rows, onClear }: Props) {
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

  return (
    <article aria-labelledby="library-detail-title" className="space-y-5 p-6">
      <header>
        <div className="min-w-0 space-y-1">
          <h2 id="library-detail-title" className="text-lg font-semibold [overflow-wrap:anywhere]">
            {row.name}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{TYPE_WORD[row.type]}</span>
            {row.type === 'mcp' && row.transport && <Badge variant="outline">{row.transport}</Badge>}
          </div>
        </div>
      </header>

      <p className="text-sm [overflow-wrap:anywhere]">
        {row.description ?? <span className="text-muted-foreground italic">No description</span>}
      </p>

      <dl className="space-y-4">
        {row.plugin && <Field label="Plugin">{row.plugin}</Field>}
        <Field label="Reference">
          <pre className="rounded-md border bg-muted/50 px-3 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap">
            {referenceText({ type: row.type, plugin: row.plugin, name: row.name })}
          </pre>
        </Field>
      </dl>

      {row.type === 'mcp' && (
        <p className="text-sm text-muted-foreground">
          Prompts use the name only. URLs, commands and secrets are never stored.
        </p>
      )}
    </article>
  )
}

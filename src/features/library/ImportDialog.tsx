import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { LIBRARY_MAX_ITEMS, refKey, type LibraryItemDraft, type ScanOrigin, type ScanResponse } from '@shared/library'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { BridgeError, scanLibrary } from '@/lib/bridge'
import { useImportItems } from './hooks'
import { ItemTickList, type TickEntry } from './ItemTickList'
import { LibraryFullError, type LibraryRow } from './model'

type Scanned = ScanResponse['items'][number]

type Props = {
  open: boolean
  /** The Library as it is now: items already in it are shown disabled. The 500 cap is checked by `useImportItems`. */
  rows: readonly LibraryRow[]
  onClose: () => void
}

type Scan = { status: 'loading' } | { status: 'error'; code: string } | { status: 'ready'; scan: ScanResponse }

const SOURCE_LABEL = {
  installed_plugins: 'installed plugins',
  user_skills: '~/.claude/skills',
  claude_json: '~/.claude.json',
  projects: 'project folders',
  claude_settings: '~/.claude/settings.json',
  plugin_json: 'plugin.json files',
}
const CLAUDE_AI_NOTE = 'from your connection history; may no longer be connected'

const lastSegment = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path

/** "User", "Local: app", "Project: app", "claude.ai"; the full path replaces the folder name when `full`. */
function originLabel(o: ScanOrigin, full: boolean): string {
  const folder = o.path === null ? '' : full ? o.path : lastSegment(o.path)
  const text = o.scope === 'user' ? 'User' : o.scope === 'claude.ai' ? 'claude.ai' : `${o.scope === 'local' ? 'Local' : 'Project'}: ${folder}`
  return o.missing ? `${text} (folder not found)` : text
}
const originsLabel = (item: Scanned, full: boolean) => item.origins.map((o) => originLabel(o, full)).join(', ')
const IMPORT_ERROR = "Couldn't import. Try again."

function matches(item: Scanned, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [item.name, item.plugin, item.description ?? '', originsLabel(item, false)].some((text) => text.toLowerCase().includes(q))
}

/** Only the draft fields: origins and `disabled` are scan-only and never saved. */
const toDraft = ({ type, plugin, name, description, argument_hint, transport }: Scanned): LibraryItemDraft => ({
  type,
  plugin,
  name,
  description,
  argument_hint,
  transport,
})

/**
 * "Import from Claude" (LMAN-AC8-AC11, AC13, AC16, AC17): reads the bridge's scan of your Claude setup on open, lists it as a tick
 * list (one group per plugin with ONE tick for all its commands, skills and connectors, then the items without a plugin), and copies the ticked items into
 * the Library once. Nothing is saved before Import. Mount it only in the bridge build (the page decides).
 */
export function ImportDialog({ open, rows, onClose }: Props) {
  return open ? <ImportBody rows={rows} onClose={onClose} /> : null
}

function ImportBody({ rows, onClose }: Omit<Props, 'open'>) {
  const [state, setState] = useState<Scan>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [problem, setProblem] = useState<string | null>(null)
  const importItems = useImportItems()

  useEffect(() => {
    const abort = new AbortController()
    scanLibrary(abort.signal).then(
      (scan) => setState({ status: 'ready', scan }),
      (err: unknown) => {
        if (!abort.signal.aborted) setState({ status: 'error', code: err instanceof BridgeError ? err.code : 'unreachable' })
      },
    )
    return () => abort.abort()
  }, [attempt])

  const inList = useMemo(() => new Set(rows.map(refKey)), [rows])
  const pending = importItems.isPending

  function retry() {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  function toggle(keys: string[], on: boolean) {
    setProblem(null)
    setSelected((prev) => {
      const next = new Set(prev)
      for (const key of keys) {
        if (on) next.add(key)
        else next.delete(key)
      }
      return next
    })
  }

  /** Ticks that still count: a key that became present while the dialog is open is neither counted nor sent. */
  const live = new Set([...selected].filter((key) => !inList.has(key)))

  async function submit(items: Scanned[]) {
    const drafts = items.filter((i) => live.has(refKey(i))).map(toDraft)
    setProblem(null)
    try {
      const added = await importItems.mutateAsync(drafts)
      toast.success(added.length === 0 ? 'Nothing new to import' : `Imported ${added.length} ${added.length === 1 ? 'item' : 'items'}`)
      onClose()
    } catch (err) {
      setProblem(err instanceof LibraryFullError ? err.message : IMPORT_ERROR)
    }
  }

  const ready = state.status === 'ready' ? state.scan : null
  const visible = ready ? ready.items.filter((i) => matches(i, query)) : []

  const entries: TickEntry[] = visible.map((item) => {
    const key = refKey(item)
    const exists = inList.has(key)
    return {
      key,
      type: item.type,
      plugin: item.plugin,
      name: item.name,
      detail: item.description || (item.transport ?? (item.origins.some((o) => o.scope === 'claude.ai') ? 'claude.ai connector' : null)),
      disabled: exists,
      present: exists,
      origin: originsLabel(item, false),
      originTitle: originsLabel(item, true),
      marks: item.disabled ? ['disabled'] : [],
    }
  })

  const hasClaudeAi = visible.some((i) => i.plugin === '' && i.type === 'mcp' && i.origins.some((o) => o.scope === 'claude.ai'))

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import from Claude</DialogTitle>
          <DialogDescription>Pick what to copy from your Claude setup. Nothing is saved until you press Import.</DialogDescription>
        </DialogHeader>

        {state.status === 'loading' && <p className="text-sm text-muted-foreground">Reading ~/.claude…</p>}

        {state.status === 'error' && (
          <p role="alert" className="text-sm">
            {state.code === 'claude_dir_not_found' ? 'Claude folder not found on this machine' : 'Bridge unreachable'}
          </p>
        )}

        {ready && ready.items.length === 0 && <p className="text-sm text-muted-foreground">Nothing found in your Claude setup</p>}

        {ready && ready.items.length > 0 && (
          <div className="grid gap-3">
            <Input aria-label="Search items" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="max-h-[50vh] space-y-4 overflow-y-auto pr-1">
              <ItemTickList entries={entries} selected={selected} onToggle={toggle} disabled={pending} sectionNotes={hasClaudeAi ? { mcp: CLAUDE_AI_NOTE } : undefined} />
              {visible.length === 0 && <p className="text-sm text-muted-foreground">No items match</p>}
            </div>
          </div>
        )}

        {ready && (ready.skipped.length > 0 || ready.truncated) && (
          <p className="text-xs text-muted-foreground">
            {ready.skipped.length > 0 &&
              `Some sources couldn't be read (${[...new Set(ready.skipped.map((s) => SOURCE_LABEL[s.source]))].join(', ')}). The rest is shown. `}
            {ready.truncated && `Only the first ${LIBRARY_MAX_ITEMS} items are shown.`}
          </p>
        )}

        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}

        <DialogFooter className="items-center">
          {ready && <span className="mr-auto text-sm text-muted-foreground">{`${live.size} selected`}</span>}
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          {state.status === 'error' && (
            <Button type="button" onClick={retry}>
              Retry
            </Button>
          )}
          {ready && (
            <Button type="button" disabled={live.size === 0 || pending} aria-busy={pending} onClick={() => void submit(ready.items)}>
              {pending ? 'Importing…' : 'Import'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

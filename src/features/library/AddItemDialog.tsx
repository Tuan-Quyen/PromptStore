import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { toast } from 'sonner'
import { refKey } from '@shared/library'
import { pluginItems, type Built } from '@shared/libraryFiles'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { buildCandidates, wantedFor, type SourceType } from './addSources'
import { readDropped, readPicked, type DropRead } from './dropFiles'
import { GithubError, readGithubRepo } from './github'
import { useSaveItems } from './hooks'
import { ItemTickList, type TickEntry } from './ItemTickList'
import { LibraryFullError, classify, type LibraryRow } from './model'

type Props = {
  open: boolean
  /** The Library as it is now: each candidate is New, Update or Unchanged against it. The 500 cap is checked by `useSaveItems`. */
  rows: readonly LibraryRow[]
  onClose: () => void
}

/** What was read (a drop, a picker or a GitHub repo) and whether its rows start ticked. */
type Preview = { built: Built[]; note: string | null; start: 'ticked' | 'unticked' }
type Failure = { message: string; retry: boolean }

const TYPES: { value: SourceType; label: string }[] = [
  { value: 'plugin', label: 'Plugin' },
  { value: 'skill', label: 'Skill' },
  { value: 'mcp', label: 'MCP' },
]
const DROP_HINT: Record<SourceType, string> = {
  plugin: 'Drop a plugin folder here',
  skill: 'Drop skill .md files or a folder here',
  mcp: 'Drop an .mcp.json file here',
}
const STATUS_LABEL = { new: 'New', update: 'Update', unchanged: 'Unchanged' } as const
const READ_ERROR = "Couldn't read the files. Try again."
const FETCH_ERROR = "Couldn't fetch the repository. Try again."
const SAVE_ERROR = "Couldn't save. Try again."

/** The directory picker is not in the DOM typings; React passes the attribute through. */
const FOLDER_ATTRS = { webkitdirectory: '' } as Record<string, string>

/**
 * "Add item" (LMAN-AC25, AC26, AC42, AC44): pick a type, drop a file or folder (or paste a public GitHub URL for a
 * plugin), review the preview, press Add. Names and descriptions come from the files' frontmatter; there is no form.
 * Nothing is saved before Add, and closing aborts any GitHub read. Works the same on every build (nothing here uses the bridge).
 */
export function AddItemDialog({ open, rows, onClose }: Props) {
  return open ? <AddBody rows={rows} onClose={onClose} /> : null
}

function AddBody({ rows, onClose }: Omit<Props, 'open'>) {
  const [type, setType] = useState<SourceType>('plugin')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const [failure, setFailure] = useState<Failure | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const save = useSaveItems()
  const pending = save.isPending
  // The read in flight: a newer read, a type switch or closing supersedes it (its result is dropped, its fetch aborted).
  const job = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)

  useEffect(() => () => controller.current?.abort(), [])

  function begin() {
    controller.current?.abort()
    const next = new AbortController()
    controller.current = next
    job.current += 1
    setFailure(null)
    setProblem(null)
    return { id: job.current, signal: next.signal }
  }

  function changeType(next: SourceType) {
    if (next === type) return
    controller.current?.abort()
    job.current += 1
    setType(next)
    setPreview(null)
    setSelected(new Set())
    setBusy(false)
    setFailure(null)
    setProblem(null)
  }

  function show(next: Preview) {
    const ticked = next.start === 'ticked' ? classify(next.built, rows).flatMap((c) => (c.status === 'new' || c.status === 'update' ? [refKey(c.item)] : [])) : []
    setPreview(next)
    setSelected(new Set(ticked))
  }

  async function ingest(reading: Promise<DropRead>) {
    const { id } = begin()
    const from = type
    setBusy(true)
    try {
      const read = await reading
      if (job.current === id) show({ built: buildCandidates(from, read), note: read.note, start: 'ticked' })
    } catch {
      if (job.current === id) setFailure({ message: READ_ERROR, retry: false })
    } finally {
      if (job.current === id) setBusy(false)
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault()
    setOver(false)
    if (pending) return
    // The browser empties `items` when the handler returns: `readDropped` takes the entries before its first await.
    void ingest(readDropped(event.dataTransfer.items, wantedFor(type)))
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (picked.length > 0) void ingest(readPicked(picked, wantedFor(type)))
  }

  async function fetchRepo() {
    if (url.trim() === '') return
    const { id, signal } = begin()
    setBusy(true)
    try {
      const repo = await readGithubRepo(url.trim(), signal)
      if (job.current !== id) return
      const invalid = repo.invalid.map((i): Built => ({ ok: false, name: i.name, reason: i.reason }))
      // A repo with several plugins starts unticked: the admin picks which plugins to add.
      show({ built: [...repo.plugins.flatMap(pluginItems), ...invalid], note: repo.note, start: repo.plugins.length >= 2 ? 'unticked' : 'ticked' })
    } catch (err) {
      if (job.current !== id) return
      if (err instanceof GithubError) {
        if (err.kind !== 'aborted') setFailure({ message: err.message, retry: err.retry })
      } else setFailure({ message: FETCH_ERROR, retry: true })
    } finally {
      if (job.current === id) setBusy(false)
    }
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

  const classified = useMemo(() => (preview ? classify(preview.built, rows) : []), [preview, rows])
  const entries: TickEntry[] = []
  const invalid: { name: string; reason: string }[] = []
  const notes = new Set<string>()
  if (preview?.note) notes.add(preview.note)
  for (const c of classified) {
    if (c.status === 'invalid') {
      invalid.push({ name: c.name, reason: c.reason })
      continue
    }
    if (c.note) notes.add(c.note)
    entries.push({
      key: refKey(c.item),
      type: c.item.type,
      plugin: c.item.plugin,
      name: c.item.name,
      detail: c.item.description ?? (c.item.type === 'mcp' ? c.item.transport : null),
      status: STATUS_LABEL[c.status],
      disabled: c.status === 'unchanged',
      present: c.status === 'unchanged',
    })
  }
  const chosen = classified.flatMap((c) => ((c.status === 'new' || c.status === 'update') && selected.has(refKey(c.item)) ? [c] : []))

  async function submit() {
    setProblem(null)
    try {
      await save.mutateAsync(chosen.map((c) => c.item))
      const added = chosen.filter((c) => c.status === 'new').length
      toast.success(`Added ${added}, updated ${chosen.length - added}`)
      onClose()
    } catch (err) {
      setProblem(err instanceof LibraryFullError ? err.message : SAVE_ERROR)
    }
  }

  const locked = busy || pending
  const filesPicker = type === 'skill' || type === 'mcp'
  const folderPicker = type === 'skill' || type === 'plugin'

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent
        className="sm:max-w-2xl"
        // A file dropped beside the zone must not make the browser open it and drop this dialog.
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Add item</DialogTitle>
          <DialogDescription>Pick a type and drop the files. Names and descriptions are read from them. Nothing is saved until you press Add.</DialogDescription>
        </DialogHeader>

        <RadioGroup aria-label="Type" className="flex gap-4" value={type} disabled={locked} onValueChange={(v) => changeType(v as SourceType)}>
          {TYPES.map(({ value, label }) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <RadioGroupItem value={value} aria-label={label} />
              {label}
            </label>
          ))}
        </RadioGroup>

        <div
          role="group"
          aria-label="Drop zone"
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          className={`grid justify-items-center gap-2 rounded-lg border border-dashed p-6 text-sm ${over ? 'border-primary bg-accent' : ''}`}
        >
          <p className="text-muted-foreground">{busy && !pending ? 'Reading…' : DROP_HINT[type]}</p>
          <div className="flex gap-2">
            {filesPicker && (
              <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => files.current?.click()}>
                Choose files
              </Button>
            )}
            {folderPicker && (
              <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => folder.current?.click()}>
                Choose folder
              </Button>
            )}
          </div>
          {filesPicker && (
            <input ref={files} type="file" multiple={type === 'skill'} accept={type === 'mcp' ? '.json' : '.md'} aria-label="Choose files" tabIndex={-1} className="sr-only" onChange={onPick} />
          )}
          {folderPicker && <input ref={folder} type="file" multiple aria-label="Choose folder" tabIndex={-1} className="sr-only" onChange={onPick} {...FOLDER_ATTRS} />}
        </div>

        {type === 'plugin' && (
          <div className="flex gap-2">
            <Input
              aria-label="GitHub URL"
              placeholder="Or paste a public GitHub URL"
              value={url}
              disabled={pending}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void fetchRepo()}
            />
            <Button type="button" variant="outline" disabled={locked || url.trim() === ''} onClick={() => void fetchRepo()}>
              Fetch
            </Button>
          </div>
        )}

        {failure && (
          <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
            <span>{failure.message}</span>
            {failure.retry && (
              <Button type="button" variant="outline" size="sm" onClick={() => void fetchRepo()}>
                Retry
              </Button>
            )}
          </div>
        )}

        {preview && (
          <div className="max-h-[40vh] overflow-y-auto pr-1">
            {entries.length === 0 && invalid.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing to add</p>
            ) : (
              <ItemTickList entries={entries} invalid={invalid} selected={selected} onToggle={toggle} disabled={pending} />
            )}
          </div>
        )}

        {[...notes].map((note) => (
          <p key={note} className="text-xs text-muted-foreground">
            {note}
          </p>
        ))}

        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}

        <DialogFooter className="items-center">
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={chosen.length === 0 || locked} aria-busy={pending} onClick={() => void submit()}>
            {pending ? 'Adding…' : `Add ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

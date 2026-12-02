import { Check } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { GeneratedFile, GenerationResult } from '@shared/generator'
import { refKey, type LibraryItemInput } from '@shared/library'
import { RefLabel, usedRefs } from '@/features/library'
import { MarkdownPreview } from '@/components/MarkdownPreview'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { RefineChat, type RefineTurn } from './RefineChat'
import { SaveToStoreDialog } from './SaveToStoreDialog'

export type ResultViewProps = {
  result: GenerationResult
  /** The Library items selected for this session (LIB-AC22). */
  libraryItems: readonly LibraryItemInput[]
  /** A refine turn is running: the editor is read-only and the chat shows progress. */
  refining: boolean
  canceling: boolean
  turns: readonly RefineTurn[]
  /** Why Send is disabled (the bridge is not OK, PROM-D7). */
  blockedReason?: string | null
  /** Alert for a failed refine turn, shown in the chat panel. */
  refineError?: ReactNode
  /** Sends the refine message with the CURRENT (possibly edited) text as the single file. */
  onRefine: (message: string, files: GeneratedFile[]) => void
  onCancelRefine: () => void
  onNewIdea: () => void
  /** Extra toolbar actions, between [New idea] and [Save to store]. */
  toolbarExtra?: ReactNode
}

/**
 * Generator result (S-Gen-Result): one prompt body in an editor and a preview, the Used / Not used panel of the
 * selected Library items (LIB-AC23), the refine chat and Save to store. Edits live in local state and are reset when
 * a new `result` arrives (a refine turn returned). No machine or bridge calls.
 */
export function ResultView({
  result,
  libraryItems,
  refining,
  canceling,
  turns,
  blockedReason,
  refineError,
  onRefine,
  onCancelRefine,
  onNewIdea,
  toolbarExtra,
}: ResultViewProps) {
  const file = result.files[0]
  const [text, setText] = useState(file.content)
  const [seen, setSeen] = useState(result)
  const [saving, setSaving] = useState(false)

  if (seen !== result) {
    setSeen(result)
    setText(file.content)
  }

  const used = useMemo(() => new Set(usedRefs(text, libraryItems).map(refKey)), [text, libraryItems])
  const current = useMemo<GeneratedFile[]>(() => [{ path: file.path, content: text }], [file.path, text])

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl leading-7 font-semibold tracking-tight">{result.name}</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={onNewIdea}>
            New idea
          </Button>
          {toolbarExtra}
          <Button type="button" disabled={refining} onClick={() => setSaving(true)}>
            Save to store
          </Button>
        </div>
      </div>
      {result.summary && <p className="text-sm text-muted-foreground">{result.summary}</p>}

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="result-editor" className="text-sm font-medium">
              Prompt
            </label>
            <Textarea
              id="result-editor"
              rows={14}
              spellCheck={false}
              className="min-h-64 resize-y font-mono"
              value={text}
              readOnly={refining}
              aria-busy={refining}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <section aria-label="Library items" className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-xs inset-shadow-glass">
            <h2 className="text-sm font-medium">Library items</h2>
            {libraryItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">No Library items selected.</p>
            ) : (
              <ul className="flex flex-col gap-1.5 text-sm">
                {libraryItems.map((item) => {
                  const isUsed = used.has(refKey(item))
                  return (
                    <li key={refKey(item)} className="flex min-w-0 items-center gap-2">
                      <RefLabel reference={item} className={isUsed ? undefined : 'text-muted-foreground'} />
                      <span
                        className={
                          isUsed
                            ? 'ml-auto inline-flex shrink-0 items-center gap-1 font-medium'
                            : 'ml-auto shrink-0 text-muted-foreground'
                        }
                      >
                        {isUsed && <Check aria-hidden="true" className="size-3.5" />}
                        {isUsed ? 'Used' : 'Not used'}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
          <RefineChat
            turns={turns}
            running={refining}
            canceling={canceling}
            error={refineError}
            blockedReason={blockedReason}
            onSend={(message) => onRefine(message, current)}
            onCancel={onCancelRefine}
          />
        </div>
        <section aria-label="Preview" className="min-w-0 rounded-lg border bg-card p-4 shadow-xs inset-shadow-glass">
          <MarkdownPreview content={text} />
        </section>
      </div>

      {saving && (
        <SaveToStoreDialog name={result.name} files={current} libraryItems={libraryItems} onClose={() => setSaving(false)} />
      )}
    </div>
  )
}

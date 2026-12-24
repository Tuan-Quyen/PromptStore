import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MAX_FILE_CONTENT, type GeneratedFile, type GenerationResult } from "@shared/generator";
import { callLine, type LinkRef } from "@shared/library";
import { MarkdownPreview } from "@/components/MarkdownPreview";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { RefineChat, type RefineTurn } from "./RefineChat";
import { SaveToStoreDialog } from "./SaveToStoreDialog";
import { InstalledToolsUsed } from "./InstalledToolsUsed";
import { withoutLine } from "./links";

const TOO_LONG = `The prompt is too long. The limit is ${MAX_FILE_CONTENT.toLocaleString("en-US")} characters. Delete some text to save it or ask for changes.`;

export type ResultViewProps = {
  result: GenerationResult;
  /** The installed items the Generator linked for the idea (ADR-0023). */
  links: readonly LinkRef[];
  /** A refine turn is running: the editor is read-only and the chat shows progress. */
  refining: boolean;
  canceling: boolean;
  turns: readonly RefineTurn[];
  /** Why Send is disabled (the bridge is not OK, PROM-D7). */
  blockedReason?: string | null;
  /** Alert for a failed refine turn, shown in the chat panel. */
  refineError?: ReactNode;
  /** Sends the refine message with the CURRENT (possibly edited) text as the single file. */
  onRefine: (message: string, files: GeneratedFile[]) => void;
  onCancelRefine: () => void;
  onNewIdea: () => void;
  /** The generator session: Save to store links the prompt to it and later saves update that prompt (GLINK). */
  sessionId?: string;
  /** Extra toolbar actions, between [New idea] and [Save to store]. */
  toolbarExtra?: ReactNode;
};

/**
 * Generator result (S-Gen-Result): one prompt body in an editor and a preview, the
 * installed tools used (their call lines), the refine chat and Save to store. Edits live in local state and are reset when
 * a new `result` arrives (a refine turn returned). No machine or bridge calls.
 */
export function ResultView({
  result,
  links,
  refining,
  canceling,
  turns,
  blockedReason,
  refineError,
  onRefine,
  onCancelRefine,
  onNewIdea,
  sessionId,
  toolbarExtra,
}: ResultViewProps) {
  const file = result.files[0];
  const [text, setText] = useState(file.content);
  const [seen, setSeen] = useState(result);
  const [saving, setSaving] = useState(false);
  const saveButton = useRef<HTMLButtonElement | null>(null);

  const tooLong = text.length > MAX_FILE_CONTENT;

  if (seen !== result) {
    setSeen(result);
    setText(file.content);
  }

  const current = useMemo<GeneratedFile[]>(
    () => [{ path: file.path, content: text }],
    [file.path, text],
  );

  // The list mirrors the text: a link shows only while its exact line is in the editor, and only those are saved as references.
  const shownLinks = useMemo(() => {
    const lines = new Set(text.split("\n"));
    return links.filter((link) => lines.has(callLine(link)));
  }, [links, text]);
  const removeFocus = useRef<number | null>(null);
  useEffect(() => {
    const at = removeFocus.current;
    if (at === null) return;
    removeFocus.current = null;
    const rows = document.querySelectorAll<HTMLElement>("[data-installed-remove]");
    (rows[Math.min(at, rows.length - 1)] ?? document.getElementById("result-editor"))?.focus();
  }, [shownLinks]);
  const removeLink = (link: LinkRef) => {
    removeFocus.current = shownLinks.findIndex((l) => callLine(l) === callLine(link));
    setText((t) => withoutLine(t, callLine(link)));
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl leading-7 font-semibold tracking-tight">
          {result.name}
        </h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={onNewIdea}>
            New idea
          </Button>
          {toolbarExtra}
          <Button
            ref={saveButton}
            type="button"
            disabled={refining || tooLong}
            onClick={() => setSaving(true)}
          >
            Save to store
          </Button>
        </div>
      </div>
      {result.summary && (
        <p className="text-sm text-muted-foreground">{result.summary}</p>
      )}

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
              aria-invalid={tooLong}
              aria-describedby={tooLong ? "result-editor-error" : undefined}
              onChange={(e) => setText(e.target.value)}
            />
            {tooLong && (
              <p id="result-editor-error" className="text-sm text-destructive">
                {TOO_LONG}
              </p>
            )}
          </div>
          <InstalledToolsUsed links={shownLinks} removeDisabled={refining} onRemove={removeLink} />
          <RefineChat
            turns={turns}
            running={refining}
            canceling={canceling}
            error={refineError}
            blockedReason={blockedReason ?? (tooLong ? "Shorten the prompt to send." : null)}
            onSend={(message) => onRefine(message, current)}
            onCancel={onCancelRefine}
          />
        </div>
        <section
          aria-label="Preview"
          className="min-w-0 rounded-lg border bg-card p-4 shadow-xs inset-shadow-glass"
        >
          <MarkdownPreview content={text} />
        </section>
      </div>

      {saving && (
        <SaveToStoreDialog
          name={result.name}
          files={current}
          links={shownLinks}
          category={result.category}
          tags={result.tags}
          sessionId={sessionId}
          onClose={() => setSaving(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            saveButton.current?.focus();
          }}
        />
      )}
    </div>
  );
}

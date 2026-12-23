import { useId, useMemo, useState } from 'react'
import { CopyButton } from '@/components/CopyButton'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { parseTemplate, renderTemplate, unfilledVariables } from '@/features/prompts/template/template'
import { TemplatePreview } from '@/features/prompts/template/TemplatePreview'
import { VariableForm } from '@/features/prompts/template/VariableForm'
import { copiedMessage } from '@/features/library'
import { readVariableMeta } from './template/variableMeta'
import type { PromptListItem } from './api'

type Props = {
  prompt: PromptListItem
  /** Missing Library references of the prompt, for the Copy toast (LIB-AC17). */
  missing: number
  onOpenChange: (open: boolean) => void
  /** Where focus goes on close: the card, since the dialog is opened by state and not by a `DialogTrigger`. */
  onCloseAutoFocus: (event: Event) => void
}

/**
 * Quick use of a template from the list (PQU-AC2..AC4): the variable form and live preview in a dialog; Copy
 * puts the rendered text on the clipboard and closes. The parent mounts it only while open, so values start empty on
 * every open. A denied clipboard keeps it open with the values (PQU-E1); an unfilled variable only warns (PQU-E2).
 */
export function QuickUseDialog({ prompt, missing, onOpenChange, onCloseAutoFocus }: Props) {
  const [values, setValues] = useState<Record<string, string>>({})
  const variables = useMemo(() => parseTemplate(prompt.content), [prompt.content])
  const meta = useMemo(() => readVariableMeta(prompt.variables), [prompt.variables])
  const rendered = useMemo(() => renderTemplate(prompt.content, values), [prompt.content, values])
  const unfilled = useMemo(() => unfilledVariables(prompt.content, values), [prompt.content, values])
  const blank = rendered.trim() === ''
  const blankId = useId()

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[calc(100svh-4rem)] flex-col gap-0 p-0 sm:max-w-4xl"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader className="border-b px-6 py-4 pr-12">
          <DialogTitle className="text-base leading-6 [overflow-wrap:anywhere]">{prompt.title}</DialogTitle>
          <DialogDescription>Fill in the variables, then copy the result.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 grid-cols-2">
          <section aria-label="Variables" className="min-h-0 min-w-0 overflow-y-auto p-6">
            <VariableForm
              variables={variables}
              meta={meta}
              values={values}
              onChange={(name, value) => setValues((current) => ({ ...current, [name]: value }))}
              onReset={() => setValues({})}
            />
          </section>
          <section aria-label="Preview" className="min-h-0 min-w-0 overflow-y-auto border-l p-6">
            <TemplatePreview content={prompt.content} values={values} unfilled={unfilled} />
          </section>
        </div>
        <DialogFooter className="border-t px-6 py-4">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancel
            </Button>
          </DialogClose>
          {/* Always mounted, so the reason is announced when Copy becomes disabled. */}
          <p id={blankId} aria-live="polite" className={blank ? 'self-center text-sm text-muted-foreground' : 'sr-only'}>
            {blank ? 'Nothing to copy: the result is empty.' : ''}
          </p>
          <CopyButton
            variant="default"
            text={rendered}
            label={`Copy "${prompt.title.trim()}"`}
            disabled={blank}
            aria-describedby={blank ? blankId : undefined}
            message={copiedMessage(missing)}
            onCopied={() => onOpenChange(false)}
          >
            Copy
          </CopyButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

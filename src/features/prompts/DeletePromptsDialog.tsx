import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { PromptListItem } from './api'
import { useDeletePrompts } from './hooks'

const NAMED = 5

type Props = {
  prompts: Pick<PromptListItem, 'id' | 'title' | 'is_template'>[]
  /** Called with the ids that are gone, after a full or a partial delete. */
  onDeleted: (ids: string[]) => void
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

const promptsLabel = (n: number) => `${n} prompt${n === 1 ? '' : 's'}`

/**
 * Bulk delete confirm (UISET-AC1): count and up to 5 names, Cancel has focus. All deleted: toast and close. Any
 * failure: the dialog stays with an error toast, the deleted ones are reported through `onDeleted` and the rest
 * remain for another try.
 */
export function DeletePromptsDialog({ prompts, onDeleted, onClose, onCloseAutoFocus }: Props) {
  const remove = useDeletePrompts()
  const total = prompts.length
  const anyTemplate = prompts.some((p) => p.is_template)

  async function confirm() {
    let result
    try {
      result = await remove.mutateAsync(prompts.map((p) => p.id))
    } catch {
      toast.error("Couldn't delete the prompts. Try again.")
      return
    }
    if (result.deleted.length) onDeleted(result.deleted)
    if (result.failed.length === 0) {
      toast.success(`Deleted ${promptsLabel(result.deleted.length)}`)
      onClose()
    } else if (result.deleted.length === 0) {
      toast.error("Couldn't delete the prompts. Try again.")
    } else {
      toast.error(
        `Deleted ${result.deleted.length} of ${promptsLabel(total)}. ${result.failed.length} couldn't be deleted and are still selected. Try again.`,
      )
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{`Delete ${promptsLabel(total)}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {anyTemplate
              ? "This can't be undone. Prompts created from these templates are kept."
              : "This can't be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-sm [overflow-wrap:anywhere]">
          {prompts.slice(0, NAMED).map((p) => (
            <li key={p.id}>{p.title}</li>
          ))}
          {total > NAMED && <li className="list-none text-muted-foreground">{`and ${total - NAMED} more`}</li>}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            aria-busy={remove.isPending}
            onClick={() => void confirm()}
          >
            {remove.isPending ? 'Deleting…' : `Delete ${promptsLabel(total)}`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

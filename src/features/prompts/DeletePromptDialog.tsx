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
import { useDeletePrompt } from './hooks'

type Props = {
  prompt: Pick<PromptListItem, 'id' | 'title' | 'is_template'>
  /** Called after the prompt is gone (the editor leaves its page here). */
  onDeleted?: (id: string) => void
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

/**
 * Delete confirm (PROM-AC12, AC13): names the prompt, Cancel keeps it and has focus. A failure closes the dialog
 * with an error toast and the prompt stays (PROM-D19).
 */
export function DeletePromptDialog({ prompt, onDeleted, onClose, onCloseAutoFocus }: Props) {
  const remove = useDeletePrompt()

  async function confirm() {
    try {
      await remove.mutateAsync(prompt.id)
    } catch {
      toast.error("Couldn't delete prompt. Try again.")
      onClose()
      return
    }
    toast.success('Prompt deleted')
    onDeleted?.(prompt.id)
    onClose()
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{`Delete "${prompt.title}"?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {prompt.is_template ? "This can't be undone. Prompts created from it are kept." : "This can't be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            aria-busy={remove.isPending}
            onClick={() => void confirm()}
          >
            {remove.isPending ? 'Deleting…' : 'Delete prompt'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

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
import { useRemoveLibraryItems } from './hooks'
import type { LibraryRow } from './model'

const NAMED = 5
const ERROR_COPY = "Couldn't delete. Try again."

type Props = {
  /** What the user picked. */
  items: readonly LibraryRow[]
  /** Called with the ids that are gone, after a full or a partial delete. */
  onDeleted: (ids: string[]) => void
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

/**
 * Delete from the Library, for one row or a selection (LMAN-AC6): one confirm, Cancel has focus. Prompts keep their
 * text and show the item as missing. All deleted: toast and close. Any failure: the dialog stays with an error toast,
 * the deleted ones go through `onDeleted` and the rest remain for another try.
 */
export function DeleteLibraryItemsDialog({ items, onDeleted, onClose, onCloseAutoFocus }: Props) {
  const remove = useRemoveLibraryItems()
  const ids = [...new Set(items.map((item) => item.id))]
  const many = items.length > 1
  const them = many ? 'them' : 'it'

  async function confirm() {
    let result
    try {
      result = await remove.mutateAsync({ ids })
    } catch {
      toast.error(ERROR_COPY)
      return
    }
    if (result.deleted.length) onDeleted(result.deleted)
    if (result.failed.length === 0) {
      toast.success(many ? `Deleted ${result.deleted.length} items from the Library` : 'Deleted from Library')
      onClose()
    } else if (result.deleted.length === 0) {
      toast.error(ERROR_COPY)
    } else {
      toast.error(
        `Deleted ${result.deleted.length} of ${ids.length} items. ${result.failed.length} couldn't be deleted and are still selected. Try again.`,
      )
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">
            {many ? `Delete ${items.length} items from the Library?` : `Delete "${items[0]?.name}" from the Library?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            <span className="block">{`Prompts that use ${them} keep their text and show ${them} as missing.`}</span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {many && (
          <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-sm [overflow-wrap:anywhere]">
            {items.slice(0, NAMED).map((item) => (
              <li key={item.id}>{item.name}</li>
            ))}
            {items.length > NAMED && <li className="list-none text-muted-foreground">{`and ${items.length - NAMED} more`}</li>}
          </ul>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            aria-busy={remove.isPending}
            onClick={() => void confirm()}
          >
            {remove.isPending ? 'Deleting…' : many ? `Delete ${items.length} items` : 'Delete from Library'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

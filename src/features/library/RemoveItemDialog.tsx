import { useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useRemoveLibraryItem } from './hooks'
import type { LibraryRow } from './model'

type Props = {
  row: Pick<LibraryRow, 'id' | 'type' | 'name' | 'plugin' | 'marketplace'>
  /** For a plugin: how many commands, skills and connectors go with it. */
  childCount?: number
  /** Called once the item is gone (zero rows removed counts: it was already gone). */
  onRemoved: (id: string) => void
}

function childrenSentence(count: number): string {
  return count === 1
    ? 'Its 1 command, skill or connector is removed too.'
    : `Its ${count} commands, skills and connectors are removed too.`
}

/**
 * "Remove from Library" with its confirm (LIB-AC28, BR-10). The trigger is part of it, so Cancel and Esc put focus
 * back on the button. A failure keeps the dialog open with an error toast.
 */
export function RemoveItemDialog({ row, childCount = 0, onRemoved }: Props) {
  const [open, setOpen] = useState(false)
  const remove = useRemoveLibraryItem()

  async function confirm() {
    try {
      await remove.mutateAsync(row)
    } catch {
      toast.error("Couldn't remove the item. Try again.")
      return
    }
    toast.success('Removed from Library')
    setOpen(false)
    onRemoved(row.id)
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !remove.isPending && setOpen(next)}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" className="border-destructive text-destructive hover:text-destructive">
          Remove from Library
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">{`Remove "${row.name}" from the Library?`}</AlertDialogTitle>
          <AlertDialogDescription>
            Prompts that use it keep their text and show it as missing.
            {row.type === 'plugin' && childCount > 0 && ` ${childrenSentence(childCount)}`}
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
            {remove.isPending ? 'Removing…' : 'Remove from Library'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

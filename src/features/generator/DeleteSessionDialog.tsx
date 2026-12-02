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
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { deleteSession } from './api'

type Props = {
  session: { id: string }
  /** The intent excerpt shown in the title. */
  excerpt: string
  /** Called after the session is gone (zero rows deleted counts, PROM-E22). */
  onDeleted: (id: string) => void
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

/**
 * Delete confirm (PROM-AC63): names the session, Cancel keeps it. A failure closes the dialog with an error
 * toast and the row stays. Prompts saved from the session are not touched.
 */
export function DeleteSessionDialog({ session, excerpt, onDeleted, onClose, onCloseAutoFocus }: Props) {
  const [pending, setPending] = useState(false)

  async function confirm() {
    setPending(true)
    try {
      await deleteSession(session.id)
    } catch {
      setPending(false)
      toast.error("Couldn't delete session. Try again.")
      onClose()
      return
    }
    toast.success('Session deleted')
    onDeleted(session.id)
    onClose()
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">{`Delete session "${excerpt}"?`}</AlertDialogTitle>
          <AlertDialogDescription>This can't be undone. Prompts saved from it are kept.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            aria-busy={pending}
            onClick={() => void confirm()}
          >
            {pending ? 'Deleting…' : 'Delete session'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

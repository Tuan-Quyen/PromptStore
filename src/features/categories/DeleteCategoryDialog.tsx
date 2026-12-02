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
import { toUserMessage } from '@/lib/errors'
import type { Category } from './api'
import { useDeleteCategory, usePromptCount } from './hooks'

type Props = {
  category: Category
  /** Called after the category is gone, so the caller can reset a filter that pointed at it (PROM-E20). */
  onDeleted: (category: Category) => void
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

const plural = (n: number) => `${n} ${n === 1 ? 'prompt' : 'prompts'}`

/** Delete confirm (PROM-AC22): states how many prompts move to Other; Delete waits for the count (PROM-D19). */
export function DeleteCategoryDialog({ category, onDeleted, onClose, onCloseAutoFocus }: Props) {
  const count = usePromptCount(category.id)
  const remove = useDeleteCategory()
  const counted = count.isSuccess ? count.data : null

  let consequence: string
  if (count.isError) consequence = "Couldn't count prompts in this category."
  else if (counted === null) consequence = 'Counting prompts…'
  else if (counted === 0) consequence = 'No prompts are in this category.'
  else consequence = `${plural(counted)} will move to Other.`

  async function confirm() {
    if (counted === null) return
    try {
      await remove.mutateAsync(category.id)
    } catch (err) {
      toast.error(toUserMessage(err, "Couldn't delete the category. Try again.")) // dialog stays open
      return
    }
    toast.success(counted > 0 ? `Category deleted. ${plural(counted)} moved to Other.` : 'Category deleted.')
    onDeleted(category)
    onClose()
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{`Delete category "${category.name}"?`}</AlertDialogTitle>
          <AlertDialogDescription>{consequence}</AlertDialogDescription>
        </AlertDialogHeader>
        {count.isError && (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => void count.refetch()}>
              Retry
            </Button>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={counted === null || remove.isPending}
            aria-busy={remove.isPending}
            onClick={() => void confirm()}
          >
            {remove.isPending ? 'Deleting…' : 'Delete category'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

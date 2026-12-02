import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { classifyError, toUserMessage } from '@/lib/errors'
import type { Category } from './api'
import { findDuplicate } from './helpers'
import { useCreateCategory, useRenameCategory } from './hooks'
import { categoryFormSchema, DUPLICATE_MESSAGE, type CategoryFormValues } from './schema'

type Props = {
  /** `rename` needs `category`. Mount the dialog only while it is open: the form state resets with it. */
  mode: 'create' | 'rename'
  category?: Category
  /** Loaded categories, for the instant duplicate check (the unique index is the authority, PROM-E10). */
  categories: readonly Category[]
  onClose: () => void
  /** Where focus goes after close; the opener may be gone. */
  onCloseAutoFocus?: (event: Event) => void
}

const COPY = {
  create: {
    title: 'New category',
    submit: 'Create',
    busy: 'Creating…',
    done: 'Category created',
    fail: "Couldn't create the category. Try again.",
  },
  rename: {
    title: 'Rename category',
    submit: 'Rename',
    busy: 'Renaming…',
    done: 'Category renamed',
    fail: "Couldn't rename the category. Try again.",
  },
} as const

/** Create and rename dialog (PROM-AC20, AC21, E10): RHF + Zod, trimmed 1-40 chars, duplicate refused. */
export function CategoryDialog({ mode, category, categories, onClose, onCloseAutoFocus }: Props) {
  const copy = COPY[mode]
  const form = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: { name: category?.name ?? '' },
  })
  const create = useCreateCategory()
  const rename = useRenameCategory()
  const pending = create.isPending || rename.isPending

  async function onSubmit({ name }: CategoryFormValues) {
    // `name` is the trimmed value from the schema. Same name as now: nothing to save (PROM-D21).
    if (mode === 'rename' && category && name === category.name) {
      onClose()
      return
    }
    if (findDuplicate(name, categories, category?.id)) {
      form.setError('name', { message: DUPLICATE_MESSAGE }, { shouldFocus: true })
      return
    }
    try {
      if (mode === 'rename' && category) await rename.mutateAsync({ id: category.id, name })
      else await create.mutateAsync(name)
    } catch (err) {
      if (classifyError(err) === 'duplicate') form.setError('name', { message: DUPLICATE_MESSAGE }, { shouldFocus: true })
      else toast.error(toUserMessage(err, copy.fail)) // dialog stays open, input kept
      return
    }
    toast.success(copy.done)
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>Use 1 to 40 characters. Names are not case sensitive.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input autoComplete="off" readOnly={pending} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending} aria-busy={pending}>
                {pending ? copy.busy : copy.submit}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

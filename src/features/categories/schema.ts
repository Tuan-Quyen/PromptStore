import { z } from 'zod'

export const CATEGORY_NAME_MAX = 40

/** Trimmed 1-40 chars (PROM-AC20, AC21); the trimmed value is what reaches the DB (M1 dba F5). */
export const categoryFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(CATEGORY_NAME_MAX, 'Use 40 characters or fewer'),
})
export type CategoryFormValues = z.infer<typeof categoryFormSchema>

export const DUPLICATE_MESSAGE = 'Category already exists'

import type { InboxDraft } from '@shared/inbox'
import type { Category } from '@/features/categories'
import type { PromptInput } from '@/features/prompts/api'

/** Category id for a draft: its name matched case-insensitively after trim, else "Other", else none. */
export function categoryIdFor(name: string | undefined, categories: readonly Category[]): string | null {
  const wanted = name?.trim().toLowerCase()
  const match = wanted ? categories.find((c) => c.name.trim().toLowerCase() === wanted) : undefined
  return (match ?? categories.find((c) => c.is_system))?.id ?? null
}

/** The prompt row a draft becomes (no refs: a draft names no Library item; title trimmed like the editor does). */
export function toPromptInput(draft: InboxDraft, categories: readonly Category[]): PromptInput {
  return {
    title: draft.title.trim(),
    description: draft.description.trim(),
    category_id: categoryIdFor(draft.category, categories),
    is_template: draft.isTemplate,
    content: draft.content,
  }
}

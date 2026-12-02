import { FileQuestion } from 'lucide-react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router'
import { PageHeader } from '@/app/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCategories } from '@/features/categories'
import { isUuid } from './helpers'
import { usePrompt } from './hooks'
import { PromptEditor } from './PromptEditor'

function EditorSkeleton() {
  return (
    <>
      <PageHeader title="Edit prompt" />
      <div className="flex-1 space-y-4 p-6" aria-busy="true">
        <span className="sr-only">Loading prompt…</span>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </>
  )
}

/**
 * One screen for both routes: the same `PromptEditor` element stays at the same place when a created prompt moves
 * from `/prompts/new` to `/prompts/:id`, so the form is not rebuilt and nothing flashes (PROM-D3).
 */
function EditorScreen({ id }: { id: string | undefined }) {
  const [params] = useSearchParams()
  const { status, categories } = useCategories()
  // A malformed id cannot exist: no request (Postgres would answer 22P02, which is not "not found").
  const valid = id !== undefined && isUuid(id)
  const query = usePrompt(id ?? '', valid)

  if (id !== undefined) {
    if (!valid || (query.isSuccess && !query.data)) {
      return (
        <>
          <PageHeader title="Edit prompt" />
          <EmptyState
            icon={FileQuestion}
            title="Prompt not found"
            action={
              <Button asChild>
                <Link to="/prompts">Back to prompts</Link>
              </Button>
            }
          />
        </>
      )
    }
    if (query.isError && !query.data) {
      return (
        <>
          <PageHeader title="Edit prompt" />
          <div className="p-6">
            <ErrorState
              title="Couldn't load prompt"
              description="Check your connection and try again."
              onRetry={() => void query.refetch()}
              retrying={query.isFetching}
            />
          </div>
        </>
      )
    }
    if (!query.data) return <EditorSkeleton />
    return <PromptEditor row={query.data} />
  }

  // The `?category=` default (PROM-D20) is checked against the loaded list, so wait for it; a failed load only drops the default.
  if (status === 'seeding' || status === 'loading') return <EditorSkeleton />
  const requested = params.get('category')
  const category = requested && categories.some((c) => c.id === requested) ? requested : null
  return <PromptEditor row={null} defaultCategoryId={category} />
}

/**
 * `/prompts/new` and `/prompts/:id` (S-Editor). Each state of the matrix has its own branch: loading, load error
 * with Retry, not found, then the editor. The `key` makes `/prompts/new` -> `/prompts/:id` a fresh editor, except
 * right after a create, which asks to keep the editor (`state.keepEditor`).
 */
export function PromptEditorPage() {
  const { id } = useParams()
  const location = useLocation()
  const keep = (location.state as { keepEditor?: unknown } | null)?.keepEditor === true
  return <EditorScreen key={keep ? 'new' : (id ?? 'new')} id={id} />
}

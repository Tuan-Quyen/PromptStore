import { Icon } from '@/components/Icon'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

/** Public 404 (PROM-AC5): unknown paths, and every route M1 does not register yet. */
export function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 bg-sidebar p-6 text-center">
      <div className="grid size-10 place-items-center rounded-lg border bg-card shadow-xs">
        <Icon name="file-question-mark" aria-hidden="true" className="size-5 text-muted-foreground" />
      </div>
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">This page doesn't exist.</p>
      <Button asChild>
        <Link to="/prompts">Go to prompts</Link>
      </Button>
    </main>
  )
}

import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'

type Props = {
  /** Current page, 1-based. */
  page: number
  pageCount: number
  onPageChange: (page: number) => void
}

/** Pager below a list: Previous page, "Page N of M", Next page. Renders nothing for a single page. */
export function Pager({ page, pageCount, onPageChange }: Props) {
  if (pageCount <= 1) return null
  return (
    <nav aria-label="Pagination" className="flex items-center justify-center gap-3 py-4">
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <Icon name="chevron-left" play="hover" aria-hidden="true" />
      </Button>
      <span aria-current="page" className="text-sm text-muted-foreground tabular-nums">
        Page {page} of {pageCount}
      </span>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label="Next page"
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
      >
        <Icon name="chevron-right" play="hover" aria-hidden="true" />
      </Button>
    </nav>
  )
}

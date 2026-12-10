import type { ReactNode } from 'react'

type Props = {
  title: string
  /** One muted line under the title. */
  description?: ReactNode
  /** Rendered before the title (the Back button on editor and builder). */
  leading?: ReactNode
  actions?: ReactNode
}

/**
 * Header row (DESIGN Layout): the one H1 left, actions right. `tabIndex={-1}` lets the shell move
 * focus here on a route change.
 */
export function PageHeader({ title, description, leading, actions }: Props) {
  return (
    <header className="animate-in fade-in-0 duration-(--motion-duration-base) flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-4 border-b px-6 py-3">
      <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
        {leading}
        <div className="min-w-0">
          <h1 tabIndex={-1} className="truncate text-xl leading-7 font-semibold tracking-tight outline-none">
            {title}
          </h1>
          {description && <p className="truncate text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
    </header>
  )
}

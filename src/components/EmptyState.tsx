import type { ReactNode } from 'react'
import { Icon, type IconName } from '@/components/Icon'
import { cn } from '@/lib/utils'

type Props = {
  icon: IconName
  /** One line: why it is empty. */
  title: string
  /** One line: what to do. */
  hint?: string
  /** The one action button (or link). */
  action?: ReactNode
  className?: string
}

/** DESIGN.md "Empty state": 40 px bordered tile with muted 20 px icon, title, hint, one action. */
export function EmptyState({ icon, title, hint, action, className }: Props) {
  return (
    <div className={cn('flex flex-col items-center gap-3 px-4 py-16 text-center', className)}>
      <div className="grid size-10 place-items-center rounded-lg border bg-card shadow-xs inset-shadow-glass">
        <Icon name={icon} aria-hidden="true" className="size-5 text-muted-foreground" />
      </div>
      <h2 className="text-sm font-semibold">{title}</h2>
      {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}

import { Star } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Props = Omit<ComponentProps<typeof Button>, 'onClick' | 'children' | 'aria-label' | 'aria-pressed'> & {
  /** Current favorite state. Controlled: the caller applies the optimistic update and the revert (PROM-AC15). */
  pressed: boolean
  /** Prompt title used in the accessible name. */
  title: string
  /** Called with the requested next state. */
  onToggle: (next: boolean) => void
}

/** Star button with `aria-pressed`; name "Add "<title>" to favorites" / "Remove "<title>" from favorites". */
export function FavoriteToggle({ pressed, title, onToggle, className, ...props }: Props) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-pressed={pressed}
      aria-label={pressed ? `Remove "${title}" from favorites` : `Add "${title}" to favorites`}
      onClick={() => onToggle(!pressed)}
      className={className}
      {...props}
    >
      <Star aria-hidden="true" className={cn(pressed && 'fill-current')} />
    </Button>
  )
}

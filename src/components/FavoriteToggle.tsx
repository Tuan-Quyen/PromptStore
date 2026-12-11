import { Icon } from '@/components/Icon'
import { useState, type ComponentProps } from 'react'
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

/** Heart button with `aria-pressed`; name "Add "<title>" to favorites" / "Remove "<title>" from favorites". */
export function FavoriteToggle({ pressed, title, onToggle, className, ...props }: Props) {
  // Pop only when the user presses it on, never on mount or when the parent flips `pressed` (undo, refetch).
  const [popped, setPopped] = useState(false)
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-pressed={pressed}
      aria-label={pressed ? `Remove "${title}" from favorites` : `Add "${title}" to favorites`}
      onClick={() => {
        setPopped(!pressed)
        onToggle(!pressed)
      }}
      className={className}
      {...props}
    >
      <Icon
        name="heart"
        variant={pressed ? 'filled' : 'outline'}
        play="hover"
        aria-hidden="true"
        className={cn(
          pressed
            ? 'text-icon-pink'
            : 'text-muted-foreground hover:text-icon-pink',
          pressed && popped && 'motion-pop'
        )}
      />
    </Button>
  )
}

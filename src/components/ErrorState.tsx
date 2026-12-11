import { Icon } from '@/components/Icon'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

type Props = {
  /** What failed, e.g. "Couldn't load prompts". Never raw stderr, a stack or a token. */
  title: string
  /** What to do next. */
  description?: string
  /** Shows the Retry button. */
  onRetry?: () => void
  retryLabel?: string
  /** Retry in flight: button disabled and `aria-busy`. */
  retrying?: boolean
  className?: string
}

/** DESIGN.md "Error state (panel)": destructive Alert with a Retry button; the page keeps the user's input. */
export function ErrorState({ title, description, onRetry, retryLabel = 'Retry', retrying = false, className }: Props) {
  return (
    <Alert variant="destructive" className={className}>
      <Icon name="circle-exclamation-point" aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      {(description || onRetry) && (
        <AlertDescription className="gap-3">
          {description && <p>{description}</p>}
          {onRetry && (
            <Button type="button" variant="outline" size="sm" disabled={retrying} aria-busy={retrying} onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
        </AlertDescription>
      )}
    </Alert>
  )
}

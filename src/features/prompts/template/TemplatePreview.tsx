import { Icon } from '@/components/Icon'
import { Alert, AlertTitle } from '@/components/ui/alert'
import { toSegments, unfilledMessage } from './preview'

type Props = { content: string; values: Record<string, string>; unfilled: string[] }

/**
 * Live preview as plain text, exactly what Copy puts on the clipboard (PROM-AC24, AC28). Unfilled placeholders are
 * highlighted with a dashed underline and listed by name in the warning, never by color alone.
 */
export function TemplatePreview({ content, values, unfilled }: Props) {
  const segments = toSegments(content, values)
  return (
    <div className="flex flex-col gap-4">
      {unfilled.length > 0 && (
        <Alert variant="warning" role="status" aria-live="polite">
          <Icon name="triangle-exclamation-point" aria-hidden="true" />
          <AlertTitle>{unfilledMessage(unfilled)}</AlertTitle>
        </Alert>
      )}
      <div data-testid="builder-preview" className="text-sm leading-relaxed break-words whitespace-pre-wrap">
        {segments.map((s, i) =>
          s.unfilled ? (
            <mark
              key={i}
              className="rounded-sm bg-warning/15 text-foreground underline decoration-warning decoration-dashed underline-offset-4"
            >
              {s.text}
            </mark>
          ) : (
            <span key={i}>{s.text}</span>
          ),
        )}
      </div>
    </div>
  )
}

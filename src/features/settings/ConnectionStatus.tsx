import { CircleAlert, CircleCheck, Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Tone = 'idle' | 'busy' | 'success' | 'error'

/** The one `role="status"` live region of a connect dialog: announces Connecting / Connected / the error. */
export function ConnectionStatus({ tone, children }: { tone: Tone; children?: ReactNode }) {
  if (tone === 'idle') return <div role="status" />
  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-2 rounded-md border bg-card px-3 py-2 text-sm',
        tone === 'error' && 'border-destructive/50 text-destructive',
      )}
    >
      {tone === 'busy' && <Loader2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 animate-spin" />}
      {tone === 'success' && (
        <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 animate-in zoom-in-80 duration-200" />
      )}
      {tone === 'error' && <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
      <span>{children}</span>
    </div>
  )
}

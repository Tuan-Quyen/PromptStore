import { Icon } from '@/components/Icon'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ICON_TONE } from '@/lib/iconTone'
import { cn } from '@/lib/utils'

const COPIED_MS = 2000

/**
 * Writes `text` to the clipboard and toasts: `message` on success, the error toast when the clipboard is denied or
 * missing. Resolves to whether the write succeeded. Shared by the Copy button and the prompt card's click-to-copy.
 */
export async function copyText(text: string, message = 'Copied'): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    toast.error("Couldn't copy. Allow clipboard access and try again.")
    return false
  }
  toast.success(message)
  return true
}

type Props = Omit<ComponentProps<typeof Button>, 'onClick' | 'children' | 'aria-label'> & {
  /** Text put on the clipboard. */
  text: string
  /** Accessible name; must include the object, e.g. `Copy "SEO brief"` (DESIGN.md Copy and accessibility). */
  label: string
  /** Visible text next to the icon (editor and builder headers); omit for an icon-only button. */
  children?: string
  /** Success toast text; defaults to "Copied". Prompts with missing Library references pass `copiedMessage(n)` (LIB-AC17). */
  message?: string
  /** Called after a successful write only, never when the clipboard is denied (PQU-E1). */
  onCopied?: () => void
}

/**
 * Clipboard button (PROM-AC14): Copy icon turns into Check for 2 s plus a success toast ("Copied" unless `message`
 * says more, LIB-AC17); the text copied is always `text` in full (LIB-AC17, AC19); a denied or
 * missing clipboard shows an error toast and leaves the icon alone.
 */
export function CopyButton({ text, label, message = 'Copied', onCopied, children, variant = 'ghost', size, ...props }: Props) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    const ok = await copyText(text, message)
    if (!ok) {
      setCopied(false)
      return
    }
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), COPIED_MS)
    // Last: the caller may unmount this button (the quick-use dialog closes), so the timer is already set and cleaned.
    onCopied?.()
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size ?? (children ? 'default' : 'icon-sm')}
      aria-label={label}
      onClick={() => void copy()}
      {...props}
    >
      <Icon
        name={copied ? 'check' : 'copy'}
        play={copied ? undefined : 'hover'}
        key={copied ? 'check' : 'copy'}
        aria-hidden="true"
        className={cn(
          !copied && variant !== 'default' && ICON_TONE.blue,
          copied && 'animate-in fade-in-0 zoom-in-80 duration-(--motion-duration-fast) ease-out'
        )}
      />
      {children}
    </Button>
  )
}

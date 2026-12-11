import { Icon } from '@/components/Icon'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { MAX_MESSAGE, type Message } from '@shared/generator'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

/** One finished refine exchange: what the user asked. The reply is always the one updated prompt. */
export type RefineTurn = { message: string; at: string }

/**
 * Committed refine pairs (user message, then the assistant reply) of a session, in order. A trailing user
 * message without a reply is a turn that has not finished and is not listed.
 */
export function refineTurns(messages: readonly Message[]): RefineTurn[] {
  const turns: RefineTurn[] = []
  for (let i = 0; i + 1 < messages.length; i++) {
    const user = messages[i]
    const reply = messages[i + 1]
    if (user.role !== 'user' || user.step !== 'refine' || reply.role !== 'assistant' || reply.step !== 'refine') continue
    const message = (user.payload as { message?: unknown } | null)?.message
    if (typeof message !== 'string') continue
    turns.push({ message, at: user.at })
  }
  return turns
}

const TOO_LONG = 'Use 4,000 characters or fewer'

type Props = {
  turns: readonly RefineTurn[]
  /** A refine turn is in flight: the input is locked and Cancel shows. */
  running: boolean
  /** Cancel was requested and is being awaited. */
  canceling: boolean
  /** Alert for a failed turn (the parent builds it, with its Retry). */
  error?: ReactNode
  /** Why Send is disabled (the bridge is not OK, PROM-D7); shown as a hint. */
  blockedReason?: string | null
  onSend: (message: string) => void
  onCancel: () => void
}

/**
 * Refine chat (S-Gen-Result, FL7): past turns, a message box and Send (Ctrl+Enter). The text stays after a failed or
 * canceled turn and is cleared when a new turn appears in `turns`.
 */
export function RefineChat({ turns, running, canceling, error, blockedReason = null, onSend, onCancel }: Props) {
  const [text, setText] = useState('')
  const [seenTurns, setSeenTurns] = useState(turns.length)
  if (turns.length !== seenTurns) {
    setSeenTurns(turns.length)
    if (turns.length > seenTurns) setText('')
  }

  const input = useRef<HTMLTextAreaElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const wasRunning = useRef(false)
  useEffect(() => {
    if (running) cancel.current?.focus()
    else if (wasRunning.current && document.activeElement === document.body) input.current?.focus()
    wasRunning.current = running
  }, [running])

  const tooLong = text.length > MAX_MESSAGE
  const canSend = !running && blockedReason === null && text.trim() !== '' && !tooLong

  function send() {
    if (canSend) onSend(text.trim())
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      send()
    }
  }

  return (
    <section aria-label="Refine" className="flex flex-col gap-3 rounded-lg border p-3">
      <ol role="log" aria-live="polite" aria-label="Refine conversation" className="flex max-h-40 flex-col gap-2 overflow-y-auto">
        {turns.map((turn, i) => (
          <li key={`${turn.at}-${i}`} className="flex flex-col gap-1 text-sm">
            <p className="self-end rounded-md bg-muted/50 px-3 py-1.5 break-words">{turn.message}</p>
            <p className="text-muted-foreground">Updated the prompt</p>
          </li>
        ))}
      </ol>
      {error}
      {running && (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon name="loader-circle" play="loop" className="size-4" aria-hidden="true" />
          <span>Applying your changes…</span>
          <Button ref={cancel} type="button" variant="outline" size="sm" className="ml-auto" disabled={canceling} onClick={onCancel}>
            {canceling ? 'Canceling…' : 'Cancel'}
          </Button>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Textarea
          ref={input}
          aria-label="Refine message"
          aria-invalid={tooLong}
          placeholder="Describe what to change, e.g. shorter"
          rows={2}
          value={text}
          readOnly={running}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {tooLong && <p className="text-sm text-destructive">{TOO_LONG}</p>}
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{blockedReason ?? 'Ctrl+Enter to send'}</p>
          <Button type="button" size="sm" variant="secondary" disabled={!canSend} onClick={send}>
            Send
          </Button>
        </div>
      </div>
    </section>
  )
}

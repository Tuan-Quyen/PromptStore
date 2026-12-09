import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  connectSupabase,
  type ConnectResult,
  type SupabaseConfig,
  type ValidationCode,
} from '@/lib/connection/supabaseConfig'
import { ConnectionStatus } from './ConnectionStatus'

type FieldError = { field: 'url' | 'publishableKey'; message: string }
type Phase =
  | { kind: 'idle' }
  | { kind: 'connecting' }
  | { kind: 'connected'; host: string }
  | { kind: 'error'; message: string }

const FIELD_MESSAGES: Record<Exclude<ValidationCode, 'host_not_allowed'>, string> = {
  invalid_url: 'Enter an https:// project URL without a path, like https://abcd.supabase.co',
  empty_key: 'Enter the publishable key',
  key_too_long: "That's too long for a publishable key.",
  secret_key: 'This is a secret key. Use the publishable key.',
}

const hostOf = (url: string) => {
  try {
    return new URL(url.trim()).host
  } catch {
    return url.trim()
  }
}

/** Error text for a failed connect: a field message (validation) or the status line (probe). */
function describeFailure(result: Extract<ConnectResult, { ok: false }>, url: string): FieldError | string {
  if (result.kind === 'validation') {
    const message =
      result.code === 'host_not_allowed'
        ? `This deployment only connects to ${result.allowedHost}.`
        : FIELD_MESSAGES[result.code]
    return { field: result.field, message }
  }
  const host = hostOf(url)
  switch (result.status) {
    case 'invalid_key':
      return 'Supabase rejected the key. Copy the publishable key again.'
    case 'timeout':
      return `${host} didn't answer in 10 s. Try again.`
    case 'unreachable':
      return `Couldn't reach ${host}. Check the URL and your connection.`
    case 'unexpected':
      return `Supabase answered with an error (${result.httpStatus}). Try again.`
  }
}

type Props = {
  initial: { url: string; publishableKey: string } | null
  /** Called after the connection was probed and saved; the caller reloads the page. */
  onConnected: (config: SupabaseConfig) => void
  onCancel: () => void
  /** Offered only when the connection in use was saved in this browser. */
  onForget?: () => void
}

/** Editable Supabase connection (signed out only): validate, probe, save. Never saves on failure. */
export function SupabaseConnectForm({ initial, onConnected, onCancel, onForget }: Props) {
  const [url, setUrl] = useState(initial?.url ?? '')
  const [key, setKey] = useState(initial?.publishableKey ?? '')
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [fieldError, setFieldError] = useState<FieldError | null>(null)
  const controller = useRef<AbortController | null>(null)
  const urlRef = useRef<HTMLInputElement>(null)
  const keyRef = useRef<HTMLInputElement>(null)
  const urlErrorId = useId()
  const keyErrorId = useId()
  const busy = phase.kind === 'connecting' || phase.kind === 'connected'

  useEffect(() => () => controller.current?.abort(), [])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setFieldError(null)
    setPhase({ kind: 'connecting' })
    const abort = new AbortController()
    controller.current = abort
    let result: ConnectResult
    try {
      result = await connectSupabase({ url, publishableKey: key }, abort.signal)
    } catch {
      // Cancelled (or unmounted): nothing was saved and there is nothing to report.
      return
    }
    if (abort.signal.aborted) return
    if (result.ok) {
      setPhase({ kind: 'connected', host: hostOf(result.config.url) })
      onConnected(result.config)
      return
    }
    const failure = describeFailure(result, url)
    if (typeof failure === 'string') {
      setPhase({ kind: 'error', message: failure })
      return
    }
    setPhase({ kind: 'idle' })
    setFieldError(failure)
    // Wait for the re-render that clears readOnly before moving focus.
    queueMicrotask(() => (failure.field === 'url' ? urlRef : keyRef).current?.focus())
  }

  function cancel() {
    controller.current?.abort()
    onCancel()
  }

  const urlError = fieldError?.field === 'url' ? fieldError.message : null
  const keyError = fieldError?.field === 'publishableKey' ? fieldError.message : null

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="supabase-url">Project URL</Label>
        <Input
          id="supabase-url"
          ref={urlRef}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://abcd.supabase.co"
          className="font-mono"
          spellCheck={false}
          autoComplete="off"
          autoFocus={url === ''}
          readOnly={busy}
          aria-invalid={urlError ? true : undefined}
          aria-describedby={urlError ? urlErrorId : undefined}
        />
        {urlError && (
          <p id={urlErrorId} className="text-sm text-destructive">
            {urlError}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="supabase-key">Publishable key</Label>
        <Input
          id="supabase-key"
          ref={keyRef}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="font-mono"
          spellCheck={false}
          autoComplete="off"
          autoFocus={url !== '' && key === ''}
          readOnly={busy}
          aria-invalid={keyError ? true : undefined}
          aria-describedby={keyError ? keyErrorId : `${keyErrorId}-hint`}
        />
        {keyError ? (
          <p id={keyErrorId} className="text-sm text-destructive">
            {keyError}
          </p>
        ) : (
          <p id={`${keyErrorId}-hint`} className="text-xs text-muted-foreground">
            Project Settings → API Keys, starts with sb_publishable_
          </p>
        )}
      </div>
      <ConnectionStatus tone={phase.kind === 'idle' ? 'idle' : phase.kind === 'connecting' ? 'busy' : phase.kind === 'connected' ? 'success' : 'error'}>
        {phase.kind === 'connecting' && 'Connecting…'}
        {phase.kind === 'connected' && `Connected to ${phase.host}. Reloading…`}
        {phase.kind === 'error' && phase.message}
      </ConnectionStatus>
      <div className="flex items-center justify-between gap-2">
        {onForget ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={onForget} disabled={busy}>
            Forget saved connection
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={cancel}>
            Cancel
          </Button>
          <Button type="submit" aria-busy={phase.kind === 'connecting'} disabled={phase.kind === 'connected'}>
            {phase.kind === 'connecting' ? 'Connecting…' : 'Connect'}
          </Button>
        </div>
      </div>
    </form>
  )
}

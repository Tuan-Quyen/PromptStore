import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { ResolvedSupabaseConfig } from '@/lib/connection/supabaseConfig'
import { ConnectionStatus } from './ConnectionStatus'
import type { SupabaseProbeState } from './useSupabaseProbe'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  config: ResolvedSupabaseConfig
  probe: SupabaseProbeState & { recheck: () => void }
}

const SOURCE_LABEL = { saved: 'Saved in this browser', default: 'Build default' } as const

function failureMessage(failure: Extract<SupabaseProbeState, { state: 'error' }>['failure'], host: string): string {
  switch (failure) {
    case 'invalid_key':
      return 'Supabase rejected the key. Sign out and copy the publishable key again in Settings.'
    case 'timeout':
      return `${host} didn't answer in 10 s. Try again.`
    case 'unreachable':
      return `Couldn't reach ${host}. Check your connection.`
    case 'unexpected':
      return 'Supabase answered with an error. Try again.'
  }
}

/**
 * Signed-in Supabase connection: view-only (ADR-0011). Editing needs a reload that would drop the session, so
 * changing the project happens from Settings on the sign-in screen. The publishable key is public by design.
 */
export function SupabaseConnectionView({ open, onOpenChange, config, probe }: Props) {
  const host = new URL(config.url).host
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Supabase connection</DialogTitle>
          <DialogDescription>Prompt Store keeps your prompts in your Supabase project.</DialogDescription>
        </DialogHeader>
        <dl className="flex flex-col gap-3 text-sm">
          <div className="flex flex-col gap-1">
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              {probe.state === 'checking' && <ConnectionStatus tone="busy">Checking…</ConnectionStatus>}
              {probe.state === 'connected' && <ConnectionStatus tone="success">Connected</ConnectionStatus>}
              {probe.state === 'error' && (
                <ConnectionStatus tone="error">{failureMessage(probe.failure, host)}</ConnectionStatus>
              )}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-muted-foreground">Project URL</dt>
            <dd className="font-mono break-all">{config.url}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-muted-foreground">Publishable key</dt>
            <dd className="font-mono break-all">{config.publishableKey}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-muted-foreground">Source</dt>
            <dd>{SOURCE_LABEL[config.source]}</dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">
          To change the project, sign out and use Settings on the sign-in screen.
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={probe.state === 'checking'} onClick={probe.recheck}>
            Check again
          </Button>
          <Button type="button" autoFocus onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

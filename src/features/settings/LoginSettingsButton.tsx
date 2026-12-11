import { Icon } from '@/components/Icon'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { ResolvedSupabaseConfig } from '@/lib/connection/supabaseConfig'
import { SupabaseConnectDialog } from './SupabaseConnectDialog'
import type { SupabaseProbeState } from './useSupabaseProbe'

type Props = {
  config: ResolvedSupabaseConfig | null
  probe: SupabaseProbeState
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Swapped in tests; a saved connection takes effect through a reload. */
  reload?: () => void
}

const hostOf = (url: string) => new URL(url).host

/**
 * Sign-in screen entry under the card: Supabase status chip, host and the Settings button, which opens the
 * editable connect dialog. Supabase only: there is no Bridge before sign-in.
 */
export function LoginSettingsButton({ config, probe, open, onOpenChange, reload }: Props) {
  const failed = probe.state === 'error'
  return (
    <div className="mt-4 flex items-center gap-2">
      {config && (
        <>
          <span role="status" className="inline-flex items-center gap-1 text-xs font-medium">
            {probe.state === 'checking' && (
              <>
                <Icon name="loader-circle" play="loop" aria-hidden="true" className="size-3.5" />
                Checking…
              </>
            )}
            {probe.state === 'connected' && (
              <>
                <Icon name="circle-check" play="once" aria-hidden="true" className="size-3.5" />
                Connected
              </>
            )}
            {failed && (
              <>
                <Icon name="circle-exclamation-point" play="once" aria-hidden="true" className="size-3.5 text-destructive" />
                Not reachable
              </>
            )}
          </span>
          <span className="text-xs text-muted-foreground">{hostOf(config.url)}</span>
        </>
      )}
      <Button type="button" variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => onOpenChange(true)}>
        <Icon name="settings" aria-hidden="true" />
        Settings
        {failed && (
          <>
            <Icon name="circle-exclamation-point" aria-hidden="true" className="text-destructive" />
            {' '}
            <span className="sr-only">needs attention</span>
          </>
        )}
      </Button>
      <SupabaseConnectDialog open={open} onOpenChange={onOpenChange} initial={config} reload={reload} />
    </div>
  )
}

/** Shown above the sign-in form when the saved project does not answer. */
export function LoginProbeAlert({ config, onOpenSettings }: { config: { url: string }; onOpenSettings: () => void }) {
  return (
    <Alert variant="destructive">
      <Icon name="circle-exclamation-point" aria-hidden="true" />
      <AlertTitle>Can't reach your Supabase project</AlertTitle>
      <AlertDescription>
        <p>{hostOf(config.url)} didn't answer. Check your connection, or change the project in Settings.</p>
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onOpenSettings}>
          Open settings
        </Button>
      </AlertDescription>
    </Alert>
  )
}

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { clearSupabaseConfig, type ResolvedSupabaseConfig } from '@/lib/connection/supabaseConfig'
import { SupabaseConnectForm } from './SupabaseConnectForm'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The connection in use, or `null` on first run. */
  initial: ResolvedSupabaseConfig | null
  /** Swapped in tests; a new connection takes effect through a page reload (ADR-0011). */
  reload?: () => void
}

/** Editable Supabase connection dialog (edit mode: reachable only signed out). */
export function SupabaseConnectDialog({ open, onOpenChange, initial, reload = () => window.location.reload() }: Props) {
  function forget() {
    clearSupabaseConfig()
    reload()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Supabase connection</DialogTitle>
          <DialogDescription>Prompt Store keeps your prompts in your Supabase project.</DialogDescription>
        </DialogHeader>
        <SupabaseConnectForm
          initial={initial}
          onConnected={reload}
          onCancel={() => onOpenChange(false)}
          onForget={initial?.source === 'saved' ? forget : undefined}
        />
      </DialogContent>
    </Dialog>
  )
}

import { Icon, type IconName } from '@/components/Icon'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { RippleLayer } from '@/components/RippleLayer'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'
import { healthQueryOptions, toHealthState, type HealthState } from '@/lib/bridge'
import { defaultBridgeUrl, readBridgeConfig } from '@/lib/connection/bridgeConfig'
import { resolveSupabaseConfig } from '@/lib/connection/supabaseConfig'
import { ICON_TONE, NAV_ICON_TONE, type IconTone } from '@/lib/iconTone'
import { queryKeys } from '@/lib/queryKeys'
import { cn } from '@/lib/utils'
import { BridgeConnectDialog } from './BridgeConnectDialog'
import { SupabaseConnectionView } from './SupabaseConnectionView'
import { useSupabaseProbe, type SupabaseProbeState } from './useSupabaseProbe'

type Chip = { label: string; icon: IconName; tone: string; spin?: boolean; pop?: boolean }

const CHECKING: Chip = { label: 'Checking…', icon: 'loader-circle', tone: 'text-muted-foreground', spin: true }
const CONNECTED: Chip = { label: 'Connected', icon: 'circle-check', tone: 'text-success', pop: true }

function supabaseChip(probe: SupabaseProbeState): Chip {
  if (probe.state === 'checking') return CHECKING
  if (probe.state === 'connected') return CONNECTED
  const label = { timeout: 'Timed out', unreachable: 'Unreachable', invalid_key: 'Connection failed', unexpected: 'Connection failed' }
  return { label: label[probe.failure], icon: 'circle-x', tone: 'text-destructive' }
}

const BRIDGE_CHIPS: Record<HealthState, Chip> = {
  loading: CHECKING,
  ok: CONNECTED,
  claude_missing: { label: 'Claude CLI missing', icon: 'triangle-exclamation-point', tone: 'text-warning' },
  not_configured: { label: 'Not connected', icon: 'circle-dashed', tone: 'text-muted-foreground' },
  unreachable: { label: 'Unreachable', icon: 'circle-x', tone: 'text-destructive' },
  unauthorized: { label: 'Token rejected', icon: 'circle-x', tone: 'text-destructive' },
  forbidden: { label: 'Address not allowed', icon: 'circle-x', tone: 'text-destructive' },
}

const BRIDGE_ATTENTION: HealthState[] = ['not_configured', 'unreachable', 'unauthorized', 'forbidden']

function Row({ icon, tone, name, summary, chip, onClick }: { icon: IconName; tone: IconTone; name: string; summary: string; chip: Chip; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative isolate flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:bg-accent"
    >
      <RippleLayer fillClassName="text-accent" />
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted">
        <Icon name={icon} aria-hidden="true" className={cn('size-4', ICON_TONE[tone])} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">{summary}</span>
      </span>
      <span className={cn('inline-flex shrink-0 items-center gap-1 text-xs font-medium', chip.tone)}>
        <Icon
          name={chip.icon}
          aria-hidden="true"
          play={chip.spin ? 'loop' : chip.pop ? undefined : 'once'}
          className={cn('size-3.5', chip.pop && 'animate-in zoom-in-80 duration-200')}
        />
        {chip.label}
      </span>
      <Icon name="chevron-right" aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

type Props = {
  /** Controlled when given, so the shell's HealthBadge can open the Bridge dialog too. */
  bridgeOpen?: boolean
  onBridgeOpenChange?: (open: boolean) => void
}

/**
 * Sidebar-footer Settings (UISET-AC7): a popover listing the connections with their status. Supabase opens the
 * view-only dialog; Bridge (dev build only, ADR-0009) opens the connect dialog. A badge flags a connection that
 * needs attention.
 */
export function SettingsMenu({ bridgeOpen: bridgeOpenProp, onBridgeOpenChange }: Props) {
  const queryClient = useQueryClient()
  const { state: sidebarState } = useSidebar()
  const headingId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  // A row hands off to a dialog: the popover must not pull focus back to Settings under the dialog that opens.
  const handedOff = useRef(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [supabaseOpen, setSupabaseOpen] = useState(false)
  const [bridgeOpenState, setBridgeOpenState] = useState(false)
  const bridgeOpen = bridgeOpenProp ?? bridgeOpenState
  const setBridgeOpen = onBridgeOpenChange ?? setBridgeOpenState

  // Fixed for the page's life: the Supabase connection changes only through a reload (ADR-0011).
  const [supabase] = useState(() => resolveSupabaseConfig())
  const probe = useSupabaseProbe(supabase)
  // The hosted build must not reference the bridge query at all (verify:dist), so the options are a build-time branch.
  const health = useQuery(__BRIDGE_ENABLED__ ? healthQueryOptions : { queryKey: queryKeys.health, enabled: false })
  const healthState = toHealthState(health)

  const attention =
    (probe.state === 'error' ? 1 : 0) + (__BRIDGE_ENABLED__ && BRIDGE_ATTENTION.includes(healthState) ? 1 : 0)
  const tooltip = attention
    ? `Settings — ${attention} ${attention === 1 ? 'connection needs' : 'connections need'} attention`
    : 'Settings'

  function openMenu(open: boolean) {
    setMenuOpen(open)
    // Re-probe on open, but only when the 5-minute result is stale.
    if (open && supabase) void queryClient.refetchQueries({ queryKey: queryKeys.supabaseProbe, stale: true })
  }

  const bridgeUrl = readBridgeConfig()?.url ?? defaultBridgeUrl()
  const bridgeVersion = health.data?.claude.version
  const bridgeSummary = bridgeUrl === '' ? '' : `${new URL(bridgeUrl).host}${healthState === 'ok' && bridgeVersion ? ` · Claude CLI ${bridgeVersion}` : ''}`

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <Popover open={menuOpen} onOpenChange={openMenu}>
            <PopoverTrigger asChild>
              <SidebarMenuButton ref={triggerRef} tooltip={tooltip} className={cn('relative isolate', NAV_ICON_TONE.blue)}>
                <RippleLayer fillClassName="text-sidebar-accent" />
                <Icon name="settings" aria-hidden="true" play="hover" />
                <span>Settings</span>
              </SidebarMenuButton>
            </PopoverTrigger>
            <PopoverContent
              side={sidebarState === 'collapsed' ? 'right' : 'top'}
              align="start"
              className="w-80 p-2"
              aria-labelledby={headingId}
              onCloseAutoFocus={(event) => {
                if (!handedOff.current) return
                handedOff.current = false
                event.preventDefault()
              }}
            >
              <h2 id={headingId} className="px-2 pt-1 text-sm font-semibold">
                Settings
              </h2>
              <p className="px-2 pb-1 text-xs text-muted-foreground">Connections</p>
              <Row
                icon="database"
                tone="green"
                name="Supabase"
                summary={supabase ? new URL(supabase.url).host : 'Not connected'}
                chip={supabase ? supabaseChip(probe) : BRIDGE_CHIPS.not_configured}
                onClick={() => {
                  handedOff.current = true
                  setMenuOpen(false)
                  setSupabaseOpen(true)
                }}
              />
              {__BRIDGE_ENABLED__ && (
                <Row
                  icon="cable"
                  tone="teal"
                  name="Bridge"
                  summary={bridgeSummary}
                  chip={BRIDGE_CHIPS[healthState]}
                  onClick={() => {
                    handedOff.current = true
                    setMenuOpen(false)
                    setBridgeOpen(true)
                  }}
                />
              )}
            </PopoverContent>
          </Popover>
          {attention > 0 && (
            <SidebarMenuBadge>
              <Icon name="circle-exclamation-point" aria-hidden="true" className="size-4 text-warning" />
              <span className="sr-only">needs attention</span>
            </SidebarMenuBadge>
          )}
        </SidebarMenuItem>
      </SidebarMenu>
      {supabase && (
        <SupabaseConnectionView open={supabaseOpen} onOpenChange={setSupabaseOpen} config={supabase} probe={probe} />
      )}
      {__BRIDGE_ENABLED__ && (
        <BridgeConnectDialog
          open={bridgeOpen}
          onOpenChange={setBridgeOpen}
          onCloseAutoFocus={(event) => {
            // The row (or the HealthBadge popover) that opened the dialog is unmounted by now: focus Settings.
            event.preventDefault()
            triggerRef.current?.focus()
          }}
        />
      )}
    </>
  )
}

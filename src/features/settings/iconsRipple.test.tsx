import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import { SUPABASE_STORAGE_KEY } from '@/lib/connection/supabaseConfig'
import { ConnectionStatus } from './ConnectionStatus'
import { SettingsMenu } from './SettingsMenu'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  localStorage.setItem(SUPABASE_STORAGE_KEY, JSON.stringify({ url: 'https://abcd.supabase.co', publishableKey: 'sb_publishable_abcdefghijklmnop' }))
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
    String(input).includes('/api/health') ? json({ bridge: 'ok', claude: { available: true, version: '2.1.333' } }) : json({}),
  ))
})
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem(SUPABASE_STORAGE_KEY)
})

describe('Settings colours, ripple and Connected scale (UISET-AC5, AC6)', () => {
  it('trigger and popover rows are ripple hosts with coloured icons; Connected chips scale in', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SidebarProvider>
          <SettingsMenu />
        </SidebarProvider>
      </QueryClientProvider>,
    )
    const trigger = screen.getByRole('button', { name: /^Settings/ })
    expect(trigger.querySelector('[data-ripple-layer]')).not.toBeNull()
    expect(trigger).toHaveClass('[&>svg]:text-icon-blue')
    await userEvent.click(trigger)
    const menu = await screen.findByRole('dialog', { name: 'Settings' })
    const supabase = within(menu).getByRole('button', { name: /Supabase/ })
    const bridge = within(menu).getByRole('button', { name: /Bridge/ })
    for (const row of [supabase, bridge]) {
      expect(row).toHaveClass('relative', 'isolate')
      expect(row.querySelector('[data-ripple-layer]')).not.toBeNull()
    }
    expect(supabase.querySelector('.lucide-database')).toHaveClass('text-icon-green')
    expect(bridge.querySelector('.lucide-cable')).toHaveClass('text-icon-teal')
    await waitFor(() => expect(supabase).toHaveTextContent('Connected'))
    expect(supabase.querySelector('.lucide-circle-check')).toHaveClass('animate-in', 'zoom-in-80', 'duration-200')
  })

  it('the connect dialogs\' success icon scales in too', () => {
    render(<ConnectionStatus tone="success">Connected</ConnectionStatus>)
    expect(screen.getByRole('status').querySelector('svg')).toHaveClass('animate-in', 'zoom-in-80', 'duration-200')
  })
})

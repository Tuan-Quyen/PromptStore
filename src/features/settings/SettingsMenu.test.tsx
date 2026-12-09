import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import { clearBridgeConfig } from '@/lib/connection/bridgeConfig'
import { SUPABASE_STORAGE_KEY } from '@/lib/connection/supabaseConfig'
import { SettingsMenu } from './SettingsMenu'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const SUPABASE = { url: 'https://abcd.supabase.co', publishableKey: 'sb_publishable_abcdefghijklmnop' }
const okHealth = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let supabaseReply: () => Response | Promise<Response>
let healthReply: () => Response | Promise<Response>
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

beforeEach(() => {
  localStorage.setItem(SUPABASE_STORAGE_KEY, JSON.stringify(SUPABASE))
  supabaseReply = () => json({})
  healthReply = () => json(okHealth)
  fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = String(input)
    if (!url.includes('/api/')) return supabaseReply()
    if (url.endsWith('/api/health')) return healthReply()
    if (url.endsWith('/api/settings')) {
      return json({ claudeTimeoutMs: 120_000, extraPluginDirs: [], port: 8787, allowedOrigin: 'http://localhost:5173' })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem(SUPABASE_STORAGE_KEY)
})

function renderMenu() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <SettingsMenu />
      </SidebarProvider>
    </QueryClientProvider>,
  )
}

const trigger = () => screen.getByRole('button', { name: /^Settings/ })
async function openMenu() {
  await userEvent.click(trigger())
  return screen.findByRole('dialog', { name: 'Settings' })
}

describe('SettingsMenu in the shell footer (UISET-AC7)', () => {
  it('lists Supabase and Bridge, each with its status and summary', async () => {
    renderMenu()
    const menu = await openMenu()
    expect(within(menu).getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    const supabase = within(menu).getByRole('button', { name: /Supabase/ })
    await waitFor(() => expect(supabase).toHaveTextContent('Connected'))
    expect(supabase).toHaveTextContent('abcd.supabase.co')
    const bridge = within(menu).getByRole('button', { name: /Bridge/ })
    await waitFor(() => expect(bridge).toHaveTextContent('Connected'))
    expect(bridge).toHaveTextContent('127.0.0.1:8787 · Claude CLI 2.1.333')
  })

  it('the Supabase row opens the view-only dialog and closes the popover', async () => {
    renderMenu()
    const menu = await openMenu()
    await userEvent.click(within(menu).getByRole('button', { name: /Supabase/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Supabase connection' })
    expect(within(dialog).getByText(SUPABASE.publishableKey)).toBeInTheDocument()
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('a disconnected Bridge says Not connected and its row opens the Bridge dialog', async () => {
    clearBridgeConfig()
    renderMenu()
    const menu = await openMenu()
    const bridge = within(menu).getByRole('button', { name: /Bridge/ })
    await waitFor(() => expect(bridge).toHaveTextContent('Not connected'))
    await userEvent.click(bridge)
    const dialog = await screen.findByRole('dialog', { name: 'Local bridge' })
    expect(within(dialog).getByLabelText('Address')).toHaveValue('http://127.0.0.1:8787')
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/health'))).toBe(false)
  })

  describe('focus returns to the Settings trigger when the Bridge dialog closes (F7)', () => {
    async function openBridgeDialog() {
      clearBridgeConfig()
      renderMenu()
      const menu = await openMenu()
      await userEvent.click(within(menu).getByRole('button', { name: /Bridge/ }))
      return screen.findByRole('dialog', { name: 'Local bridge' })
    }

    it('on Escape', async () => {
      const dialog = await openBridgeDialog()
      await waitFor(() => expect(within(dialog).getByLabelText('Access token')).toHaveFocus())
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Local bridge' })).not.toBeInTheDocument())
      expect(trigger()).toHaveFocus()
    })

    it('on Cancel', async () => {
      const dialog = await openBridgeDialog()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Local bridge' })).not.toBeInTheDocument())
      expect(trigger()).toHaveFocus()
    })

    it('after a successful Connect and Done', async () => {
      const dialog = await openBridgeDialog()
      await userEvent.type(within(dialog).getByLabelText('Access token'), 'a'.repeat(43))
      await userEvent.click(within(dialog).getByRole('button', { name: 'Connect' }))
      await userEvent.click(await within(dialog).findByRole('button', { name: 'Done' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Local bridge' })).not.toBeInTheDocument())
      expect(trigger()).toHaveFocus()
    })
  })

  it('shows an attention badge on Settings when the bridge is not connected', async () => {
    clearBridgeConfig()
    renderMenu()
    expect(await screen.findByText('needs attention')).toBeInTheDocument()
  })

  it('shows an attention badge when the Supabase probe fails', async () => {
    supabaseReply = () => json({}, 401)
    renderMenu()
    expect(await screen.findByText('needs attention')).toBeInTheDocument()
    await userEvent.click(trigger())
    expect(await screen.findByRole('button', { name: /Supabase/ })).toHaveTextContent('Connection failed')
  })

  it('has no badge when both connections are fine', async () => {
    renderMenu()
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2))
    await waitFor(() => expect(screen.queryByText('needs attention')).not.toBeInTheDocument())
    expect(trigger()).toBeInTheDocument()
  })

  it('hosted build: only the Supabase row, no bridge request', async () => {
    vi.stubGlobal('__BRIDGE_ENABLED__', false)
    renderMenu()
    const menu = await openMenu()
    expect(within(menu).getByRole('button', { name: /Supabase/ })).toBeInTheDocument()
    expect(within(menu).queryByRole('button', { name: /Bridge/ })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/'))).toBe(false)
    expect(screen.queryByText('needs attention')).not.toBeInTheDocument()
  })
})

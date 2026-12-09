import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoginProbeAlert, LoginSettingsButton } from './LoginSettingsButton'
import { useSupabaseProbe } from './useSupabaseProbe'

const config = { url: 'https://abcd.supabase.co', publishableKey: 'sb_publishable_abc', source: 'saved' as const }

afterEach(() => vi.unstubAllGlobals())

function wrapper(client = new QueryClient()) {
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('LoginSettingsButton', () => {
  it.each([
    ['checking', 'Checking…'],
    ['connected', 'Connected'],
  ] as const)('shows the %s chip and the host', (state, label) => {
    render(<LoginSettingsButton config={config} probe={{ state }} open={false} onOpenChange={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent(label)
    expect(screen.getByText('abcd.supabase.co')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument()
  })

  it('marks Settings with a warning when the probe failed', () => {
    render(
      <LoginSettingsButton config={config} probe={{ state: 'error', failure: 'unreachable' }} open={false} onOpenChange={vi.fn()} />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Not reachable')
    expect(screen.getByRole('button', { name: 'Settings needs attention' })).toBeInTheDocument()
  })

  it('Settings asks to open; the dialog is editable and has no Bridge row', async () => {
    const onOpenChange = vi.fn()
    const { rerender } = render(
      <LoginSettingsButton config={config} probe={{ state: 'connected' }} open={false} onOpenChange={onOpenChange} />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(onOpenChange).toHaveBeenCalledWith(true)
    rerender(<LoginSettingsButton config={config} probe={{ state: 'connected' }} open onOpenChange={onOpenChange} />)
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeInTheDocument()
    expect(screen.queryByText(/bridge/i)).not.toBeInTheDocument()
  })

  it('without a config it shows only the Settings button', () => {
    render(<LoginSettingsButton config={null} probe={{ state: 'checking' }} open={false} onOpenChange={vi.fn()} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument()
  })
})

describe('LoginProbeAlert', () => {
  it('names the host and Open settings calls back', async () => {
    const onOpenSettings = vi.fn()
    render(<LoginProbeAlert config={config} onOpenSettings={onOpenSettings} />)
    expect(screen.getByText("Can't reach your Supabase project")).toBeInTheDocument()
    expect(
      screen.getByText("abcd.supabase.co didn't answer. Check your connection, or change the project in Settings."),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Open settings' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })
})

describe('useSupabaseProbe', () => {
  it('maps 200 to connected, an invalid key to error, and keeps the result for 5 minutes (one request)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = new QueryClient()
    const first = renderHook(() => useSupabaseProbe(config), { wrapper: wrapper(client) })
    expect(first.result.current.state).toBe('checking')
    await waitFor(() => expect(first.result.current.state).toBe('connected'))
    first.unmount()
    const second = renderHook(() => useSupabaseProbe(config), { wrapper: wrapper(client) })
    expect(second.result.current.state).toBe('connected')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }))
    second.result.current.recheck()
    await waitFor(() => expect(second.result.current).toMatchObject({ state: 'error', failure: 'invalid_key' }))
  })

  it('does not request anything without a config', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useSupabaseProbe(null), { wrapper: wrapper() })
    expect(result.current.state).toBe('checking')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

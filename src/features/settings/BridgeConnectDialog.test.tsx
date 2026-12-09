import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearBridgeConfig, readBridgeConfig } from '@/lib/connection/bridgeConfig'
import { queryKeys } from '@/lib/queryKeys'
import { BridgeConnectDialog } from './BridgeConnectDialog'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const STORED_TOKEN = 'a1b2c3d4'.repeat(8) // what src/test/setup.ts pairs before each test
const NEW_TOKEN = 'f0e1d2c3'.repeat(8)
const okHealth = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
const settingsView = {
  claudeTimeoutMs: 120_500,
  extraPluginDirs: ['/opt/plugins/a', '/opt/plugins/b'],
  port: 8787,
  allowedOrigin: 'http://localhost:5173',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const errorJson = (code: string, message: string, status: number) => json({ error: { code, message } }, status)

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let handlers: { health: Handler; getSettings: Handler; putSettings: Handler }
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

beforeEach(() => {
  toast.success.mockReset()
  toast.error.mockReset()
  handlers = {
    health: () => json(okHealth),
    getSettings: () => json(settingsView),
    putSettings: (_url, init) => json({ ...settingsView, ...JSON.parse(String(init.body)) }),
  }
  fetchMock = vi.fn<typeof fetch>(async (input, init = {}) => {
    const url = String(input)
    if (url.endsWith('/api/health')) return handlers.health(url, init)
    if (url.endsWith('/api/settings')) return init.method === 'PUT' ? handlers.putSettings(url, init) : handlers.getSettings(url, init)
    throw new Error(`unexpected fetch ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const onOpenChange = vi.fn()
  const ui = (
    <QueryClientProvider client={client}>
      <BridgeConnectDialog open onOpenChange={onOpenChange} />
    </QueryClientProvider>
  )
  const view = render(ui)
  return { client, invalidate, onOpenChange, ...view }
}

const address = () => screen.getByLabelText('Address')
const token = () => screen.getByLabelText('Access token')
const healthCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/health'))
const invalidatedKeys = (invalidate: ReturnType<typeof renderDialog>['invalidate']) =>
  invalidate.mock.calls.map(([filters]) => (filters as { queryKey: unknown }).queryKey)

describe('BridgeConnectDialog, not paired (UISET-AC7)', () => {
  beforeEach(() => clearBridgeConfig())

  it('shows the default address, an empty masked token, the hint and no settings or Disconnect', () => {
    renderDialog()
    expect(screen.getByRole('dialog', { name: 'Local bridge' })).toBeInTheDocument()
    expect(address()).toHaveValue('http://127.0.0.1:8787')
    expect(token()).toHaveValue('')
    expect(token()).toHaveAttribute('type', 'password')
    expect(screen.getByText('Run npm run bridge:token in the project folder.')).toBeInTheDocument()
    expect(screen.getByText('Not connected')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument()
    expect(screen.queryByText('Bridge settings')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('Show token / Hide token toggles the masking', async () => {
    renderDialog()
    const toggle = screen.getByRole('button', { name: 'Show token' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(toggle)
    expect(token()).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide token' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Hide token' }))
    expect(token()).toHaveAttribute('type', 'password')
  })

  it('a token that is too short is a field error and makes no request', async () => {
    renderDialog()
    await userEvent.type(token(), 'short')
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(screen.getByText('Paste the full token from npm run bridge:token')).toBeInTheDocument()
    expect(token()).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('an address that is not a local bridge URL is a field error and makes no request', async () => {
    renderDialog()
    await userEvent.clear(address())
    await userEvent.type(address(), 'https://example.com')
    await userEvent.type(token(), NEW_TOKEN)
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(screen.getByText('Enter the address, like http://127.0.0.1:8787')).toBeInTheDocument()
    expect(address()).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('Connect shows Connecting…, then Connected; saves, refreshes health and settings; stays open with Done', async () => {
    let release!: (response: Response) => void
    handlers.health = () => new Promise<Response>((resolve) => (release = resolve))
    const { invalidate, onOpenChange } = renderDialog()
    await userEvent.type(token(), NEW_TOKEN)
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Connecting…')
    expect(screen.getByRole('button', { name: /Connecting/ })).toHaveAttribute('aria-busy', 'true')
    expect(address()).toHaveAttribute('readonly')

    const [url, init] = healthCalls()[0]
    expect(String(url)).toBe('http://127.0.0.1:8787/api/health')
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${NEW_TOKEN}`)

    await act(async () => release(json(okHealth)))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Connected'))
    expect(readBridgeConfig()).toEqual({ url: 'http://127.0.0.1:8787', token: NEW_TOKEN })
    expect(invalidatedKeys(invalidate)).toEqual(expect.arrayContaining([queryKeys.health, queryKeys.bridgeSettings]))
    expect(toast.success).toHaveBeenCalledWith('Bridge connected')
    // The dialog stays open on Connected; Done closes it. The token is never shown again.
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByText('Token saved')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(NEW_TOKEN)
    expect(screen.queryByDisplayValue(NEW_TOKEN)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it.each([
    [() => Promise.reject(new TypeError('Failed to fetch')), "Couldn't reach the bridge at http://127.0.0.1:8787. Start it with npm run dev, then connect again."],
    [() => errorJson('unauthorized', 'no', 401), 'The bridge rejected the token. Run npm run bridge:token and paste it again.'],
    [
      () => errorJson('forbidden_origin', 'no', 403),
      `The bridge doesn't accept this page's address (${window.location.origin}). Set allowedOrigin in .data/bridge.json, then restart npm run dev.`,
    ],
    [() => errorJson('internal_error', 'boom', 500), 'The bridge answered with an unexpected response. Try again.'],
  ] as [Handler, string][])('a failed Connect shows its copy and saves nothing', async (health, message) => {
    handlers.health = health
    renderDialog()
    await userEvent.type(token(), NEW_TOKEN)
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(message))
    expect(readBridgeConfig()).toBeNull()
    expect(toast.success).not.toHaveBeenCalled()
    // The form is usable again (retry = Connect).
    expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled()
    expect(address()).not.toHaveAttribute('readonly')
  })

  it('times out after 10 s with its copy', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      handlers.health = (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        })
      renderDialog()
      fireEvent.change(token(), { target: { value: NEW_TOKEN } })
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
      await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)))
      expect(screen.getByRole('status')).toHaveTextContent("The bridge didn't answer in 10 s. Try again.")
      expect(readBridgeConfig()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('Cancel while connecting aborts the request and closes; nothing is saved', async () => {
    handlers.health = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    const { onOpenChange } = renderDialog()
    await userEvent.type(token(), NEW_TOKEN)
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(readBridgeConfig()).toBeNull()
  })
})

describe('BridgeConnectDialog, paired', () => {
  it('shows the saved address, "Token saved" and a blank token with the keep placeholder; never any token text', async () => {
    renderDialog()
    expect(address()).toHaveValue('http://127.0.0.1:8787')
    expect(screen.getByText('Token saved')).toBeInTheDocument()
    expect(token()).toHaveValue('')
    expect(token()).toHaveAttribute('placeholder', 'Saved — leave blank to keep')
    expect(await screen.findByText(/Claude CLI 2\.1\.333/)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(STORED_TOKEN)
    expect(screen.queryByDisplayValue(STORED_TOKEN)).not.toBeInTheDocument()
  })

  it('Reconnect with a blank token keeps the stored token', async () => {
    renderDialog()
    await screen.findByText('Bridge settings')
    fetchMock.mockClear()
    await userEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    await waitFor(() => expect(healthCalls().length).toBeGreaterThan(0))
    const [, init] = healthCalls()[0]
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${STORED_TOKEN}`)
    expect(readBridgeConfig()?.token).toBe(STORED_TOKEN)
  })

  it('a blank token with a changed address shows the token error and sends nothing', async () => {
    renderDialog()
    await screen.findByText('Bridge settings')
    fetchMock.mockClear()
    await userEvent.clear(address())
    await userEvent.type(address(), 'http://127.0.0.1:9999')
    await userEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(await screen.findByText('Paste the token for this address. The saved one only works for the address it was saved with.')).toBeInTheDocument()
    expect(token()).toHaveFocus()
    expect(healthCalls()).toHaveLength(0)
    expect(readBridgeConfig()?.url).toBe('http://127.0.0.1:8787')
  })

  it('a failed Reconnect keeps the stored pairing live', async () => {
    renderDialog()
    await screen.findByText('Bridge settings')
    handlers.health = () => errorJson('unauthorized', 'no', 401)
    await userEvent.type(token(), NEW_TOKEN)
    await userEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The bridge rejected the token.'))
    expect(readBridgeConfig()?.token).toBe(STORED_TOKEN)
  })

  it('Disconnect asks first; Cancel keeps the pairing', async () => {
    const { invalidate } = renderDialog()
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Disconnect the bridge?' })
    expect(within(confirm).getByText('Sync, the Generator and the Inbox stop until you connect again.')).toBeInTheDocument()
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(readBridgeConfig()).not.toBeNull()
    expect(invalidatedKeys(invalidate)).not.toContainEqual(queryKeys.health)
  })

  it('a confirmed Disconnect clears the pairing, refreshes health and settings, and shows Not connected', async () => {
    const { invalidate } = renderDialog()
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    const confirm = await screen.findByRole('alertdialog')
    await userEvent.click(within(confirm).getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(readBridgeConfig()).toBeNull())
    expect(invalidatedKeys(invalidate)).toEqual(expect.arrayContaining([queryKeys.health, queryKeys.bridgeSettings]))
    expect(toast.success).toHaveBeenCalledWith('Bridge disconnected')
    expect(await screen.findByText('Not connected')).toBeInTheDocument()
    expect(screen.queryByText('Bridge settings')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Connect' })).toBeInTheDocument()
  })
})

describe('BridgeConnectDialog, bridge settings (paired; UISET-AC7)', () => {
  const timeout = () => screen.findByLabelText('Claude timeout (seconds)')
  const folders = () => screen.getByLabelText('Extra plugin folders')
  const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }))
  const putCalls = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')

  it('shows the timeout as ceil(ms / 1000), the folders one per line, and port and origin read-only', async () => {
    renderDialog()
    expect(await timeout()).toHaveValue(121)
    expect(folders()).toHaveValue('/opt/plugins/a\n/opt/plugins/b')
    expect(screen.getByText('8787')).toBeInTheDocument()
    expect(screen.getByText('http://localhost:5173')).toBeInTheDocument()
    expect(screen.getByText('Edit .data/bridge.json, then restart npm run dev.')).toBeInTheDocument()
    expect(screen.getByText('One absolute path per line, up to 20.')).toBeInTheDocument()
  })

  it('Save sends whole seconds as ms and the folders without blank lines, then toasts', async () => {
    renderDialog()
    const field = await timeout()
    await userEvent.clear(field)
    await userEvent.type(field, '90')
    fireEvent.change(folders(), { target: { value: '/opt/x\n\n  /opt/y  \n' } })
    await save()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Bridge settings saved'))
    expect(JSON.parse(String(putCalls()[0][1]?.body))).toEqual({
      claudeTimeoutMs: 90_000,
      extraPluginDirs: ['/opt/x', '/opt/y'],
    })
    expect((putCalls()[0][1]?.headers as Record<string, string>).Authorization).toBe(`Bearer ${STORED_TOKEN}`)
  })

  it.each(['0', '3601', '1.5', ''])('timeout "%s" is a field error and makes no request', async (value) => {
    renderDialog()
    const field = await timeout()
    await userEvent.clear(field)
    if (value) fireEvent.change(field, { target: { value } })
    await save()
    expect(screen.getByText('Enter a whole number from 1 to 3600')).toBeInTheDocument()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(putCalls()).toHaveLength(0)
  })

  it('names the line of a relative path, an over-long line, and more than 20 folders', async () => {
    renderDialog()
    await timeout()
    fireEvent.change(folders(), { target: { value: '/ok\nrelative/dir' } })
    await save()
    expect(screen.getByText("Line 2 isn't an absolute path")).toBeInTheDocument()

    fireEvent.change(folders(), { target: { value: `/${'a'.repeat(1024)}` } })
    await save()
    expect(screen.getByText('Line 1 is too long')).toBeInTheDocument()

    fireEvent.change(folders(), { target: { value: Array.from({ length: 21 }, (_, i) => `/d${i}`).join('\n') } })
    await save()
    expect(screen.getByText('Up to 20 folders')).toBeInTheDocument()
    expect(putCalls()).toHaveLength(0)
  })

  it('shows the bridge message of an invalid_request on the field', async () => {
    handlers.putSettings = () => errorJson('invalid_request', 'extraPluginDirs.0: must be an absolute folder', 400)
    renderDialog()
    await timeout()
    await save()
    expect(await screen.findByText('extraPluginDirs.0: must be an absolute folder')).toBeInTheDocument()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('config_write_failed says the settings were not saved', async () => {
    handlers.putSettings = () => errorJson('config_write_failed', 'disk', 500)
    renderDialog()
    await timeout()
    await save()
    expect(await screen.findByText("Couldn't save the bridge settings.")).toBeInTheDocument()
  })

  it('a connection error while loading the settings reaches the status line with its copy', async () => {
    handlers.getSettings = () => errorJson('unauthorized', 'no', 401)
    renderDialog()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The bridge rejected the token.'))
    expect(screen.queryByLabelText('Claude timeout (seconds)')).not.toBeInTheDocument()
  })
})

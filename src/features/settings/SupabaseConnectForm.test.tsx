import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SUPABASE_STORAGE_KEY } from '@/lib/connection/supabaseConfig'
import { SupabaseConnectForm } from './SupabaseConnectForm'

const URL1 = 'https://abcd.supabase.co'
const KEY = 'sb_publishable_abc'
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

beforeEach(() => {
  localStorage.clear()
  fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

function setup(props: Partial<React.ComponentProps<typeof SupabaseConnectForm>> = {}) {
  const onConnected = vi.fn()
  const onCancel = vi.fn()
  const user = userEvent.setup()
  render(<SupabaseConnectForm initial={null} onConnected={onConnected} onCancel={onCancel} {...props} />)
  return { user, onConnected, onCancel }
}

const url = () => screen.getByLabelText('Project URL')
const key = () => screen.getByLabelText('Publishable key')
const connect = () => screen.getByRole('button', { name: /^Connect/ })

async function fill(user: ReturnType<typeof userEvent.setup>, u: string, k: string) {
  await user.clear(url())
  if (u) await user.type(url(), u)
  await user.clear(key())
  if (k) await user.type(key(), k)
}

describe('SupabaseConnectForm', () => {
  it('prefills from the resolved config, plain text (the publishable key is public)', () => {
    setup({ initial: { url: URL1, publishableKey: KEY } })
    expect(url()).toHaveValue(URL1)
    expect(key()).toHaveValue(KEY)
    expect(key()).not.toHaveAttribute('type', 'password')
  })

  it('Connect validates, probes, saves and reports the connected config (UISET-AC7)', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }))
    const { user, onConnected } = setup()
    await fill(user, `${URL1}/`, KEY)
    await user.click(connect())
    await waitFor(() => expect(onConnected).toHaveBeenCalledWith({ url: URL1, publishableKey: KEY }))
    expect(screen.getByRole('status')).toHaveTextContent('Connected to abcd.supabase.co. Reloading…')
    expect(JSON.parse(localStorage.getItem(SUPABASE_STORAGE_KEY) ?? '{}')).toEqual({ url: URL1, publishableKey: KEY })
    expect(fetchMock.mock.calls[0][0]).toBe(`${URL1}/auth/v1/settings`)
  })

  it('shows Connecting…, aria-busy and read-only fields while the probe runs, Cancel aborts and saves nothing', async () => {
    fetchMock.mockImplementation(
      (_u, init) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(init.signal?.reason))
        }),
    )
    const { user, onCancel } = setup({ initial: { url: URL1, publishableKey: KEY } })
    await user.click(connect())
    const busy = await screen.findByRole('button', { name: 'Connecting…' })
    expect(busy).toHaveAttribute('aria-busy', 'true')
    expect(url()).toHaveAttribute('readonly')
    expect(key()).toHaveAttribute('readonly')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
    expect(localStorage.getItem(SUPABASE_STORAGE_KEY)).toBeNull()
  })

  it.each([
    ['garbage', KEY, 'Enter an https:// project URL without a path, like https://abcd.supabase.co', 'Project URL'],
    [`${URL1}/rest/v1`, KEY, 'Enter an https:// project URL without a path, like https://abcd.supabase.co', 'Project URL'],
    [URL1, '', 'Enter the publishable key', 'Publishable key'],
    [URL1, 'a'.repeat(513), "That's too long for a publishable key.", 'Publishable key'],
    [URL1, 'sb_secret_xyz', 'This is a secret key. Use the publishable key.', 'Publishable key'],
  ])('validation error under the field, no request: %s / %s', async (u, k, message, field) => {
    const { user, onConnected } = setup()
    await fill(user, u, k)
    await user.click(connect())
    const input = screen.getByLabelText(field)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveFocus()
    const describedBy = input.getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(describedBy.split(' ')[0])).toHaveTextContent(message)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(onConnected).not.toHaveBeenCalled()
  })

  it('host_not_allowed names the pinned host on a hosted deployment', async () => {
    vi.stubGlobal('__BRIDGE_ENABLED__', false)
    vi.stubEnv('VITE_SUPABASE_URL', 'https://pinned.supabase.co')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'k')
    const { user } = setup()
    await fill(user, URL1, KEY)
    await user.click(connect())
    expect(screen.getByText('This deployment only connects to pinned.supabase.co.')).toBeInTheDocument()
    expect(url()).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [() => fetchMock.mockResolvedValue(new Response('{}', { status: 401 })), 'Supabase rejected the key. Copy the publishable key again.'],
    [() => fetchMock.mockRejectedValue(new TypeError('Failed to fetch')), "Couldn't reach abcd.supabase.co. Check the URL and your connection."],
    [() => fetchMock.mockResolvedValue(new Response('{}', { status: 500 })), 'Supabase answered with an error (500). Try again.'],
  ])('probe failure shows a status line and saves nothing', async (arrange, message) => {
    arrange()
    const { user, onConnected } = setup({ initial: { url: URL1, publishableKey: KEY } })
    await user.click(connect())
    expect(await screen.findByRole('status')).toHaveTextContent(message)
    expect(onConnected).not.toHaveBeenCalled()
    expect(localStorage.getItem(SUPABASE_STORAGE_KEY)).toBeNull()
    expect(connect()).toBeEnabled()
  })

  it('timeout shows the 10 s message', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      fetchMock.mockImplementation(
        (_u, init) =>
          new Promise<Response>((_res, rej) => {
            init?.signal?.addEventListener('abort', () => rej(init.signal?.reason))
          }),
      )
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      render(<SupabaseConnectForm initial={{ url: URL1, publishableKey: KEY }} onConnected={vi.fn()} onCancel={vi.fn()} />)
      await user.click(connect())
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await screen.findByRole('status')).toHaveTextContent("abcd.supabase.co didn't answer in 10 s. Try again.")
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows Forget saved connection only when asked, and calls it', async () => {
    const onForget = vi.fn()
    const { user } = setup({ onForget })
    await user.click(screen.getByRole('button', { name: 'Forget saved connection' }))
    expect(onForget).toHaveBeenCalled()
  })

  it('has no Forget button without onForget', () => {
    setup()
    expect(screen.queryByRole('button', { name: 'Forget saved connection' })).not.toBeInTheDocument()
  })
})

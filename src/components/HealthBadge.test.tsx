import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearBridgeConfig } from '@/lib/connection/bridgeConfig'
import { healthCopy as generatorCopy } from '@/features/generator/BridgeProgress'
import { HealthBadge, healthCopy } from './HealthBadge'

// Real `healthQueryOptions` and `getHealth`; only `fetch` is patched (the network boundary).
const okBody = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }
const missingBody = { bridge: 'ok', claude: { available: false, version: null } }
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const errorJson = (code: string, status: number) => json({ error: { code, message: code } }, status)

type Reply = () => Promise<Response>
let replies: Reply[] = []
let fallback: Reply
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

function setReplies(next: Reply[], last: Reply = next[next.length - 1]) {
  replies = [...next]
  fallback = last
}

function renderBadge(onConnect?: () => void) {
  const client = new QueryClient()
  return render(
    <QueryClientProvider client={client}>
      <HealthBadge onConnect={onConnect} />
    </QueryClientProvider>,
  )
}

/** Advances fake time and flushes the promises and renders it triggers. */
const realTurn = () => new Promise<void>((resolve) => setImmediate(resolve))
const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
    // Response bodies settle on real I/O turns, which fake timers do not drive.
    await realTurn()
    await vi.advanceTimersByTimeAsync(0)
  })
const settle = () => tick(0)
// fireEvent, not userEvent: user-event's async wrapper waits on timers that fake timers never fire.
const click = (element: HTMLElement) => act(() => void fireEvent.click(element))
const label = (name: string | RegExp) => screen.getByRole('button', { name })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  fetchMock = vi.fn<typeof fetch>(() => (replies.shift() ?? fallback)())
  vi.stubGlobal('fetch', fetchMock)
  // Query notifications are batched through setTimeout(0); make them synchronous under fake timers.
  notifyManager.setScheduler((callback) => callback())
})
afterEach(() => {
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('HealthBadge states (PROM-AC46, PROM-D14)', () => {
  it('shows Checking… until the first fetch settles, without announcing it', async () => {
    setReplies([() => new Promise<Response>(() => {})])
    renderBadge()
    await settle()
    expect(label('Checking…')).toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('ok: "Bridge OK" and the Claude version in the popover', async () => {
    setReplies([async () => json(okBody)])
    renderBadge()
    await settle()
    click(label('Bridge OK'))
    await settle()
    expect(screen.getByText('Claude CLI 2.1.333')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })

  it('claude_missing: label, reason and Check again', async () => {
    setReplies([async () => json(missingBody)])
    renderBadge()
    await settle()
    click(label('Claude CLI missing'))
    await settle()
    expect(screen.getByText('Install the Claude CLI (see README), then check again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })

  it('unreachable: a network failure retries once after 1 s, then shows the state', async () => {
    setReplies([() => Promise.reject(new TypeError('fetch failed'))])
    renderBadge()
    await settle()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(label('Checking…')).toBeInTheDocument()
    await tick(999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await tick(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(label('Bridge unreachable')).toBeInTheDocument()
    await tick(5_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    click(label('Bridge unreachable'))
    await settle()
    expect(screen.getByText('Start the bridge, then check again.')).toBeInTheDocument()
  })

  it('a body-less 5xx from the Vite proxy is unreachable too (R3)', async () => {
    setReplies([async () => new Response('', { status: 502 })])
    renderBadge()
    await settle()
    await tick(1_000)
    expect(label('Bridge unreachable')).toBeInTheDocument()
  })

  it('unauthorized (401): no retry, token reason, Check again', async () => {
    setReplies([async () => errorJson('unauthorized', 401)])
    renderBadge()
    await settle()
    await tick(5_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    click(label('Bridge rejected the token'))
    await settle()
    expect(screen.getByText('The bridge rejected the token. Reconnect it in Settings.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('.env')
  })

  it('forbidden (403, with or without our body): no retry, shows this origin, no Check again', async () => {
    setReplies([async () => new Response('Blocked request', { status: 403 })])
    renderBadge()
    await settle()
    await tick(5_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    click(label('Wrong address'))
    await settle()
    expect(screen.getByText("The bridge doesn't accept this page's address.")).toBeInTheDocument()
    expect(screen.getByText(`This page: ${window.location.origin}`)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument()
  })

  it('a 200 that is not our health JSON (SPA index.html) is unreachable, not ok', async () => {
    setReplies([async () => new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } })])
    renderBadge()
    await settle()
    await tick(1_000)
    expect(label('Bridge unreachable')).toBeInTheDocument()
  })
})

describe('HealthBadge polling and announcements', () => {
  it('polls every 30 s; a dying bridge flips to unreachable without a Checking… flicker', async () => {
    setReplies([async () => json(okBody)], () => Promise.reject(new TypeError('fetch failed')))
    renderBadge()
    await settle()
    expect(label('Bridge OK')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await tick(29_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await tick(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // The failed poll is waiting for its 1 s retry: the last state stays, never "Checking…".
    expect(label('Bridge OK')).toBeInTheDocument()
    expect(screen.queryByText('Checking…')).not.toBeInTheDocument()

    await tick(1_000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(label('Bridge unreachable')).toBeInTheDocument()
  })

  it('announces "Bridge status: <label>" on a change only, not on unchanged polls', async () => {
    setReplies([async () => json(okBody), async () => json(okBody)], () => Promise.reject(new TypeError('x')))
    renderBadge()
    await settle()
    const live = screen.getByRole('status')
    expect(live).toHaveAttribute('aria-live', 'polite')
    expect(live).toHaveTextContent('Bridge status: Bridge OK')

    await tick(30_000) // second ok: unchanged
    expect(live).toHaveTextContent('Bridge status: Bridge OK')
    await tick(30_000) // fails, then the retry fails
    await tick(1_000)
    expect(live).toHaveTextContent('Bridge status: Bridge unreachable')
  })

  it('Check again is a plain refetch and recovers the badge', async () => {
    setReplies([async () => json(missingBody), async () => json(okBody)])
    renderBadge()
    await settle()
    click(label('Claude CLI missing'))
    await settle()
    click(screen.getByRole('button', { name: 'Check again' }))
    await settle()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(label('Bridge OK')).toBeInTheDocument()
  })

  it('refetches when the window regains focus', async () => {
    setReplies([async () => json(okBody)])
    renderBadge()
    await settle()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'))
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('not connected (no stored pairing): no request, points to Settings, Connect… opens it (UISET-AC7)', async () => {
    clearBridgeConfig()
    const onConnect = vi.fn()
    renderBadge(onConnect)
    await settle()
    expect(fetchMock).not.toHaveBeenCalled()
    click(label('Bridge not connected'))
    await settle()
    expect(screen.getByText('Connect the bridge to use the Library, the Generator and the Inbox.')).toBeInTheDocument()
    click(screen.getByRole('button', { name: 'Connect…' }))
    expect(onConnect).toHaveBeenCalledTimes(1)
  })

  it('unauthorized also offers Connect…; ok does not', async () => {
    setReplies([async () => errorJson('unauthorized', 401)])
    renderBadge(vi.fn())
    await settle()
    click(label('Bridge rejected the token'))
    await settle()
    expect(screen.getByRole('button', { name: 'Connect…' })).toBeInTheDocument()
  })

  it('without onConnect (not the shell) there is no Connect…', async () => {
    clearBridgeConfig()
    renderBadge()
    await settle()
    click(label('Bridge not connected'))
    await settle()
    expect(screen.queryByRole('button', { name: 'Connect…' })).not.toBeInTheDocument()
  })
})

describe('HealthBadge and the Generator share one copy (I38)', () => {
  const states = [
    ['loading', () => new Promise<Response>(() => {})],
    ['claude_missing', async () => json(missingBody)],
    ['unreachable', async () => new Response('', { status: 502 })],
    ['unauthorized', async () => errorJson('unauthorized', 401)],
    ['forbidden', async () => new Response('Blocked request', { status: 403 })],
    ['not_configured', null],
  ] as const

  it.each(states)('the badge and the Generator show the same label and reason for each state: %s', async (state, reply) => {
    if (reply) setReplies([reply])
    else clearBridgeConfig()
    renderBadge()
    await settle()
    await tick(1_000)
    expect(generatorCopy(state)).toBe(healthCopy(state))
    const { label: name, reason } = generatorCopy(state)
    click(label(name))
    await settle()
    expect(screen.getByText(reason)).toBeInTheDocument()
  })
})

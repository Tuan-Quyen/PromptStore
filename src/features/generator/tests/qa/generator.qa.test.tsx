import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '@shared/generator'
import { Providers } from '@/app/providers'
import { routes } from '@/app/router'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { CLAUDE_ID, createFakeBridge, replyError } from '../flow/fakeBridge'
import { createFakeSessionsDb } from '../flow/fakeSessionsDb'
import { createFakeHistoryDb } from '../history/fakeHistoryDb'

// Independent QA checks (PGUI r1): gaps found while mapping ACs to tests, and probes for the known findings.

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const AT = '2026-12-01T10:00:00.000Z'
const SLOW = { timeout: 8000 }

const question = {
  id: 'q1',
  text: 'Which one?',
  options: [
    { id: 'a', label: 'Option A' },
    { id: 'b', label: 'Option B' },
  ],
  recommendedOptionId: 'a',
}
const clarifyReply = { summary: 'Sum', assumptions: [], questions: [question] }
const user = (step: Message['step'], payload: Message['payload']): Message => ({ role: 'user', step, payload, at: AT })
const assistant = (step: Message['step'], payload: unknown): Message => ({
  role: 'assistant',
  step,
  payload: payload as Message['payload'],
  at: AT,
})
const readyMessages = (): Message[] => [
  user('clarify', {}),
  assistant('clarify', clarifyReply),
  user('generate', { answers: [{ questionId: 'q1', optionId: 'a', freeText: null }] }),
  assistant('generate', { name: 'done-skill', summary: 's', files: [{ path: 'SKILL.md', content: '# Done skill' }] }),
]

let sessions: ReturnType<typeof createFakeSessionsDb>
let bridge: ReturnType<typeof createFakeBridge>

function renderApp(url: string) {
  fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
  const router = createMemoryRouter(routes, { initialEntries: [url] })
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  return { router }
}

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  createFakePromptsDb().install()
  sessions = createFakeSessionsDb()
  sessions.install()
  bridge = createFakeBridge()
  bridge.install()
})
afterEach(() => vi.unstubAllGlobals())
vi.setConfig({ testTimeout: 20000 })

describe('QA: AC61 history row opens the step its status implies', () => {
  let history: ReturnType<typeof createFakeHistoryDb>
  beforeEach(() => {
    history = createFakeHistoryDb()
    history.install()
  })

  it('a ready row opens the result view with no bridge call', async () => {
    const u = userEvent.setup()
    history.add({ intent: 'Done idea', status: 'ready', messages: readyMessages(), claude_session_id: CLAUDE_ID })
    renderApp('/generator/history')
    await u.click(await screen.findByRole('link', { name: 'Done idea' }, SLOW))
    expect(await screen.findByRole('button', { name: /Save to store/ }, SLOW)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
    expect(bridge.generatorCalls()).toBe(0)
  })

  it('an error row with an unanswered turn opens its last step with Retry', async () => {
    const u = userEvent.setup()
    history.add({
      intent: 'Broken idea',
      status: 'error',
      messages: [user('clarify', {}), assistant('clarify', clarifyReply), user('clarify', { answers: [] })],
      claude_session_id: CLAUDE_ID,
    })
    renderApp('/generator/history')
    await u.click(await screen.findByRole('link', { name: 'Broken idea' }, SLOW))
    expect(await screen.findByRole('button', { name: 'Retry' }, SLOW)).toBeInTheDocument()
    expect(screen.getByText('Round 1 of 3')).toBeInTheDocument()
    expect(bridge.generatorCalls()).toBe(0)
  })
})

describe('QA: AC64 unknown id', () => {
  it('a non-uuid id is "Session not found" with no database read and no bridge call', async () => {
    renderApp('/generator/not-a-uuid')
    expect(await screen.findByText('Session not found', {}, SLOW)).toBeInTheDocument()
    expect(sessions.calls.filter((c) => c.startsWith('get:'))).toHaveLength(0)
    expect(bridge.generatorCalls()).toBe(0)
  })
})

describe('QA: E15 server-side 409', () => {
  it('a 409 session_busy from the bridge shows its message and keeps the step', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyError(409, 'session_busy'))
    sessions.add({
      status: 'clarifying',
      messages: [user('clarify', {}), assistant('clarify', clarifyReply)],
      claude_session_id: CLAUDE_ID,
    })
    renderApp(`/generator/${sessions.rows[0].id}`)
    await u.click(await screen.findByRole('button', { name: 'Continue' }, SLOW))
    expect(await screen.findByText('A request is already running for this session.', {}, SLOW)).toBeInTheDocument()
    expect(screen.getByText('Round 1 of 3')).toBeInTheDocument()
  })
})

describe('QA: F3 probe, interrupted alert before autostart', () => {
  // Known open defect F3 (non-blocking): observed failing; drop `.fails` once fixed.
  it.fails('a fresh idea session with autostart never renders the interrupted alert', async () => {
    bridge.enqueue(replyError(502, 'claude_failed')) // outcome irrelevant: only the first commits matter
    const row = sessions.add({ messages: [], claude_session_id: null })
    let seen = false
    const observer = new MutationObserver(() => {
      if (document.body.textContent?.includes('The last request did not finish.')) seen = true
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
    const router = createMemoryRouter(routes, {
      initialEntries: [{ pathname: `/generator/${row.id}`, state: { autostart: true } }],
    })
    render(
      <Providers>
        <RouterProvider router={router} />
      </Providers>,
    )
    await waitFor(() => expect(bridge.turns).toHaveLength(1), SLOW)
    await screen.findByText('Claude returned an error. Try again.', {}, SLOW)
    observer.disconnect()
    expect(seen).toBe(false)
  })
})

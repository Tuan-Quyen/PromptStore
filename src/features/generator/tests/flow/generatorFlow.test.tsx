import { StrictMode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Answer, Message } from '@shared/generator'
import type { LibraryItemInput } from '@shared/library'
import { Providers } from '@/app/providers'
import { routes } from '@/app/router'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { CLAUDE_ID, CLAUDE_ID_2, createFakeBridge, gate, hang, replyError, replyOk } from './fakeBridge'
import { createFakeLibraryDb, libraryRow } from './fakeLibraryDb'
import { createFakeSessionsDb } from './fakeSessionsDb'

// Generator flow (PROM-AC53) with the bridge mocked at `fetch` and Supabase at `supabase.from`: the real routes,
// pages, hook, machine, api and bridge client run together.

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
vi.mock('../../ResultView', async () => ({ ResultView: (await import('./stubResultView')).StubResultView }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const AT = '2026-12-01T10:00:00.000Z'
const SLOW = { timeout: 8000 } // the session page is a lazy chunk: the first render of it can be slow on a cold run

// ---------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------

const question = (id: string) => ({
  id,
  text: `Question ${id}?`,
  options: [
    { id: 'a', label: 'Option A' },
    { id: 'b', label: 'Option B' },
  ],
  recommendedOptionId: 'a',
})
const clarify = (round: number, count = 2) => ({
  summary: `Summary of round ${round}`,
  assumptions: [],
  questions: Array.from({ length: count }, (_, i) => question(`r${round}q${i + 1}`)),
})
const answersFor = (round: number, count = 2): Answer[] =>
  Array.from({ length: count }, (_, i) => ({ questionId: `r${round}q${i + 1}`, optionId: 'a', freeText: null }))

const PROMPT_TEXT = 'Review the diff with /technical-team:feature.'
const PROMPT_FILES = [{ path: 'prompt.md', content: PROMPT_TEXT }]
const generated = (name = 'pr-reviewer', files = PROMPT_FILES) => ({ name, summary: 'Reviews pull requests', files })

const user = (step: Message['step'], payload: Message['payload']): Message => ({ role: 'user', step, payload, at: AT })
const assistant = (step: Message['step'], payload: unknown): Message => ({
  role: 'assistant',
  step,
  payload: payload as Message['payload'],
  at: AT,
})
/** Stored history after clarify round `n` was answered by Claude (and the answers of the rounds before it). */
function clarified(n: number): Message[] {
  const out: Message[] = []
  for (let round = 1; round <= n; round++) {
    out.push(user('clarify', round === 1 ? {} : { answers: answersFor(round - 1) }), assistant('clarify', clarify(round)))
  }
  return out
}
const withResult = (): Message[] => [
  ...clarified(1),
  user('generate', { answers: answersFor(1) }),
  assistant('generate', generated()),
]

// ---------------------------------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------------------------------

let sessions: ReturnType<typeof createFakeSessionsDb>
let prompts: ReturnType<typeof createFakePromptsDb>
let bridge: ReturnType<typeof createFakeBridge>
let library: ReturnType<typeof createFakeLibraryDb>

const FEATURE: LibraryItemInput = { type: 'command', plugin: 'technical-team', name: 'feature', description: 'Run the feature pipeline' }
const GITHUB: LibraryItemInput = { type: 'mcp', plugin: '', name: 'github', description: null }

function renderApp(url: string, { strict = false } = {}) {
  fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
  const router = createMemoryRouter(routes, { initialEntries: [url] })
  const app = (
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  )
  render(strict ? <StrictMode>{app}</StrictMode> : app)
  return { router, where: () => router.state.location.pathname }
}

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  prompts = createFakePromptsDb()
  prompts.install()
  sessions = createFakeSessionsDb()
  sessions.install()
  library = createFakeLibraryDb([
    libraryRow({ type: 'command', name: 'feature', plugin: 'technical-team', description: 'Run the feature pipeline' }),
    libraryRow({ type: 'mcp', name: 'github' }),
  ])
  library.install()
  bridge = createFakeBridge()
  bridge.install()
})
afterEach(() => vi.unstubAllGlobals())

const heading1 = () => screen.findByRole('heading', { level: 1 }, SLOW)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const progress = (text: string | RegExp) => screen.findByText(text, {}, SLOW)

/** Stored row with `messages` and a Claude id, opened at its own route. */
function openStored(messages: Message[], extra: Parameters<typeof sessions.add>[0] = {}) {
  const row = sessions.add({ messages, claude_session_id: CLAUDE_ID, ...extra })
  return { row, ...renderApp(`/generator/${row.id}`) }
}

describe('idea to clarify (PROM-AC29, AC31, AC32, AC33, AC34, E12, LIB-AC21, AC22)', () => {
  it('Analyze creates the row, shows progress with Cancel, calls the bridge with the turn request, then shows round 1 (AC29)', async () => {
    const u = userEvent.setup()
    const turn = gate()
    bridge.enqueue(turn.script)
    const { router } = renderApp('/generator', { strict: true })

    await u.type(await screen.findByLabelText('Your idea'), 'A reviewer for pull requests')
    const analyze = screen.getByRole('button', { name: 'Analyze idea' })
    await waitFor(() => expect(analyze).toBeEnabled())
    await u.click(analyze)

    expect(await progress('Analyzing your idea…')).toBeInTheDocument()
    expect(button('Cancel')).toBeEnabled()
    const [row] = sessions.rows
    expect(sessions.rows).toHaveLength(1)
    expect(router.state.location.pathname).toBe(`/generator/${row.id}`)
    expect(router.state.location.state).toBeNull() // autostart is cleared: a reload does not start again
    await waitFor(() => expect(bridge.turns).toHaveLength(1))
    expect(bridge.turns[0]).toMatchObject({
      sessionId: row.id,
      claudeSessionId: null,
      step: 'clarify',
      libraryItems: [FEATURE, GITHUB],
      intent: 'A reviewer for pull requests',
    })
    expect(bridge.turns[0]).not.toHaveProperty('outputType')
    expect(sessions.row(row.id)?.library_items).toEqual([]) // nothing is picked or stored: the Library is sent live
    // The user message is stored before the call (D3).
    expect(sessions.messages(row.id)).toHaveLength(1)
    expect(sessions.row(row.id)?.status).toBe('clarifying')

    turn.open(clarify(1))
    expect(await screen.findByText('Round 1 of 3')).toBeInTheDocument()
    await waitFor(() => expect(sessions.messages(row.id)).toHaveLength(2))
    expect(sessions.row(row.id)?.claude_session_id).toBe(CLAUDE_ID)
    expect(bridge.turns).toHaveLength(1) // exactly one call: no double start
  }, 15_000)

  it('round 1 answered: round 2 resumes the Claude session and both pairs are stored; round counter advances (AC32)', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk(clarify(2), CLAUDE_ID_2))
    const { row } = openStored(clarified(1))

    expect(await screen.findByText('Round 1 of 3', {}, SLOW)).toBeInTheDocument()
    await u.click(button('Continue'))

    expect(await screen.findByText('Round 2 of 3')).toBeInTheDocument()
    expect(bridge.turns).toHaveLength(1)
    expect(bridge.turns[0]).toMatchObject({ step: 'clarify', claudeSessionId: CLAUDE_ID, answers: answersFor(1) })
    await waitFor(() => expect(sessions.messages(row.id)).toHaveLength(4))
    expect(sessions.row(row.id)?.claude_session_id).toBe(CLAUDE_ID_2)
    expect(sessions.row(row.id)?.status).toBe('clarifying')
  })

  it('round 3 answered starts generation, labeled Generate (AC33)', async () => {
    const u = userEvent.setup()
    const turn = gate()
    bridge.enqueue(turn.script)
    const { row } = openStored(clarified(3))

    expect(await screen.findByText('Round 3 of 3', {}, SLOW)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    await u.click(button('Generate'))

    expect(await progress('Generating files…')).toBeInTheDocument()
    expect(bridge.turns[0]).toMatchObject({ step: 'generate', claudeSessionId: CLAUDE_ID, answers: answersFor(3) })
    expect(sessions.row(row.id)?.status).toBe('generating')

    turn.open(generated())
    expect(await screen.findByRole('heading', { level: 1, name: 'pr-reviewer' })).toBeInTheDocument()
    expect(sessions.row(row.id)?.status).toBe('ready')
  })

  it('Generate now skips the remaining rounds (AC34)', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk(generated()))
    openStored(clarified(1))

    await u.click(await screen.findByRole('button', { name: 'Generate now' }, SLOW))

    expect(await screen.findByRole('heading', { level: 1, name: 'pr-reviewer' })).toBeInTheDocument()
    expect(bridge.turns).toHaveLength(1)
    expect(bridge.turns[0]).toMatchObject({ step: 'generate', answers: answersFor(1) })
  })

  it('a clarify reply with 0 questions chains the generate turn by itself (E12)', async () => {
    const u = userEvent.setup()
    const second = gate()
    bridge.enqueue(replyOk(clarify(1, 0)), second.script)
    const { row } = openStored([])
    // A stored session without messages is an interrupted first turn: Retry starts it.
    await u.click(await screen.findByRole('button', { name: 'Retry' }, SLOW))

    expect(await progress('Generating files…')).toBeInTheDocument()
    await waitFor(() => expect(bridge.turns).toHaveLength(2))
    expect(bridge.turns[0].step).toBe('clarify')
    expect(bridge.turns[1]).toMatchObject({ step: 'generate', answers: [], claudeSessionId: CLAUDE_ID })
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()

    second.open(generated())
    expect(await screen.findByRole('heading', { level: 1, name: 'pr-reviewer' })).toBeInTheDocument()
    expect(sessions.messages(row.id)).toHaveLength(4)
    expect(bridge.turns).toHaveLength(2)
  })

  it('under StrictMode a turn still runs exactly once (double effects do not repeat it)', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk(clarify(2)))
    const row = sessions.add({ messages: clarified(1), claude_session_id: CLAUDE_ID })
    renderApp(`/generator/${row.id}`, { strict: true })
    await u.click(await screen.findByRole('button', { name: 'Continue' }, SLOW))
    expect(await screen.findByText('Round 2 of 3')).toBeInTheDocument()
    expect(bridge.turns).toHaveLength(1)
    expect(sessions.messages(row.id)).toHaveLength(4)
  })

  it('Continue and Generate now are disabled while a call runs (E15)', async () => {
    const u = userEvent.setup()
    const turn = gate()
    bridge.enqueue(turn.script)
    openStored(clarified(1))

    await u.click(await screen.findByRole('button', { name: 'Continue' }, SLOW))
    expect(await progress('Thinking about your answers…')).toBeInTheDocument()
    expect(button('Continue')).toBeDisabled()
    expect(button('Generate now')).toBeDisabled()
    turn.open(clarify(2))
    expect(await screen.findByText('Round 2 of 3')).toBeInTheDocument()
    expect(button('Continue')).toBeEnabled()
  })
})

describe('failures and recovery (PROM-AC35, AC40, E14)', () => {
  it('a response that fails the schema shows "Unexpected response from Claude." and Retry works, session kept (AC35)', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk({ summary: 'only a summary' }), replyOk(clarify(2)))
    const { row } = openStored(clarified(1))

    await u.click(await screen.findByRole('button', { name: 'Continue' }, SLOW))
    expect(await screen.findByText('Unexpected response from Claude.')).toBeInTheDocument()
    expect(screen.getByText('Round 1 of 3')).toBeInTheDocument() // the step before the call is still there
    expect(sessions.row(row.id)?.status).toBe('error')
    expect(sessions.messages(row.id)).toHaveLength(3) // the valid prefix plus the unanswered user message

    await u.click(button('Retry'))
    expect(await screen.findByText('Round 2 of 3')).toBeInTheDocument()
    expect(bridge.turns).toHaveLength(2)
    expect(bridge.turns[1]).toEqual(bridge.turns[0]) // the same request
    await waitFor(() => expect(sessions.messages(row.id)).toHaveLength(4)) // the user message was replaced, not doubled
    expect(sessions.row(row.id)?.status).toBe('clarifying')
    expect(screen.queryByText('Unexpected response from Claude.')).not.toBeInTheDocument()
  })

  it('Cancel aborts the call, tells the bridge, returns to the previous step with the answers kept, row = canceled (AC40)', async () => {
    const u = userEvent.setup()
    bridge.enqueue(hang)
    const { row } = openStored(clarified(1))

    const group = await screen.findByRole('group', { name: 'Question r1q1?' }, SLOW)
    await u.click(within(group).getByRole('radio', { name: /Option B/ }))
    await u.click(button('Continue'))
    await progress('Thinking about your answers…')
    await waitFor(() => expect(bridge.turns).toHaveLength(1))
    expect(bridge.turns[0].answers?.[0]).toMatchObject({ questionId: 'r1q1', optionId: 'b' })

    await u.click(button('Cancel'))

    await waitFor(() => expect(screen.queryByText('Thinking about your answers…')).not.toBeInTheDocument())
    expect(bridge.signals[0]?.aborted).toBe(true)
    expect(bridge.cancels).toEqual([row.id])
    expect(screen.getByText('Round 1 of 3')).toBeInTheDocument()
    expect(button('Continue')).toBeEnabled()
    expect(within(screen.getByRole('group', { name: 'Question r1q1?' })).getByRole('radio', { name: /Option B/ })).toBeChecked()
    expect(sessions.row(row.id)?.status).toBe('canceled')
    expect(sessions.messages(row.id).slice(0, 2)).toEqual(clarified(1)) // the earlier messages are intact
    expect(screen.queryByText('Unexpected response from Claude.')).not.toBeInTheDocument()
  })

  it('an expired Claude session offers a restart with the saved conversation: no resume id, history sent (E14)', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyError(410, 'session_expired'), replyOk(clarify(2), CLAUDE_ID_2))
    const { row } = openStored(clarified(1))

    await u.click(await screen.findByRole('button', { name: 'Continue' }, SLOW))
    expect(await screen.findByText('This Claude session has expired.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(sessions.row(row.id)?.status).toBe('error')
    expect(bridge.turns[0].claudeSessionId).toBe(CLAUDE_ID)

    await u.click(button('Start new session with the saved conversation as context'))

    expect(await screen.findByText('Round 2 of 3')).toBeInTheDocument()
    expect(bridge.turns[1].claudeSessionId).toBeNull()
    expect(bridge.turns[1].history).toEqual(clarified(1))
    expect(bridge.turns[1].answers).toEqual(answersFor(1))
    await waitFor(() => expect(sessions.row(row.id)?.claude_session_id).toBe(CLAUDE_ID_2))
  })

  it('a timeout is retryable', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyError(504, 'timeout'), replyOk(clarify(2)))
    openStored(clarified(1))
    await u.click(await screen.findByRole('button', { name: 'Continue' }, SLOW))
    expect(await screen.findByText('Claude took longer than 120 s and was stopped.')).toBeInTheDocument()
    await u.click(button('Retry'))
    expect(await screen.findByText('Round 2 of 3')).toBeInTheDocument()
  })

  it('a failed database write before the call shows an error with Retry and does not call the bridge', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk(clarify(2)))
    openStored(clarified(1))
    await screen.findByText('Round 1 of 3', {}, SLOW)
    sessions.fail('update') // the write of the user message
    await u.click(button('Continue'))
    expect(await screen.findByText("Couldn't save the session. Try again.")).toBeInTheDocument()
    expect(bridge.turns).toHaveLength(0)

    await u.click(button('Retry'))
    expect(await screen.findByText('Round 2 of 3')).toBeInTheDocument()
    expect(bridge.turns).toHaveLength(1)
  })
})

describe('reload of a stored session (PROM-AC61, E18)', () => {
  it('clarify with answers so far: round 2 with its questions, no bridge call, no write on load', async () => {
    const { row } = openStored(clarified(2))
    expect(await screen.findByText('Round 2 of 3', {}, SLOW)).toBeInTheDocument()
    expect(screen.getByText('Summary of round 2')).toBeInTheDocument()
    expect(bridge.generatorCalls()).toBe(0)
    expect(sessions.calls).toEqual([`get:${row.id}`])
  })

  it('ready: the result view, no bridge call, no write on load', async () => {
    const { row } = openStored(withResult(), { status: 'ready' })
    expect(await screen.findByRole('heading', { level: 1, name: 'pr-reviewer' }, SLOW)).toBeInTheDocument()
    expect(screen.getByLabelText('prompt.md')).toHaveValue(PROMPT_TEXT)
    expect(bridge.generatorCalls()).toBe(0)
    expect(sessions.calls).toEqual([`get:${row.id}`])
  })

  it('an unanswered user message (bridge restarted mid-turn) shows the last step with an Alert and Retry that resumes it', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk(clarify(2)))
    const stored = [...clarified(1), user('clarify', { answers: answersFor(1) })]
    const { row } = openStored(stored, { status: 'generating' })

    expect(await screen.findByText('Round 1 of 3', {}, SLOW)).toBeInTheDocument()
    expect(screen.getByText('The last request did not finish.')).toBeInTheDocument()
    expect(bridge.generatorCalls()).toBe(0)

    await u.click(button('Retry'))
    expect(await screen.findByText('Round 2 of 3')).toBeInTheDocument()
    expect(bridge.turns[0]).toMatchObject({ step: 'clarify', claudeSessionId: CLAUDE_ID, answers: answersFor(1) })
    await waitFor(() => expect(sessions.messages(row.id)).toHaveLength(4))
  })

  it('the idea panel no longer lists Library items', async () => {
    const row = sessions.add({ intent: 'Plain idea', library_items: [FEATURE], claude_session_id: null })
    renderApp(`/generator/${row.id}`)
    expect(await screen.findByText('Plain idea', {}, SLOW)).toBeInTheDocument()
    expect(screen.queryByText('Library items:')).not.toBeInTheDocument()
    expect(screen.queryByText(/names your Library items/)).not.toBeInTheDocument()
  })

  it('a canceled idea (no valid reply yet) offers Analyze idea with the intent', async () => {
    const u = userEvent.setup()
    const turn = gate()
    bridge.enqueue(turn.script, replyOk(clarify(1)))
    const row = sessions.add({ intent: 'My idea text', library_items: [FEATURE, GITHUB], claude_session_id: null })
    renderApp(`/generator/${row.id}`)

    await u.click(await screen.findByRole('button', { name: 'Retry' }, SLOW)) // interrupted first turn
    await progress('Analyzing your idea…')
    await u.click(button('Cancel'))
    await waitFor(() => expect(sessions.row(row.id)?.status).toBe('canceled'))

    expect(await screen.findByText('My idea text')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Library items' })).not.toBeInTheDocument()
    await u.click(button('Analyze idea'))
    expect(await screen.findByText('Round 1 of 3')).toBeInTheDocument()
    expect(bridge.turns).toHaveLength(2)
    expect(bridge.turns[1]).toMatchObject({ libraryItems: [FEATURE, GITHUB] })
  })
})

describe('whole Library on every turn (GLIB)', () => {
  it("every turn sends the user's whole Library, also for a session created before", async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk(clarify(1, 1)), replyOk(generated()))
    // Retry of an interrupted first turn; a session stored with one old pick: the stored snapshot is ignored, the live Library is sent.
    const row = sessions.add({ intent: 'My idea text', library_items: [FEATURE], claude_session_id: null })
    renderApp(`/generator/${row.id}`)

    await u.click(await screen.findByRole('button', { name: 'Retry' }, SLOW))
    expect(await screen.findByText('Round 1 of 3')).toBeInTheDocument()
    await u.click(button('Generate now'))
    await waitFor(() => expect(bridge.turns).toHaveLength(2))
    expect(bridge.turns[0]).toMatchObject({ step: 'clarify', libraryItems: [FEATURE, GITHUB] })
    expect(bridge.turns[1]).toMatchObject({ libraryItems: [FEATURE, GITHUB] })
  }, 20000)

  it('a stray plugin row never reaches the request', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk(clarify(1, 1)))
    library.rows.push(libraryRow({ type: 'plugin' as never, name: 'technical-team' }))
    const row = sessions.add({ intent: 'My idea text', claude_session_id: null })
    renderApp(`/generator/${row.id}`)
    await u.click(await screen.findByRole('button', { name: 'Retry' }, SLOW))
    await waitFor(() => expect(bridge.turns).toHaveLength(1))
    expect(bridge.turns[0]).toMatchObject({ libraryItems: [FEATURE, GITHUB] })
  }, 20000)

  it('an empty or failing Library still runs the turn with []', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyOk(clarify(1, 1)))
    library.rows.length = 0
    const row = sessions.add({ intent: 'My idea text', claude_session_id: null })
    renderApp(`/generator/${row.id}`)
    await u.click(await screen.findByRole('button', { name: 'Retry' }, SLOW))
    await waitFor(() => expect(bridge.turns).toHaveLength(1))
    expect(bridge.turns[0]).toMatchObject({ libraryItems: [] })
  }, 20000)
})

describe('session states (PROM-AC48, AC64)', () => {
  it.each([
    ['an unknown id', crypto.randomUUID()],
    ['an id that is not a uuid', 'not-a-uuid'],
  ])('%s: "Session not found" with a link to history, no bridge call (AC64)', async (_name, id) => {
    renderApp(`/generator/${id}`)
    expect(await screen.findByText('Session not found', {}, SLOW)).toBeInTheDocument()
    expect(screen.getByText('It may have been deleted.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to history' })).toHaveAttribute('href', '/generator/history')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(bridge.generatorCalls()).toBe(0)
  })

  it('a load failure shows an error state with Retry, which loads the session (AC48)', async () => {
    const u = userEvent.setup()
    sessions.fail('get')
    openStored(clarified(1))
    expect(await screen.findByText("Couldn't load the session", {}, SLOW)).toBeInTheDocument()
    await u.click(button('Retry'))
    expect(await screen.findByText('Round 1 of 3')).toBeInTheDocument()
    expect(bridge.generatorCalls()).toBe(0)
  })

  it('Continue is disabled with the reason while the bridge is not OK (D7)', async () => {
    bridge.health = { bridge: 'ok', claude: { available: false, version: null } }
    openStored(clarified(1))
    expect(await screen.findByText('Round 1 of 3', {}, SLOW)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Install the Claude CLI (see README), then check again.')).toBeInTheDocument())
    expect(button('Continue')).toBeDisabled()
    expect(button('Generate now')).toBeDisabled()
  })
})

// The result screen is a stub here (see `stubResultView.tsx`): these tests cover what the session page and hook do
// around it. The screen itself, Used / Not used and Save to store are tested with LIB-T13.
describe('result hand-over: refine, cancel, new idea (PROM-AC36, AC37, LIB-AC22)', () => {
  it('Send refines with the stored result files and the whole Library, shows the new result and the turn', async () => {
    const u = userEvent.setup()
    const turn = gate()
    bridge.enqueue(turn.script)
    const { row } = openStored(withResult(), { status: 'ready', library_items: [] })

    expect(await screen.findByLabelText('prompt.md', {}, SLOW)).toHaveValue(PROMPT_TEXT)
    await u.type(screen.getByLabelText('Refine message'), 'make it shorter')
    await u.click(button('Send'))

    expect(await progress('Applying your changes…')).toBeInTheDocument()
    await waitFor(() => expect(bridge.turns).toHaveLength(1))
    expect(bridge.turns[0]).toMatchObject({
      step: 'refine',
      message: 'make it shorter',
      claudeSessionId: CLAUDE_ID,
      libraryItems: [FEATURE, GITHUB],
      files: PROMPT_FILES,
    })
    expect(sessions.row(row.id)?.status).toBe('generating')

    turn.open(generated('pr-reviewer', [{ path: 'prompt.md', content: 'Short version' }]))
    await waitFor(() => expect(screen.getByLabelText('prompt.md')).toHaveValue('Short version'))
    expect(screen.getByText('make it shorter')).toBeInTheDocument()
    await waitFor(() => expect(sessions.row(row.id)?.status).toBe('ready'))
    expect(sessions.messages(row.id)).toHaveLength(6)
  })

  it('hands the whole Library to the result screen', async () => {
    openStored(withResult(), { status: 'ready', library_items: [] })
    const list = await screen.findByRole('list', { name: 'Selected items' }, SLOW)
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['feature', 'github'])
  })

  it('a reply with two files is refused as an unexpected response; the stored result stays (LIB-AC22)', async () => {
    const u = userEvent.setup()
    const two = generated('pr-reviewer', [...PROMPT_FILES, { path: 'extra.md', content: 'x' }])
    bridge.enqueue(replyOk(two))
    const { row } = openStored(withResult(), { status: 'ready' })
    await u.type(await screen.findByLabelText('Refine message', {}, SLOW), 'more')
    await u.click(button('Send'))
    expect(await screen.findByText('Unexpected response from Claude.')).toBeInTheDocument()
    expect(screen.getByLabelText('prompt.md')).toHaveValue(PROMPT_TEXT)
    expect(sessions.row(row.id)?.status).toBe('error')
    expect(sessions.messages(row.id)).toHaveLength(5) // the valid prefix plus the unanswered refine message
  })

  it('a failed refine shows the alert with Retry; the result is unchanged', async () => {
    const u = userEvent.setup()
    bridge.enqueue(replyError(502, 'claude_failed'), replyOk(generated('pr-reviewer', [{ path: 'prompt.md', content: 'v2' }])))
    openStored(withResult(), { status: 'ready' })

    await u.type(await screen.findByLabelText('Refine message', {}, SLOW), 'change')
    await u.click(button('Send'))
    expect(await screen.findByText('Claude returned an error. Try again.')).toBeInTheDocument()
    expect(screen.getByLabelText('prompt.md')).toHaveValue(PROMPT_TEXT)

    await u.click(button('Retry'))
    await waitFor(() => expect(screen.getByLabelText('prompt.md')).toHaveValue('v2'))
  })

  it('Cancel during a refine keeps the result and the message text', async () => {
    const u = userEvent.setup()
    bridge.enqueue(hang)
    const { row } = openStored(withResult(), { status: 'ready' })
    await u.type(await screen.findByLabelText('Refine message', {}, SLOW), 'shorter')
    await u.click(button('Send'))
    await progress('Applying your changes…')
    await u.click(button('Cancel'))
    await waitFor(() => expect(sessions.row(row.id)?.status).toBe('canceled'))
    expect(bridge.cancels).toEqual([row.id])
    expect(screen.queryByText('Applying your changes…')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Refine message')).toHaveValue('shorter')
    expect(screen.getByLabelText('prompt.md')).toHaveValue(PROMPT_TEXT)
  })

  it('New idea goes to /generator', async () => {
    const u = userEvent.setup()
    const { where } = openStored(withResult(), { status: 'ready' })
    await u.click(await screen.findByRole('button', { name: 'New idea' }, SLOW))
    await waitFor(() => expect(where()).toBe('/generator'))
    expect(await heading1()).toHaveTextContent('Generate with Claude')
  })
})

describe('routes', () => {
  it('/generator is the idea page and /generator/history keeps its placeholder until PROM-T22', async () => {
    const { router } = renderApp('/generator/history')
    expect(await heading1()).toHaveTextContent('Generator history')
    await router.navigate('/generator')
    expect(await screen.findByLabelText('Your idea')).toBeInTheDocument()
  })

  it('a session link from the history route pattern renders inside the shell', async () => {
    openStored(clarified(1))
    expect(await screen.findByRole('navigation', { name: 'Main' }, SLOW)).toBeInTheDocument()
    expect(await screen.findByText('Round 1 of 3')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })
})

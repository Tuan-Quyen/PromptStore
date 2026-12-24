import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '@shared/generator'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakeSessionsDb } from './tests/flow/fakeSessionsDb'
import type * as Api from './api'
import { useGeneratorSession } from './useGeneratorSession'

// The real hook, machine and api over an in-memory row; only the bridge, the picks and the moment the reply is written are controlled.
const io = vi.hoisted(() => ({ runTurn: vi.fn(), cancelTurn: vi.fn(), hold: null as Promise<void> | null, saving: vi.fn() }))
vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
vi.mock('@/lib/bridge', async (original) => ({
  ...(await original<typeof import('@/lib/bridge')>()),
  runTurn: io.runTurn,
  cancelTurn: io.cancelTurn,
  runKeywords: vi.fn().mockResolvedValue([]),
  scanLibrary: vi.fn().mockRejectedValue(new Error('no scan')),
}))
vi.mock('@/features/dictionary/api', () => ({ loadDictionary: vi.fn().mockResolvedValue({ domains: [] }) }))
vi.mock('./catalog', () => ({ loadCategoryNames: async () => [], loadTagNames: async () => [] }))
vi.mock('./api', async (original) => {
  const api = await original<typeof Api>()
  return {
    ...api,
    appendMessage: async (...args: Parameters<typeof api.appendMessage>) => {
      if (args[1].role === 'assistant' && io.hold) {
        io.saving()
        await io.hold
      }
      return api.appendMessage(...args)
    },
  }
})

const CLAUDE = '9b2f6f1e-3c1d-4e55-9a39-0d6b1f1c2a77'
const AT = '2026-12-01T10:00:00.000Z'
const reply = (text: string) => ({ name: 'sql-review', summary: 'Reviews SQL', files: [{ path: 'prompt.md', content: text }] })
const FIRST: Message[] = [
  { role: 'user', step: 'generate', payload: { links: [] }, at: AT },
  { role: 'assistant', step: 'generate', payload: reply('first'), at: AT },
]

let db: ReturnType<typeof createFakeSessionsDb>
let release: () => void

function mount(id: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return renderHook(() => useGeneratorSession(id), { wrapper })
}
type Page = ReturnType<typeof mount>['result']
/** What the user sees: the result text (or null), and how many messages the page holds. */
const shown = (page: Page) => {
  const { base, session } = page.current.state!
  return { text: base.kind === 'result' ? base.result.files[0].content : null, messages: session?.messages.length ?? 0 }
}
const settled = (page: Page) => waitFor(() => expect(page.current.busy).toBe(false))

/** Page and row agree now, and a reload shows the same thing. */
async function expectAgreement(id: string, page: Page) {
  const now = shown(page)
  const status = db.row(id)!.status
  const kind = page.current.state!.turn.kind
  const reloaded = mount(id)
  await waitFor(() => expect(reloaded.result.current.ready).toBe(true))
  expect({ now, status, kind }).toEqual({ now: shown(reloaded.result), status: kind === 'error' ? 'error' : 'ready', kind })
}

beforeEach(() => {
  fakeSupabase.reset()
  db = createFakeSessionsDb()
  db.install()
  io.runTurn.mockReset()
  io.cancelTurn.mockReset().mockResolvedValue(undefined)
  io.saving.mockReset()
  io.hold = new Promise<void>((resolve) => (release = resolve))
})

async function cancelWhileSaving(id: string, start: (page: Page) => void) {
  const { result: page } = mount(id)
  await waitFor(() => expect(page.current.ready).toBe(true))
  act(() => start(page))
  await waitFor(() => expect(io.saving).toHaveBeenCalled())
  act(() => page.current.cancel())
  return page
}
const refine = (page: Page) => page.current.refine('shorter', [{ path: 'prompt.md', content: 'first' }])

describe('Cancel while the reply is being saved (I32)', () => {
  it('first turn, write succeeds: page, row and reload agree', async () => {
    const { id } = db.add()
    io.runTurn.mockResolvedValue({ claudeSessionId: CLAUDE, data: reply('first') })
    const page = await cancelWhileSaving(id, (p) => p.current.submitIdea())
    await act(async () => release())
    await settled(page)
    await expectAgreement(id, page)
    expect(shown(page).text).toBe('first')
  })

  it('refine, write succeeds: page, row and reload agree', async () => {
    const { id } = db.add({ messages: FIRST, claude_session_id: CLAUDE, status: 'ready' })
    io.runTurn.mockResolvedValue({ claudeSessionId: CLAUDE, data: reply('second') })
    const page = await cancelWhileSaving(id, refine)
    await act(async () => release())
    await settled(page)
    await expectAgreement(id, page)
    expect(shown(page).text).toBe('second')
  })

  it('write fails: the page shows the failure, the row says error, reload keeps the old result', async () => {
    const { id } = db.add({ messages: FIRST, claude_session_id: CLAUDE, status: 'ready' })
    io.runTurn.mockResolvedValue({ claudeSessionId: CLAUDE, data: reply('second') })
    const page = await cancelWhileSaving(id, refine)
    db.fail('update')
    await act(async () => release())
    await settled(page)
    await expectAgreement(id, page)
    expect(shown(page).text).toBe('first')
    expect(page.current.state!.turn).toMatchObject({ kind: 'error', code: 'persist_failed' })
  })

  it('Generate again after that Cancel does not lose the second reply', async () => {
    const { id } = db.add()
    io.runTurn.mockResolvedValueOnce({ claudeSessionId: CLAUDE, data: reply('first') }).mockResolvedValue({ claudeSessionId: CLAUDE, data: reply('second') })
    const page = await cancelWhileSaving(id, (p) => p.current.submitIdea())
    await act(async () => release())
    await settled(page)
    act(() => page.current.submitIdea())
    await settled(page)
    await waitFor(() => expect(shown(page).text).not.toBeNull())
    await expectAgreement(id, page)
  })

  it('CONTROL: Cancel before the reply still cancels', async () => {
    const { id } = db.add({ messages: FIRST, claude_session_id: CLAUDE, status: 'ready' })
    io.runTurn.mockImplementation((_r: unknown, signal: AbortSignal) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted')))))
    const { result: page } = mount(id)
    await waitFor(() => expect(page.current.ready).toBe(true))
    act(() => refine(page))
    await waitFor(() => expect(io.runTurn).toHaveBeenCalled())
    act(() => page.current.cancel())
    await settled(page)
    expect(db.row(id)!.status).toBe('canceled')
    expect(shown(page).text).toBe('first')
  })
})

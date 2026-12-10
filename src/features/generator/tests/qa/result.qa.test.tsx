import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '@shared/generator'
import type { LibraryItemInput } from '@shared/library'
import { Providers } from '@/app/providers'
import { routes } from '@/app/router'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { CLAUDE_ID, createFakeBridge } from '../flow/fakeBridge'
import { createFakeLibraryDb, libraryRow } from '../flow/fakeLibraryDb'
import { createFakeSessionsDb } from '../flow/fakeSessionsDb'

// QA (LIB-T13): generator result through the real route table: Used / Not used (LIB-AC23), refs stored on save
// (AC23, AC24), one prompt body with no export (AC25). A ready session is opened, so the result shows with no bridge
// call. Patched data at the `supabase.from` boundary.

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const AT = '2026-12-01T10:00:00.000Z'
const SLOW = { timeout: 8000 }
vi.setConfig({ testTimeout: 20000 })

const FEATURE: LibraryItemInput = { type: 'command', plugin: 'technical-team', name: 'feature', description: null }
const GITHUB: LibraryItemInput = { type: 'mcp', plugin: '', name: 'github', description: null }

const question = {
  id: 'q1',
  text: 'Which one?',
  options: [
    { id: 'a', label: 'Option A' },
    { id: 'b', label: 'Option B' },
  ],
  recommendedOptionId: 'a',
}
const ready = (content: string): Message[] => [
  { role: 'user', step: 'clarify', payload: {}, at: AT },
  { role: 'assistant', step: 'clarify', payload: { summary: 'Sum', assumptions: [], questions: [question] } as never, at: AT },
  { role: 'user', step: 'generate', payload: { answers: [{ questionId: 'q1', optionId: 'a', freeText: null }] }, at: AT },
  { role: 'assistant', step: 'generate', payload: { name: 'my-prompt', summary: 's', files: [{ path: 'prompt.md', content }] } as never, at: AT },
]

let bridge: ReturnType<typeof createFakeBridge>
let sessions: ReturnType<typeof createFakeSessionsDb>
let prompts: FakePromptsDb

function open(content: string, items: LibraryItemInput[]) {
  // The Library is the catalog of the session (the stored snapshot is ignored).
  createFakeLibraryDb(items.map((i) => libraryRow(i))).install()
  const row = sessions.add({ status: 'ready', library_items: [], messages: ready(content), claude_session_id: CLAUDE_ID })
  fakeSupabase.initialSession = makeSession(ADMIN_EMAIL)
  render(
    <Providers>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [`/generator/${row.id}`] })} />
    </Providers>,
  )
}
const editor = () => screen.findByRole('textbox', { name: 'Prompt' }, SLOW) as Promise<HTMLTextAreaElement>

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  prompts = createFakePromptsDb()
  prompts.install()
  prompts.categories.add('Other', { is_system: true })
  sessions = createFakeSessionsDb()
  sessions.install()
  bridge = createFakeBridge()
  bridge.install()
})
afterEach(() => vi.unstubAllGlobals())

describe('QA: AC25 one prompt body', () => {
  it('a result has one editor, no tree, no kind badge, no Export', async () => {
    open('Hello', [])
    expect(await editor()).toHaveValue('Hello')
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /export|\.zip/i })).not.toBeInTheDocument()
    expect(screen.getAllByRole('textbox', { name: 'Prompt' })).toHaveLength(1)
    expect(bridge.generatorCalls()).toBe(0)
  })
})

describe('QA: AC23 Used / Not used and save', () => {
  it('lists only the used Library item, then saves only it as a ref', async () => {
    const u = userEvent.setup()
    open('Run /technical-team:feature, see /foo:bar.', [FEATURE, GITHUB])
    await editor()
    const panel = screen.getByRole('region', { name: 'Library items' })
    expect(within(panel).getByText(/\/technical-team:feature/)).toBeInTheDocument()
    expect(within(panel).queryByText(/github/)).not.toBeInTheDocument()

    await u.click(screen.getByRole('button', { name: 'Save to store' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save to store' })
    expect(within(dialog).getByRole('list', { name: 'Saved as references' })).toHaveTextContent('/technical-team:feature')
    expect(within(dialog).queryByRole('list', { name: 'Not used, not saved' })).not.toBeInTheDocument()
    const save = within(dialog).getByRole('button', { name: 'Save to store' })
    await waitFor(() => expect(save).toBeEnabled())
    await u.click(save)
    await waitFor(() => expect(prompts.sent).toHaveLength(1))
    expect(prompts.sent[0].payload).toMatchObject({
      content: 'Run /technical-team:feature, see /foo:bar.',
      refs: [{ type: 'command', plugin: 'technical-team', name: 'feature' }],
    })
    expect(prompts.sent[0].payload).not.toHaveProperty('kind')
    expect(prompts.sent[0].payload).not.toHaveProperty('files')
  })

  it('saves the edited text: a ref used only after editing is stored', async () => {
    const u = userEvent.setup()
    open('Nothing yet', [GITHUB])
    const box = await editor()
    await u.clear(box)
    await u.type(box, 'Use the "github" MCP server.')
    await u.click(screen.getByRole('button', { name: 'Save to store' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save to store' })
    const save = within(dialog).getByRole('button', { name: 'Save to store' })
    await waitFor(() => expect(save).toBeEnabled())
    await u.click(save)
    await waitFor(() => expect(prompts.sent).toHaveLength(1))
    expect(prompts.sent[0].payload.refs).toEqual([{ type: 'mcp', plugin: '', name: 'github' }])
  })
})

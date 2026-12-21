import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '@shared/generator'
import type { LinkRef } from '@shared/library'
import { Providers } from '@/app/providers'
import { routes } from '@/app/router'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { CLAUDE_ID, createFakeBridge } from '../flow/fakeBridge'
import { createFakeSessionsDb } from '../flow/fakeSessionsDb'

// QA (LIB-T13, DICT): generator result through the real route table: what was sent with the prompt, refs stored on save
// from the session's links (a plugin link stores none), one prompt body with no export (AC25). A ready session is
// opened, so the result shows with no bridge call. Patched data at the `supabase.from` boundary.

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const AT = '2026-12-01T10:00:00.000Z'
const SLOW = { timeout: 8000 }
vi.setConfig({ testTimeout: 20000 })

const GITHUB: LinkRef = { type: 'skill', plugin: '', name: 'github' }
const PLUGIN: LinkRef = { type: 'plugin', plugin: '', name: 'technical-team' }
const MCP: LinkRef = { type: 'mcp', plugin: '', name: 'postgres' }

const ready = (content: string, links: LinkRef[] = []): Message[] => [
  { role: 'user', step: 'clarify', payload: {}, at: AT },
  { role: 'assistant', step: 'clarify', payload: { summary: 'Sum', assumptions: [], questions: [] } as never, at: AT },
  { role: 'user', step: 'generate', payload: links.length > 0 ? { links } : {}, at: AT },
  { role: 'assistant', step: 'generate', payload: { name: 'my-prompt', summary: 's', files: [{ path: 'prompt.md', content }] } as never, at: AT },
]

let bridge: ReturnType<typeof createFakeBridge>
let sessions: ReturnType<typeof createFakeSessionsDb>
let prompts: FakePromptsDb

function open(content: string, links: LinkRef[]) {
  const row = sessions.add({ status: 'ready', library_items: [], messages: ready(content, links), claude_session_id: CLAUDE_ID })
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

describe('QA: DICT-AC4 installed tools used and save', () => {
  it('lists the call lines sent, then saves the skill and MCP links as refs and no plugin ref', async () => {
    const u = userEvent.setup()
    open('Use the Skill tool: github\nUse the plugin: technical-team\nUse the MCP server: postgres\n\nReview it.', [GITHUB, PLUGIN, MCP])
    await editor()
    const panel = screen.getByRole('region', { name: 'Installed tools used' })
    expect(within(panel).getByText('Use the Skill tool: github')).toBeInTheDocument()
    expect(within(panel).getByText('Use the plugin: technical-team')).toBeInTheDocument()
    expect(within(panel).getByText('Use the MCP server: postgres')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Library items' })).not.toBeInTheDocument()

    await u.click(screen.getByRole('button', { name: 'Save to store' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save to store' })
    expect(within(dialog).getByRole('list', { name: 'Saved as references' })).toHaveTextContent('github')
    const save = within(dialog).getByRole('button', { name: 'Save to store' })
    await waitFor(() => expect(save).toBeEnabled())
    await u.click(save)
    await waitFor(() => expect(prompts.sent).toHaveLength(1))
    expect(prompts.sent[0].payload).toMatchObject({
      content: 'Use the Skill tool: github\nUse the plugin: technical-team\nUse the MCP server: postgres\n\nReview it.',
      refs: [
        { type: 'skill', plugin: '', name: 'github' },
        { type: 'mcp', plugin: '', name: 'postgres' },
      ],
    })
    expect(prompts.sent[0].payload).not.toHaveProperty('kind')
    expect(prompts.sent[0].payload).not.toHaveProperty('files')
  })

  it('a session saved before DICT says no keywords and no links, and saves no refs', async () => {
    const u = userEvent.setup()
    open('Plain prompt', [])
    await editor()
    expect(screen.queryByRole('region', { name: 'Keywords used' })).not.toBeInTheDocument() // DICT-AC13
    expect(screen.queryByRole('region', { name: 'Installed tools used' })).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Save to store' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save to store' })
    const save = within(dialog).getByRole('button', { name: 'Save to store' })
    await waitFor(() => expect(save).toBeEnabled())
    await u.click(save)
    await waitFor(() => expect(prompts.sent).toHaveLength(1))
    expect(prompts.sent[0].payload.refs).toEqual([])
  })
})

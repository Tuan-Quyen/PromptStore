import { beforeEach, describe, expect, it, vi } from 'vitest'
import { scanOfRows } from '@/features/library/fakeScan'
import { act, mountSession, PICKS, row, waitFor } from './sessionHarness'
import { mocks } from './sessionMocks'

vi.mock('../../api', async (importOriginal) => {
  const { mocks } = await import('./sessionMocks')
  return { ...(await importOriginal<typeof import('../../api')>()), getSession: mocks.getSession, appendMessage: mocks.appendMessage, setStatus: mocks.setStatus }
})
vi.mock('@/lib/bridge', async (importOriginal) => {
  const { mocks } = await import('./sessionMocks')
  return { ...(await importOriginal<typeof import('@/lib/bridge')>()), runTurn: mocks.runTurn, runKeywords: mocks.runKeywords, cancelTurn: mocks.cancelTurn, scanLibrary: mocks.scanLibrary }
})
vi.mock('@/features/dictionary/api', async () => ({ loadDictionary: (await import('./sessionMocks')).mocks.loadDictionary }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }))

beforeEach(() => vi.clearAllMocks())

const scan = scanOfRows([
  { type: 'skill', plugin: '', name: 'sql-review', description: 'Reviews SQL for the team' },
  { type: 'skill', plugin: '', name: 'plan', description: 'Plan work' },
  { type: 'mcp', plugin: '', name: 'github', description: 'GitHub server' },
  { type: 'skill', plugin: 'old-tools', name: 'cleanup', disabled: true },
  { type: 'skill', plugin: '', name: 'unrelated-thing', description: 'Never mentioned' },
])

describe('installed skills, plugins and MCP go to Claude as title plus one call line only, never a list or description', () => {
  it('the request and the stored message carry the matched links as identity only', async () => {
    const { result } = mountSession(row({ intent: 'a sql review of my github pull requests, then cleanup, then plan it' }))
    await waitFor(() => expect(result.current.ready).toBe(true))
    mocks.scanLibrary.mockResolvedValue(scan)
    mocks.runKeywords.mockResolvedValue([{ domain: 'Core technical', keyword: 'cleanup' }, ...PICKS])
    act(() => result.current.submitIdea())
    await waitFor(() => expect(mocks.runTurn).toHaveBeenCalledTimes(1))
    const request = mocks.runTurn.mock.calls[0]![0]
    // sql-review (two words, in the idea) and github (MCP, in the idea). plan: one-word skill, the idea alone is not enough. cleanup: turned off.
    expect(request.links).toEqual([
      { type: 'skill', plugin: '', name: 'sql-review' },
      { type: 'mcp', plugin: '', name: 'github' },
    ])
    for (const link of request.links) expect(Object.keys(link).sort()).toEqual(['name', 'plugin', 'type'])
    expect(mocks.appendMessage.mock.calls.at(-2)![1].payload).toMatchObject({ links: request.links })
  })

  it('no Library list or description reaches any call, including the keyword step', async () => {
    const { result } = mountSession(row({ intent: 'a sql review of my github pull requests', library_items: [{ type: 'skill', plugin: '', name: 'github', description: 'Old pick' }] }))
    await waitFor(() => expect(result.current.ready).toBe(true))
    mocks.scanLibrary.mockResolvedValue(scan)
    act(() => result.current.submitIdea())
    await waitFor(() => expect(mocks.runTurn).toHaveBeenCalledTimes(1))
    for (const call of [mocks.runKeywords.mock.calls[0]![0], mocks.runTurn.mock.calls[0]![0]]) {
      const text = JSON.stringify(call)
      for (const secret of ['Reviews SQL for the team', 'GitHub server', 'Never mentioned', 'unrelated-thing', 'Old pick']) expect(text).not.toContain(secret)
      expect(call).not.toHaveProperty('libraryItems')
      expect(call).not.toHaveProperty('libraryResumed')
    }
  })

  it('a scan that fails sends no links and the turn still runs', async () => {
    const { result } = mountSession(row({ intent: 'a sql review' }))
    await waitFor(() => expect(result.current.ready).toBe(true))
    mocks.scanLibrary.mockRejectedValue(new Error('network'))
    act(() => result.current.submitIdea())
    await waitFor(() => expect(result.current.view).toBe('result'))
    expect(mocks.runTurn.mock.calls[0]![0].links).toEqual([])
  })

  it('an interrupted session resends its stored links on Retry', async () => {
    const links = [{ type: 'skill', plugin: '', name: 'pdf' }]
    const stored = [{ role: 'user', step: 'generate', payload: { links, keywords: [] }, at: '2026-12-02T10:00:01.000Z' }]
    const { result } = mountSession(row({ messages: stored }))
    await waitFor(() => expect(result.current.state?.turn).toMatchObject({ kind: 'error', code: 'interrupted' }))
    act(() => result.current.retry())
    await waitFor(() => expect(mocks.runTurn).toHaveBeenCalledTimes(1))
    expect(mocks.runTurn.mock.calls[0]![0]).toMatchObject({ links })
  })
})

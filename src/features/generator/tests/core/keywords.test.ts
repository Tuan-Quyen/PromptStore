import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, DICT, mountSession, PICKS, row, SID, waitFor } from './sessionHarness'
import { mocks } from './sessionMocks'
import { dictionaryNames } from '../../keywords'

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

const IDEA = 'làm app bán bánh online'
const generate = async (stored = row({ intent: IDEA })) => {
  const mounted = mountSession(stored)
  await waitFor(() => expect(mounted.result.current.ready).toBe(true))
  return mounted
}

describe('"làm app bán bánh online" generates with chosen keywords and no user pick', () => {
  it('step K gets the dictionary names only, then the turn carries its picks, and the stored message too', async () => {
    const { result } = await generate()
    mocks.runKeywords.mockResolvedValue(PICKS)
    act(() => result.current.submitIdea())
    await waitFor(() => expect(mocks.runTurn).toHaveBeenCalledTimes(1))

    expect(mocks.runKeywords).toHaveBeenCalledTimes(1)
    const asked = mocks.runKeywords.mock.calls[0]![0]
    expect(asked).toEqual({
      sessionId: SID,
      intent: IDEA,
      dictionary: [
        { domain: 'Core technical', keywords: ['Index', 'Cache'] },
        { domain: 'E-commerce', keywords: ['Checkout', 'Payments', 'Inventory'] },
      ],
    })
    expect(JSON.stringify(asked)).not.toContain('Nghĩa')
    expect(mocks.runTurn.mock.calls[0]![0]).toMatchObject({ sessionId: SID, step: 'generate', keywords: PICKS, links: [] })
    const writes = mocks.appendMessage.mock.calls.map((c) => c[1].payload)
    expect(writes[0]).toEqual({}) // a reload from here on can Retry
    expect(writes[1]).toEqual({ keywords: PICKS, links: [] })
    await waitFor(() => expect(result.current.view).toBe('result'))
  })

  it('the progress step moves from choosing to writing, and the turn runs once', async () => {
    const { result } = await generate()
    let release!: (v: unknown) => void
    mocks.runKeywords.mockReturnValue(new Promise((r) => (release = r)))
    act(() => result.current.submitIdea())
    await waitFor(() => expect(mocks.runKeywords).toHaveBeenCalled())
    expect(result.current.state?.turn).toMatchObject({ kind: 'running', choosing: true })
    expect(mocks.runTurn).not.toHaveBeenCalled()
    release(PICKS)
    await waitFor(() => expect(mocks.runTurn).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(result.current.view).toBe('result'))
    expect(mocks.runTurn).toHaveBeenCalledTimes(1)
    expect(mocks.runKeywords).toHaveBeenCalledTimes(1)
  })

  it('installed items are matched in code against the idea and the chosen keywords, never sent as a list', async () => {
    const { scanOfRows } = await import('@/features/library/fakeScan')
    const { result } = await generate()
    mocks.scanLibrary.mockResolvedValue(scanOfRows([{ type: 'mcp', plugin: '', name: 'stripe', description: 'Payments API' }, { type: 'skill', plugin: '', name: 'pdf' }]))
    mocks.runKeywords.mockResolvedValue([{ domain: 'E-commerce', keyword: 'Stripe' }])
    act(() => result.current.submitIdea())
    await waitFor(() => expect(mocks.runTurn).toHaveBeenCalledTimes(1))
    const request = mocks.runTurn.mock.calls[0]![0]
    expect(request.links).toEqual([{ type: 'mcp', plugin: '', name: 'stripe' }])
    expect(JSON.stringify(request)).not.toContain('Payments API')
  })
})

describe('keywords never block the turn', () => {
  it.each([
    ['the dictionary cannot be read', () => mocks.loadDictionary.mockRejectedValue(new Error('network'))],
    ['the dictionary is empty (not seeded)', () => mocks.loadDictionary.mockResolvedValue({ domains: [] })],
  ])('%s: no keyword step, the turn runs with no keywords', async (_name, arrange) => {
    const { result } = await generate()
    arrange()
    act(() => result.current.submitIdea())
    await waitFor(() => expect(result.current.view).toBe('result'))
    expect(mocks.runKeywords).not.toHaveBeenCalled()
    const request = mocks.runTurn.mock.calls[0]![0]
    expect(request).not.toHaveProperty('keywords')
    expect(request.links).toEqual([])
    expect(mocks.appendMessage.mock.calls.at(-2)![1].payload).toEqual({ links: [] })
  })

  it('the keyword step failing: the turn runs without keywords and shows no error', async () => {
    const { result } = await generate()
    mocks.runKeywords.mockRejectedValue(new Error('boom'))
    act(() => result.current.submitIdea())
    await waitFor(() => expect(result.current.view).toBe('result'))
    expect(mocks.runTurn.mock.calls[0]![0]).not.toHaveProperty('keywords')
    expect(result.current.state?.turn.kind).toBe('idle')
  })

  it('Cancel while choosing stops the step and never starts the turn', async () => {
    const { result } = await generate()
    mocks.runKeywords.mockImplementation((_req: unknown, signal: AbortSignal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))))
    act(() => result.current.submitIdea())
    await waitFor(() => expect(mocks.runKeywords).toHaveBeenCalled())
    act(() => result.current.cancel())
    await waitFor(() => expect(mocks.cancelTurn).toHaveBeenCalledWith(SID))
    await waitFor(() => expect(result.current.state?.turn.kind).toBe('idle'))
    expect(mocks.runTurn).not.toHaveBeenCalled()
  })
})

describe('Retry and refine', () => {
  it('Retry after the turn failed resends the chosen keywords and does not ask again', async () => {
    const { result } = await generate()
    mocks.runKeywords.mockResolvedValue(PICKS)
    mocks.runTurn.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'timeout' }))
    act(() => result.current.submitIdea())
    await waitFor(() => expect(result.current.state?.turn.kind).toBe('error'))
    expect(result.current.state?.turn).toMatchObject({ choosing: false })
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.view).toBe('result'))
    expect(mocks.runKeywords).toHaveBeenCalledTimes(1)
    expect(mocks.runTurn.mock.calls[1]![0]).toMatchObject({ keywords: PICKS })
  })

  it('Retry after the keyword step failed tries the step again', async () => {
    const { result } = await generate()
    mocks.runKeywords.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(PICKS)
    mocks.runTurn.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'timeout' }))
    act(() => result.current.submitIdea())
    await waitFor(() => expect(result.current.state?.turn.kind).toBe('error'))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.view).toBe('result'))
    expect(mocks.runKeywords).toHaveBeenCalledTimes(2)
    expect(mocks.runTurn.mock.calls[1]![0]).toMatchObject({ keywords: PICKS })
  })

  it('an interrupted session resends its stored picks as saved, even if the dictionary dropped them', async () => {
    const stored = [{ role: 'user', step: 'generate', payload: { keywords: PICKS, links: [] }, at: '2026-12-02T10:00:01.000Z' }]
    const { result } = mountSession(row({ messages: stored }))
    await waitFor(() => expect(result.current.state?.turn).toMatchObject({ kind: 'error', code: 'interrupted' }))
    act(() => result.current.retry())
    await waitFor(() => expect(mocks.runTurn).toHaveBeenCalledTimes(1))
    expect(mocks.runTurn.mock.calls[0]![0]).toMatchObject({ keywords: PICKS, links: [] })
    expect(mocks.runKeywords).not.toHaveBeenCalled()
  })

  it('a refine turn runs no keyword step and sends no picks', async () => {
    const { result } = await generate()
    mocks.runKeywords.mockResolvedValue(PICKS)
    act(() => result.current.submitIdea())
    await waitFor(() => expect(result.current.view).toBe('result'))
    act(() => result.current.refine('shorter', [{ path: 'prompt.md', content: 'x' }]))
    await waitFor(() => expect(mocks.runTurn).toHaveBeenCalledTimes(2))
    expect(mocks.runTurn.mock.calls[1]![0]).toMatchObject({ step: 'refine' })
    expect(mocks.runTurn.mock.calls[1]![0]).not.toHaveProperty('keywords')
    expect(mocks.runKeywords).toHaveBeenCalledTimes(1)
  })
})

describe('stored sessions from before DICT still parse', () => {
  it('a user message with an empty payload loads and answers', async () => {
    const old = row({
      claude_session_id: crypto.randomUUID(),
      messages: [
        { role: 'user', step: 'generate', payload: {}, at: '2026-12-02T10:00:01.000Z' },
        { role: 'assistant', step: 'generate', payload: { name: 'a', summary: 's', files: [{ path: 'prompt.md', content: 'x' }] }, at: '2026-12-02T10:00:02.000Z' },
      ],
    })
    const { result } = mountSession(old)
    await waitFor(() => expect(result.current.view).toBe('result'))
    expect(mocks.runTurn).not.toHaveBeenCalled()
    expect(mocks.runKeywords).not.toHaveBeenCalled()
  })

  it('a stored pick that is not a valid shape ends the valid prefix instead of throwing', async () => {
    const bad: unknown = [{ role: 'user', step: 'generate', payload: { keywords: [{ domain: '', keyword: 'x' }] }, at: '2026-12-02T10:00:01.000Z' }]
    const { result } = mountSession(row({ messages: bad }))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.state?.session?.messages).toEqual([])
  })
})

describe('the result page keeps no Keywords used code (DICT-AC13)', () => {
  it('the module only builds the names the keyword step is sent', async () => {
    expect(Object.keys(await import('../../keywords')).sort()).toEqual(['dictionaryNames'])
  })
})

describe('dictionaryNames', () => {
  it('lists names by domain without sections, meanings or notes, each name once', () => {
    const dup = { domains: [{ ...DICT.domains[0]!, sections: [{ name: 'A', keywords: [{ keyword: 'Index', meaning: 'm', note: 'n' }] }, { name: 'B', keywords: [{ keyword: 'index', meaning: 'm', note: 'n' }, { keyword: 'Cache', meaning: 'm', note: 'n' }] }] }] }
    expect(dictionaryNames(dup)).toEqual([{ domain: 'Core technical', keywords: ['Index', 'Cache'] }])
  })
})

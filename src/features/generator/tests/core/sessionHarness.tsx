import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import type { Dictionary } from '@shared/dictionary'
import type { GenerationResult } from '@shared/generator'
import { emptyScan } from '@/features/library/fakeScan'
import { useGeneratorSession } from '../../useGeneratorSession'
import { mocks } from './sessionMocks'

export const SID = crypto.randomUUID()
export const CLAUDE = crypto.randomUUID()
const kw = (keyword: string) => ({ keyword, meaning: `Nghĩa của ${keyword}`, note: 'Ghi chú' })
/** A small dictionary: meanings exist here only to prove they never reach the bridge. */
export const DICT: Dictionary = {
  domains: [
    { slug: 'core-technical', name: 'Core technical', group: 'Technical', core: [], sections: [{ name: 'Data', keywords: [kw('Index'), kw('Cache')] }] },
    { slug: 'e-commerce', name: 'E-commerce', group: 'Business', core: [], sections: [{ name: 'Selling', keywords: [kw('Checkout'), kw('Payments'), kw('Inventory')] }] },
  ],
}
export const PICKS = [
  { domain: 'E-commerce', keyword: 'Checkout' },
  { domain: 'E-commerce', keyword: 'Payments' },
]

export const RESULT: GenerationResult = { name: 'sql-review', summary: 'Reviews SQL', files: [{ path: 'prompt.md', content: 'Review SQL.' }] }

/** A session row with an empty history, as the idea page creates it. */
export const row = (over: Record<string, unknown> = {}) => ({
  id: SID,
  intent: 'Review SQL with PostgreSQL and use pdf',
  library_items: [],
  status: 'generating',
  messages: [],
  claude_session_id: null,
  created_at: '2026-12-02T10:00:00.000Z',
  updated_at: '2026-12-02T10:00:00.000Z',
  ...over,
})

export function mountSession(stored = row()) {
  mocks.getSession.mockResolvedValue(stored)
  mocks.appendMessage.mockResolvedValue(undefined)
  mocks.setStatus.mockResolvedValue(undefined)
  mocks.runTurn.mockResolvedValue({ claudeSessionId: CLAUDE, data: RESULT })
  mocks.runKeywords.mockResolvedValue([])
  mocks.loadDictionary.mockResolvedValue(DICT)
  mocks.scanLibrary.mockResolvedValue(emptyScan())
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  return renderHook(() => useGeneratorSession(SID), { wrapper })
}

export { act, waitFor }

import { vi } from 'vitest'

/** The effects of the session hook, patched at their boundary: Supabase rows (api), the bridge client and the dictionary read. */
export const mocks = {
  getSession: vi.fn(),
  appendMessage: vi.fn(),
  setStatus: vi.fn(),
  runTurn: vi.fn(),
  runKeywords: vi.fn(),
  cancelTurn: vi.fn(),
  scanLibrary: vi.fn(),
  loadDictionary: vi.fn(),
}

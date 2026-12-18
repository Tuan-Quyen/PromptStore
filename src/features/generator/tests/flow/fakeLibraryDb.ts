import { vi } from 'vitest'
import { emptyScan, scanOfRows } from '@/features/library/fakeScan'
import type { LibraryRow } from '@/features/library'
import * as bridge from '@/lib/bridge'

// In-memory stand-in for the Library, patched at the `scanLibrary` boundary (the bridge's `GET /api/library/scan`): the
// rows are served as the scan they flatten to. A skill or MCP with no plugin is a user entry; one with a plugin joins it.

let n = 0
export const libraryRow = (over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow => ({
  id: `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`,
  plugin: '',
  description: null,
  disabled: false,
  ...over,
})

export function createFakeLibraryDb(rows: LibraryRow[] = []) {
  const db = {
    rows,
    /** Number of scans the UI made. */
    reads: 0,
    install() {
      vi.spyOn(bridge, 'scanLibrary').mockImplementation(async () => {
        db.reads += 1
        return structuredClone(db.rows.length ? scanOfRows(db.rows) : emptyScan())
      })
    },
  }
  return db
}

export type FakeLibraryDb = ReturnType<typeof createFakeLibraryDb>

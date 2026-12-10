import { fakeSupabase } from '@/features/auth/fakeSupabase'
import type { LibraryRow } from '@/features/library'

// In-memory stand-in for `public.library_items`, patched at the `supabase.from` boundary like the other fakes. It only
// models what the generator pages read: `select(columns).in('type', ['command', 'skill'])` of the whole list (the idea page and its picker).

let n = 0
export const libraryRow = (over: Partial<LibraryRow> & Pick<LibraryRow, 'type' | 'name'>): LibraryRow => ({
  id: `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`,
  plugin: '',
  description: null,
  ...over,
})

export function createFakeLibraryDb(rows: LibraryRow[] = []) {
  const db = {
    rows,
    /** Number of `select` calls the UI made. */
    reads: 0,
    install() {
      const previous = fakeSupabase.from.getMockImplementation()
      fakeSupabase.from.mockImplementation((table: string) =>
        table === 'library_items'
          ? {
              select: () => ({
                // The api lists commands and skills only: legacy `plugin` and `mcp` rows are skipped.
                in: (_column: string, values: string[]) => {
                  db.reads += 1
                  return Promise.resolve({ data: structuredClone(db.rows.filter((r) => values.includes(r.type))), error: null })
                },
              }),
            }
          : previous?.(table),
      )
    },
  }
  return db
}

export type FakeLibraryDb = ReturnType<typeof createFakeLibraryDb>

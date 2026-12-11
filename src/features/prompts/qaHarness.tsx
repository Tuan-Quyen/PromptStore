import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { vi } from 'vitest'
import { Providers } from '@/app/providers'
import { routes } from '@/app/router'
import { ADMIN_EMAIL, fakeSupabase, makeSession } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'

// QA harness (team-qa): the real route table, shell and providers over the developers' table fake.
// Patched data at the `supabase.from` / `supabase.rpc` boundary; never the network, never a real project.
// Each test file still declares its own `vi.mock('@/lib/supabase')` and `vi.mock('sonner')`.

export const ID = {
  design: 'aaaaaaaa-0000-4000-8000-000000000001',
  writing: 'aaaaaaaa-0000-4000-8000-000000000002',
  other: 'aaaaaaaa-0000-4000-8000-000000000003',
  p1: 'bbbbbbbb-0000-4000-8000-000000000001',
  p2: 'bbbbbbbb-0000-4000-8000-000000000002',
  p3: 'bbbbbbbb-0000-4000-8000-000000000003',
}

const healthOk = { bridge: 'ok', claude: { available: true, version: '2.1.333' } }

/** A table fake whose category delete moves the prompts it holds (the two developer fakes keep separate rows). */
export function setupDb(): FakePromptsDb {
  fakeSupabase.reset()
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  const db = createFakePromptsDb()
  db.install()
  Object.defineProperty(db.categories, 'prompts', { get: () => db.rows, configurable: true })
  // Only a head select with `eq` filters is counted here (`count:<id>`); the page's own `{ count: 'exact' }` select goes to the fake. The delete dialog's "N prompts will move" needs it.
  const original = fakeSupabase.from.getMockImplementation()!
  fakeSupabase.from.mockImplementation((table: string) => {
    const query = original(table)
    if (table !== 'prompts') return query
    const select = query.select.bind(query)
    query.select = (columns?: string, options?: { head?: boolean; count?: 'exact' }) => {
      if (!options?.head) return select(columns, options)
      const eqs: Array<[string, unknown]> = []
      const counter = {
        eq(column: string, value: unknown) {
          eqs.push([column, value])
          return counter
        },
        then(onfulfilled?: (v: unknown) => unknown, onrejected?: (r: unknown) => unknown) {
          db.calls.push(`count:${eqs[0]?.[1]}`)
          const count = db.rows.filter((r) => eqs.every(([c, v]) => (r as Record<string, unknown>)[c] === v)).length
          return Promise.resolve({ data: null, error: null, count }).then(onfulfilled, onrejected)
        },
      }
      return counter
    }
    return query
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(healthOk), { headers: { 'Content-Type': 'application/json' } })),
  )
  return db
}

/** Category with a real UUID, so it passes the `?category=` and editor id checks. */
export function addCategory(db: FakePromptsDb, name: string, id: string, is_system = false) {
  const row = db.categories.add(name, { is_system })
  row.id = id
  return row
}

export function renderApp(url: string, { email = ADMIN_EMAIL }: { email?: string | null } = {}) {
  fakeSupabase.initialSession = email ? makeSession(email) : null
  const router = createMemoryRouter(routes, { initialEntries: [url] })
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  const where = () => `${router.state.location.pathname}${router.state.location.search}`
  return { router, where }
}

export const sidebar = () => screen.getByRole('navigation', { name: 'Main' })

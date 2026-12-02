// Live RLS and trigger test against the real Supabase project (PROM-AC8, AC13, AC16, AC19, AC22, AC22a, I5;
// LIB-AC5, AC6, AC26, AC27, AC28, E22; PTE-AC18, AC24, E12, E14).
// Collected only by the Vitest project `live` (`npm run test:live`); `npm test` never includes it.
// sync_library with mark_missing = true marks every other Library row of the caller missing, so it is
// called ONLY as LIVE_TEST_USER_B (never the admin); B's Library rows of this run are deleted in afterAll.
// Needs migrations 0001 and 0002 applied. Without 0002 (probed read-only in beforeAll) every LIB-* test is
// skipped before it writes anything and the test 'schema: migration 0002 applied' fails, so the run is not green.
// Same for 0003 (prompts.variables): without it the PTE test is skipped and 'schema: migration 0003 applied' fails.
// Every insert records any id it returns (track), so afterAll leaves nothing behind even if a rejection regresses.
// Needs, in .env:
//   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY,
//   LIVE_TEST_USER_A_EMAIL, LIVE_TEST_USER_A_PASSWORD, LIVE_TEST_USER_B_EMAIL, LIVE_TEST_USER_B_PASSWORD.
// Two existing, confirmed users; every row this test creates is removed in afterAll ("Other" stays:
// it is undeletable by design). AC19 concurrency is only proven on a user's first run (no categories yet).
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const REQUIRED = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'LIVE_TEST_USER_A_EMAIL',
  'LIVE_TEST_USER_A_PASSWORD',
  'LIVE_TEST_USER_B_EMAIL',
  'LIVE_TEST_USER_B_PASSWORD',
] as const

const DEFAULT_CATEGORIES = ['Engineer', 'Research', 'Marketing', 'Video', 'Writing', 'Other']
const RUN = Date.now().toString(36)

type Row = Record<string, unknown> & { id: string }

function env(name: (typeof REQUIRED)[number]): string {
  return process.env[name] ?? ''
}

function newClient(): SupabaseClient {
  return createClient(env('VITE_SUPABASE_URL'), env('VITE_SUPABASE_PUBLISHABLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

async function signedIn(email: string, password: string): Promise<{ client: SupabaseClient; userId: string }> {
  const client = newClient()
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error || !data.user) throw new Error(`sign-in failed for ${email}: ${error?.message ?? 'no user'}`)
  return { client, userId: data.user.id }
}

/** Unwraps a PostgREST result, failing the test with the server message. */
function ok<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  if (result.data === null) throw new Error('no data')
  return result.data
}

let a: SupabaseClient
let b: SupabaseClient
let anon: SupabaseClient
let userA = ''
let userB = ''
const created = { prompts: [] as string[], categories: [] as string[], sessions: [] as string[], library: [] as string[] }
let schema0002 = false
let schema0003 = false

// Postgres / PostgREST codes for a missing table or column (0002 not applied).
const MISSING_SCHEMA = new Set(['42P01', '42703', 'PGRST204', 'PGRST205'])
// Each LIB-* test starts with ctx.skip(!schema0002, NO_0002): skipped before any write; the schema test fails.
const NO_0002 = 'migration 0002 not applied (no library_items or prompts.refs): LIB tests skipped, nothing written'
const NO_0003 = 'migration 0003 not applied (no prompts.variables): PTE test skipped, nothing written'

/** Records every row an insert returned, so afterAll removes it even when an expected rejection regresses. */
function track<R extends { data: { id: string }[] | null }>(list: string[], res: R): R {
  for (const row of res.data ?? []) list.push(row.id)
  return res
}

/** True when the probe succeeded, false when 0002's table or column is missing; any other error fails the run. */
function present(res: { error: { code?: string; message: string } | null }): boolean {
  if (!res.error) return true
  if (MISSING_SCHEMA.has(res.error.code ?? '')) return false
  throw new Error(`schema probe failed: ${res.error.code ?? ''} ${res.error.message}`)
}

// Every Library identity this run creates ends in `-${RUN}` (names match shared/library.ts:LIBRARY_NAME).
const LIB_SUFFIX = `-${RUN}`
type Item = Record<string, unknown>
type SyncResult = { upserted: number; marked_missing: number }

function skillItem(name: string, description: string | null = 'live skill'): Item {
  return { type: 'skill', marketplace: '', plugin: '', name: `${name}${LIB_SUFFIX}`, description, transport: null, details: {} }
}

/** sync_library as user B only (see header). */
async function syncB(items: Item[], markMissing: boolean, keep: Item[] = []): Promise<SyncResult> {
  return ok<SyncResult>(await b.rpc('sync_library', { items, mark_missing: markMissing, keep }))
}

async function libraryB(): Promise<Row[]> {
  return ok(
    await b
      .from('library_items')
      .select('id, type, marketplace, plugin, name, description, missing, created_at')
      .like('name', `%${LIB_SUFFIX}`)
      .order('name'),
  ) as Row[]
}

async function createCategory(client: SupabaseClient, name: string): Promise<Row> {
  const row = ok(await client.from('categories').insert({ name }).select().single<Row>())
  created.categories.push(row.id)
  return row
}

async function createPrompt(client: SupabaseClient, fields: Record<string, unknown> = {}): Promise<Row> {
  const row = ok(
    await client
      .from('prompts')
      .insert({ title: `live ${RUN}`, content: 'live test content', ...fields })
      .select()
      .single<Row>(),
  )
  created.prompts.push(row.id)
  return row
}

async function getPrompt(client: SupabaseClient, id: string): Promise<Row> {
  return ok(await client.from('prompts').select().eq('id', id).single<Row>())
}

async function otherId(client: SupabaseClient): Promise<string> {
  return ok(await client.from('categories').select('id').eq('is_system', true).single<Row>()).id
}

beforeAll(async () => {
  const missing = REQUIRED.filter((name) => !process.env[name])
  if (missing.length > 0) {
    throw new Error(`live test env missing: ${missing.join(', ')} (.env)`)
  }
  const sa = await signedIn(env('LIVE_TEST_USER_A_EMAIL'), env('LIVE_TEST_USER_A_PASSWORD'))
  const sb = await signedIn(env('LIVE_TEST_USER_B_EMAIL'), env('LIVE_TEST_USER_B_PASSWORD'))
  if (sa.userId === sb.userId) throw new Error('LIVE_TEST_USER_A and LIVE_TEST_USER_B must be different users')
  a = sa.client
  b = sb.client
  userA = sa.userId
  userB = sb.userId
  anon = newClient()
  // Read-only probes as B: 0002 adds library_items and prompts.refs.
  const library = present(await b.from('library_items').select('id').limit(1))
  const refs = present(await b.from('prompts').select('refs').limit(1))
  schema0002 = library && refs
  // Read-only probe as B: 0003 adds prompts.variables.
  schema0003 = present(await b.from('prompts').select('variables').limit(1))
})

afterAll(async () => {
  // A row may belong to A or B (a regressed rejection); RLS lets each owner delete only its own, so both try.
  const owners = [a, b].filter((client): client is SupabaseClient => Boolean(client))
  for (const client of owners) {
    // Prompts first, so category deletes move nothing; then sessions and categories.
    if (created.prompts.length) await client.from('prompts').delete().in('id', created.prompts)
    if (created.sessions.length) await client.from('generator_sessions').delete().in('id', created.sessions)
    if (created.categories.length) await client.from('categories').delete().in('id', created.categories)
  }
  if (b && schema0002) {
    if (created.library.length) await b.from('library_items').delete().in('id', created.library)
    await b.from('library_items').delete().like('name', `%${LIB_SUFFIX}`)
  }
  await Promise.all(owners.map((client) => client.auth.signOut()))
})

describe('rls.live', () => {
  it('schema: migration 0002 applied (LIB tests need it)', () => {
    expect(schema0002, NO_0002).toBe(true)
  })

  it('schema: migration 0003 applied (PTE test needs it)', () => {
    expect(schema0003, NO_0003).toBe(true)
  })

  it('ensure-defaults: six defaults exactly once, concurrent and repeated calls add nothing (AC19)', async () => {
    for (const client of [a, b]) {
      const before = ok(await client.from('categories').select('id, name'))
      const calls = await Promise.all([
        client.rpc('ensure_default_categories'),
        client.rpc('ensure_default_categories'),
      ])
      for (const call of calls) expect(call.error).toBeNull()
      expect((await client.rpc('ensure_default_categories')).error).toBeNull()

      const after = ok(await client.from('categories').select('name, is_system'))
      if (before.length === 0) {
        expect(after.map((c) => c.name).sort()).toEqual([...DEFAULT_CATEGORIES].sort())
      } else {
        expect(after).toHaveLength(before.length)
      }
      expect(after.filter((c) => c.is_system)).toEqual([{ name: 'Other', is_system: true }])
    }

    // A user who already has categories gets none added.
    await createCategory(a, `Extra ${RUN}`)
    const count = ok(await a.from('categories').select('id')).length
    expect((await a.rpc('ensure_default_categories')).error).toBeNull()
    expect(ok(await a.from('categories').select('id'))).toHaveLength(count)
  })

  it('system-row creation: authenticated insert with is_system=true is rejected; RPC still yields one Other (I5)', async () => {
    const other = await otherId(a)

    // If the guard regressed, record the row so the failure is visible (it is undeletable by design).
    const forged = track(
      created.categories,
      await a.from('categories').insert({ name: `Forged ${RUN}`, is_system: true }).select('id'),
    )
    expect(forged.error?.message).toBe('system_category_protected')
    expect(forged.error?.code).toBe('P0001')
    expect(ok(await a.from('categories').select('id').eq('name', `Forged ${RUN}`))).toEqual([])

    const plain = await createCategory(a, `Promote ${RUN}`)
    const promote = await a.from('categories').update({ is_system: true }).eq('id', plain.id).select('id')
    expect(promote.error?.message).toBe('system_category_protected')
    expect(promote.error?.code).toBe('P0001')

    expect((await a.rpc('ensure_default_categories')).error).toBeNull()
    const system = ok(await a.from('categories').select('id, name').eq('is_system', true))
    expect(system).toEqual([{ id: other, name: 'Other' }])
  })

  it('isolation: B and anon see and change none of A rows; B cannot insert as A (AC8)', async () => {
    const category = await createCategory(a, `Iso ${RUN}`)
    const prompt = await createPrompt(a, { category_id: category.id })
    const session = ok(
      await a.from('generator_sessions').insert({ intent: `live ${RUN}`, output_type: 'prompt' }).select().single<Row>(),
    )
    created.sessions.push(session.id)

    const targets = [
      { table: 'categories', ids: created.categories, id: category.id, patch: { name: `Hacked ${RUN}` }, insert: { name: `B as A ${RUN}` } },
      { table: 'prompts', ids: created.prompts, id: prompt.id, patch: { title: 'hacked' }, insert: { title: 'x', content: 'x' } },
      {
        table: 'generator_sessions',
        ids: created.sessions,
        id: session.id,
        patch: { intent: 'hacked' },
        insert: { intent: 'x', output_type: 'prompt' },
      },
    ]

    for (const { table, ids, id, patch, insert } of targets) {
      for (const [who, client] of [['B', b], ['anon', anon]] as const) {
        const read = await client.from(table).select('id').eq('id', id)
        expect(read.data ?? [], `${who} select ${table}`).toEqual([])

        const upd = await client.from(table).update(patch).eq('id', id).select('id')
        expect(upd.data ?? [], `${who} update ${table}`).toEqual([])

        const del = await client.from(table).delete().eq('id', id).select('id')
        expect(del.data ?? [], `${who} delete ${table}`).toEqual([])

        const ins = track(ids, await client.from(table).insert({ ...insert, user_id: userA }).select('id'))
        expect(ins.error, `${who} insert ${table} as A`).not.toBeNull()
        if (who === 'B') expect(ins.error?.code, `B insert ${table} as A`).toBe('42501')
      }

      // A still sees its row unchanged.
      const own = ok(await a.from(table).select().eq('id', id).single<Row>())
      for (const [key, value] of Object.entries(patch)) expect(own[key]).not.toBe(value)
    }
  })

  it('isolation: B cannot point its prompt at A category or template (same-owner FK)', async () => {
    const category = await createCategory(a, `Fk ${RUN}`)
    const template = await createPrompt(a, { is_template: true })

    const byCategory = track(
      created.prompts,
      await b.from('prompts').insert({ title: 'x', content: 'x', category_id: category.id }).select('id'),
    )
    expect(byCategory.error?.code).toBe('23503')

    const byTemplate = track(
      created.prompts,
      await b.from('prompts').insert({ title: 'x', content: 'x', source_template_id: template.id }).select('id'),
    )
    expect(byTemplate.error?.code).toBe('23503')
  })

  it('template-delete: derived prompt kept with source_template_id null (AC13)', async () => {
    const template = await createPrompt(a, { is_template: true, title: `Template ${RUN}` })
    const derived = await createPrompt(a, { source_template_id: template.id })

    expect(ok(await a.from('prompts').delete().eq('id', template.id).select('id'))).toHaveLength(1)

    expect(ok(await a.from('prompts').select('id').eq('id', template.id))).toEqual([])
    const kept = await getPrompt(a, derived.id)
    expect(kept.source_template_id).toBeNull()
  })

  it('favorite-order: starred first, star and category moves keep updated_at, edits bump it (AC16, spec-8)', async () => {
    const older = await createPrompt(a, { title: `Older ${RUN}` })
    const newer = await createPrompt(a, { title: `Newer ${RUN}` })

    const starred = ok(
      await a.from('prompts').update({ is_favorite: true }).eq('id', older.id).select().single<Row>(),
    )
    expect(starred.updated_at).toBe(older.updated_at)

    const order = ok(
      await a
        .from('prompts')
        .select('id')
        .in('id', [older.id, newer.id])
        .order('is_favorite', { ascending: false })
        .order('updated_at', { ascending: false }),
    )
    expect(order.map((r) => r.id)).toEqual([older.id, newer.id])

    const category = await createCategory(a, `Move ${RUN}`)
    const moved = ok(
      await a.from('prompts').update({ category_id: category.id }).eq('id', newer.id).select().single<Row>(),
    )
    expect(moved.updated_at).toBe(newer.updated_at)

    const edited = ok(
      await a
        .from('prompts')
        .update({ is_favorite: false, title: `Edited ${RUN}` })
        .eq('id', older.id)
        .select()
        .single<Row>(),
    )
    expect(Date.parse(String(edited.updated_at))).toBeGreaterThan(Date.parse(String(older.updated_at)))
  })

  it('category-invariants: delete moves prompts to Other; Other is protected; duplicates rejected (AC22, AC22a)', async () => {
    const other = await otherId(a)
    const design = await createCategory(a, `Design ${RUN}`)
    const prompts = [
      await createPrompt(a, { category_id: design.id }),
      await createPrompt(a, { category_id: design.id }),
      await createPrompt(a, { category_id: design.id }),
    ]

    expect(ok(await a.from('categories').delete().eq('id', design.id).select('id'))).toHaveLength(1)
    expect(ok(await a.from('categories').select('id').eq('id', design.id))).toEqual([])
    for (const p of prompts) {
      const after = await getPrompt(a, p.id)
      expect(after.category_id).toBe(other)
      expect(after.updated_at).toBe(p.updated_at)
    }

    const del = await a.from('categories').delete().eq('id', other).select('id')
    expect(del.error?.message).toBe('system_category_protected')
    expect(del.error?.code).toBe('P0001')

    const rename = await a.from('categories').update({ name: `Renamed ${RUN}` }).eq('id', other).select('id')
    expect(rename.error?.message).toBe('system_category_protected')

    const demote = await a.from('categories').update({ is_system: false }).eq('id', other).select('id')
    expect(demote.error?.message).toBe('system_category_protected')

    const plain = await createCategory(a, `Plain ${RUN}`)
    const promote = await a.from('categories').update({ is_system: true }).eq('id', plain.id).select('id')
    expect(promote.error?.message).toBe('system_category_protected')

    expect(await otherId(a)).toBe(other)

    // Case-insensitive, trimmed duplicate (PROM-E10 base).
    await createCategory(a, `Dup ${RUN}`)
    const dup = await a.from('categories').insert({ name: `  dup ${RUN.toUpperCase()} ` }).select('id')
    expect(dup.error?.code).toBe('23505')
  })

  it('generator_sessions: updated_at bumps on every update', async () => {
    const session = ok(
      await a.from('generator_sessions').insert({ intent: `bump ${RUN}`, output_type: 'prompt' }).select().single<Row>(),
    )
    created.sessions.push(session.id)
    const updated = ok(
      await a.from('generator_sessions').update({ status: 'ready' }).eq('id', session.id).select().single<Row>(),
    )
    expect(Date.parse(String(updated.updated_at))).toBeGreaterThan(Date.parse(String(session.updated_at)))
  })

  it('fresh schema: retired kinds, output types and files are rejected (LIB-AC26)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    for (const kind of ['skill', 'set', 'plugin', 'mcp']) {
      const res = track(created.prompts, await b.from('prompts').insert({ title: 'x', content: 'x', kind }).select('id'))
      expect(res.error?.code, `prompts.kind ${kind}`).toBe('23514')
    }
    for (const outputType of ['skill', 'set']) {
      const res = track(
        created.sessions,
        await b.from('generator_sessions').insert({ intent: 'x', output_type: outputType }).select('id'),
      )
      expect(res.error?.code, `output_type ${outputType}`).toBe('23514')
    }
    const files = track(created.prompts, await b.from('prompts').insert({ title: 'x', content: 'x', files: {} }).select('id'))
    expect(files.error, 'prompts.files is dropped').not.toBeNull()

    // output_type defaults to 'prompt'.
    const session = ok(await a.from('generator_sessions').insert({ intent: `default ${RUN}` }).select().single<Row>())
    created.sessions.push(session.id)
    expect(session.output_type).toBe('prompt')
    expect(session.library_items).toEqual([])
  })

  it('prompts.refs: valid refs stored; bad shape, duplicate identity and 51 entries rejected (LIB-AC16, AC26)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const refs = [
      { type: 'command', plugin: 'technical-team', name: 'feature' },
      { type: 'skill', plugin: '', name: 'pdf' },
      { type: 'mcp', plugin: '', name: 'github' },
    ]
    const prompt = await createPrompt(a, { refs })
    expect(prompt.refs).toEqual(refs)
    expect('files' in prompt).toBe(false)

    const bad: [string, unknown][] = [
      ['not an array', { type: 'skill', plugin: '', name: 'pdf' }],
      ['plugin type', [{ type: 'plugin', plugin: 'p', name: 'p' }]],
      ['extra key', [{ type: 'skill', plugin: '', name: 'pdf', marketplace: 'm' }]],
      ['missing key', [{ type: 'skill', name: 'pdf' }]],
      ['bad name', [{ type: 'skill', plugin: '', name: '-bad name' }]],
      ['duplicate identity', [refs[1], refs[1]]],
      ['51 entries', Array.from({ length: 51 }, (_, i) => ({ type: 'skill', plugin: '', name: `s${i}` }))],
    ]
    for (const [label, value] of bad) {
      const res = track(created.prompts, await b.from('prompts').insert({ title: 'x', content: 'x', refs: value }).select('id'))
      expect(res.error?.code, `refs ${label}`).toBe('23514')
    }
  })

  it('generator_sessions.library_items: 10 snapshots stored, 11 or no description key rejected (LIB-AC21, AC26)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const items = Array.from({ length: 10 }, (_, i) => ({ type: 'skill', plugin: '', name: `s${i}`, description: null }))
    const session = ok(
      await a.from('generator_sessions').insert({ intent: `items ${RUN}`, library_items: items }).select().single<Row>(),
    )
    created.sessions.push(session.id)
    expect(session.library_items).toEqual(items)

    const eleven = [...items, { type: 'mcp', plugin: '', name: 'github', description: 'x' }]
    const tooMany = track(
      created.sessions,
      await b.from('generator_sessions').insert({ intent: 'x', library_items: eleven }).select('id'),
    )
    expect(tooMany.error?.code).toBe('23514')

    const noDescription = track(
      created.sessions,
      await b
        .from('generator_sessions')
        .insert({ intent: 'x', library_items: [{ type: 'skill', plugin: '', name: 'pdf' }] })
        .select('id'),
    )
    expect(noDescription.error?.code).toBe('23514')
  })

  it('library_items isolation: A and anon see and change none of B rows; A cannot insert as B (LIB-AC27)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    expect(await syncB([skillItem('iso')], false)).toEqual({ upserted: 1, marked_missing: 0 })
    const [row] = (await libraryB()).filter((r) => r.name === `iso${LIB_SUFFIX}`)
    expect(row).toBeDefined()

    for (const [who, client] of [['A', a], ['anon', anon]] as const) {
      const read = await client.from('library_items').select('id').eq('id', row.id)
      expect(read.data ?? [], `${who} select`).toEqual([])

      const upd = await client.from('library_items').update({ missing: true }).eq('id', row.id).select('id')
      expect(upd.data ?? [], `${who} update`).toEqual([])

      const del = await client.from('library_items').delete().eq('id', row.id).select('id')
      expect(del.data ?? [], `${who} delete`).toEqual([])

      const ins = track(
        created.library,
        await client.from('library_items').insert({ type: 'skill', name: `forged${LIB_SUFFIX}`, user_id: userB }).select('id'),
      )
      expect(ins.error, `${who} insert as B`).not.toBeNull()
      if (who === 'A') expect(ins.error?.code).toBe('42501')
    }

    const own = ok(await b.from('library_items').select('missing').eq('id', row.id).single<Row>())
    expect(own.missing).toBe(false)
  })

  it('library_items checks: secret keys in details and bad shapes rejected (LIB-AC3 backstop)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const bad: [string, Item][] = [
      ['details url', { type: 'mcp', name: `m${LIB_SUFFIX}`, details: { url: 'https://x' } }],
      ['details env', { type: 'mcp', name: `m${LIB_SUFFIX}`, details: { env: {} } }],
      ['plugin row named differently', { type: 'plugin', plugin: `p${LIB_SUFFIX}`, name: `q${LIB_SUFFIX}` }],
      ['command without plugin', { type: 'command', name: `c${LIB_SUFFIX}` }],
      ['bad transport', { type: 'mcp', name: `m${LIB_SUFFIX}`, transport: 'ws' }],
      ['bad name', { type: 'skill', name: `bad name${LIB_SUFFIX}` }],
    ]
    for (const [label, item] of bad) {
      const res = track(created.library, await b.from('library_items').insert(item).select('id'))
      expect(res.error?.code, label).toBe('23514')
    }
  })

  it('sync_library: re-sync keeps one row per identity and refreshes descriptions (LIB-AC5)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const first = [skillItem('resync-a', 'old a'), skillItem('resync-b', 'old b')]
    expect(await syncB(first, false)).toEqual({ upserted: 2, marked_missing: 0 })
    const before = (await libraryB()).filter((r) => String(r.name).startsWith('resync-'))

    const second = [skillItem('resync-a', 'new a'), skillItem('resync-b', 'new b')]
    expect(await syncB(second, false)).toEqual({ upserted: 2, marked_missing: 0 })
    const after = (await libraryB()).filter((r) => String(r.name).startsWith('resync-'))

    expect(after).toHaveLength(2)
    expect(after.map((r) => r.id)).toEqual(before.map((r) => r.id))
    expect(after.map((r) => r.created_at)).toEqual(before.map((r) => r.created_at))
    expect(after.map((r) => r.description)).toEqual(['new a', 'new b'])
  })

  it('sync_library: marks missing outside keep scopes, mark_missing=false marks nothing; plugin-family delete (LIB-AC6, E22, AC28)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const plugin = `p1${LIB_SUFFIX}`
    const pluginRow: Item = { type: 'plugin', marketplace: 'mkt', plugin, name: plugin, description: null, transport: null, details: {} }
    const commandRow: Item = { type: 'command', marketplace: 'mkt', plugin, name: `cmd${LIB_SUFFIX}`, description: null, transport: null, details: {} }
    const skill = skillItem('standalone')

    // Start from a known state: every earlier B row already missing, so the counts below are exact.
    await syncB([], true)
    expect(await syncB([pluginRow, commandRow, skill], false)).toEqual({ upserted: 3, marked_missing: 0 })

    // mark_missing = false (truncated scan): nothing is marked.
    expect(await syncB([], false)).toEqual({ upserted: 0, marked_missing: 0 })
    const present = (await libraryB()).filter((r) => [plugin, `cmd${LIB_SUFFIX}`, skill.name].includes(String(r.name)))
    expect(present.map((r) => r.missing)).toEqual([false, false, false])

    // Plugin p1 skipped in this scan (keep scope): its rows stay; the standalone skill is gone from disk.
    const res = await syncB([], true, [{ kind: 'plugin', marketplace: 'mkt', plugin }])
    expect(res).toEqual({ upserted: 0, marked_missing: 1 })
    const byName = new Map((await libraryB()).map((r) => [String(r.name), r]))
    expect(byName.get(plugin)?.missing).toBe(false)
    expect(byName.get(`cmd${LIB_SUFFIX}`)?.missing).toBe(false)
    expect(byName.get(String(skill.name))?.missing).toBe(true)

    // Seen again -> no longer missing.
    expect(await syncB([skill], false)).toEqual({ upserted: 1, marked_missing: 0 })
    expect((await libraryB()).find((r) => r.name === skill.name)?.missing).toBe(false)

    // Remove a plugin: its row and children in one statement (LIB-AC28).
    const removed = ok(await b.from('library_items').delete().eq('marketplace', 'mkt').eq('plugin', plugin).select('id'))
    expect(removed).toHaveLength(2)
    expect((await libraryB()).some((r) => r.plugin === plugin)).toBe(false)
  })

  it('sync_library: bad input rejected with 22023, anon denied (LIB-E22 keep, E14)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const cases: [string, Item[], Item[], string][] = [
      ['101 keep scopes', [], Array.from({ length: 101 }, () => ({ kind: 'none' })), 'invalid_keep'],
      ['unknown keep kind', [], [{ kind: 'everything' }], 'invalid_keep'],
      ['plugin keep without plugin', [], [{ kind: 'plugin', marketplace: '' }], 'invalid_keep'],
      ['duplicate identity', [skillItem('dup'), skillItem('dup')], [], 'duplicate_item'],
      ['501 items', Array.from({ length: 501 }, (_, i) => skillItem(`n${i}`)), [], 'too_many_items'],
    ]
    for (const [label, items, keep, message] of cases) {
      const res = await b.rpc('sync_library', { items, mark_missing: false, keep })
      expect(res.error?.code, label).toBe('22023')
      expect(res.error?.message, label).toBe(message)
    }
    // Errors roll back the whole call: nothing from the rejected payloads was stored.
    expect((await libraryB()).some((r) => String(r.name).startsWith('dup-') || String(r.name).startsWith('n0-'))).toBe(false)

    // A field error inside an otherwise valid payload rolls back the earlier upserts too (E14).
    const partial = await b.rpc('sync_library', {
      items: [skillItem('atomic'), { type: 'skill', name: 'bad name' }],
      mark_missing: false,
      keep: [],
    })
    expect(partial.error?.code).toBe('23514')
    expect((await libraryB()).some((r) => r.name === `atomic${LIB_SUFFIX}`)).toBe(false)

    const denied = await anon.rpc('sync_library', { items: [], mark_missing: false, keep: [] })
    expect(denied.error).not.toBeNull()
  })

  it('prompts.variables: default {}, object stored, non-object rejected, edit bumps updated_at, owner-only (PTE-AC18, AC24, E12, E14)', async (ctx) => {
    ctx.skip(!schema0003, NO_0003)
    // Insert without the column (Inbox, Generator save) gets {} (E12); so does a Builder-derived prompt (E14).
    const plain = await createPrompt(a, { content: 'Hi {{city}}' })
    expect(plain.variables).toEqual({})
    const derived = await createPrompt(a, { source_template_id: plain.id })
    expect(derived.variables).toEqual({})

    // A save that does not touch variables keeps {} (AC24).
    const renamed = ok(
      await a.from('prompts').update({ title: `Renamed ${RUN}` }).eq('id', plain.id).select().single<Row>(),
    )
    expect(renamed.variables).toEqual({})

    // AC18 value round-trips; a metadata-only change is an edit and bumps updated_at.
    const meta = { city: { hint: 'City the guest lives in', example: 'Da Nang' } }
    const saved = ok(await a.from('prompts').update({ variables: meta }).eq('id', plain.id).select().single<Row>())
    expect(saved.variables).toEqual(meta)
    expect(Date.parse(String(saved.updated_at))).toBeGreaterThan(Date.parse(String(renamed.updated_at)))
    expect((await getPrompt(a, plain.id)).variables).toEqual(meta)

    // The DB checks only "is an object" (ADR-0008); a valid object of any inner shape is stored.
    const loose = await createPrompt(a, { variables: { x: 1 } })
    expect(loose.variables).toEqual({ x: 1 })

    // JSON null arrives as SQL NULL through PostgREST: not null (23502), not the check.
    const bad: [string, unknown, string][] = [
      ['array', [], '23514'],
      ['string', 'x', '23514'],
      ['number', 1, '23514'],
      ['null', null, '23502'],
    ]
    for (const [label, value, code] of bad) {
      const ins = track(created.prompts, await a.from('prompts').insert({ title: 'x', content: 'x', variables: value }).select('id'))
      expect(ins.error?.code, `insert variables ${label}`).toBe(code)
    }
    const upd = await a.from('prompts').update({ variables: [] }).eq('id', plain.id).select('id')
    expect(upd.error?.code, 'update variables array').toBe('23514')

    // Owner-only through the existing prompts policies: B and anon neither read nor change A's variables.
    for (const [who, client] of [['B', b], ['anon', anon]] as const) {
      const read = await client.from('prompts').select('variables').eq('id', plain.id)
      expect(read.data ?? [], `${who} select variables`).toEqual([])
      const write = await client.from('prompts').update({ variables: { hacked: {} } }).eq('id', plain.id).select('id')
      expect(write.data ?? [], `${who} update variables`).toEqual([])
    }
    expect((await getPrompt(a, plain.id)).variables).toEqual(meta)
  })
})

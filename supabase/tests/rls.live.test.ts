// Live RLS and trigger test against the real Supabase project (PROM-AC8, AC13, AC16, AC19, AC22, AC22a, I5;
// LIB-AC26, AC27; LMAN-AC2, AC5, AC9, AC30, E1, E2, E3; PTE-AC18, AC24, E12, E14; GLINK AC3; UIMF-AC2; DICT-AC7).
// Collected only by the Vitest project `live` (`npm run test:live`); `npm test` never includes it.
// Library rows are written as LIVE_TEST_USER_B; only the merge-upsert isolation case writes ONE row as A. Every
// Library row of this run ends in `-${RUN}` (no real item can match) and both owners delete theirs in afterAll. The Library is a plain CRUD list under RLS (LMAN): no sync_library call.
// Needs migrations 0001 and 0002 applied. Without 0002 (probed read-only in beforeAll) every LIB-* test is
// skipped before it writes anything and the test 'schema: migration 0002 applied' fails, so the run is not green.
// Same for 0003 (prompts.variables): without it the PTE test is skipped and 'schema: migration 0003 applied' fails.
// Same for 0006 (prompts.source_session_id): without it the GLINK test is skipped and 'schema: migration 0006 applied' fails.
// Same for 0007 (prompts.tags): without it the UIMF tags test is skipped and 'schema: migration 0007 applied' fails.
// Same for 0008 (dictionary tables): without it the DICT test is skipped and 'schema: migration 0008 applied' fails.
// The DICT test needs the seed too (npm run dictionary:seed -- --apply) and changes no row, even if a grant regresses.
// Every insert records any id it returns (track), so afterAll leaves nothing behind even if a rejection regresses.
// Needs, in .env:
//   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY,
//   LIVE_TEST_USER_A_EMAIL, LIVE_TEST_USER_A_PASSWORD; optional: LIVE_TEST_USER_B_EMAIL, LIVE_TEST_USER_B_PASSWORD.
// Without a working B (not set, or its sign-in is refused) A stands in for B, and only the checks that need two
// accounts are left out (hasB). 'one account' below still proves that A reads and writes no other user's rows.
// Existing, confirmed users; every row this test creates is removed in afterAll ("Other" stays:
// it is undeletable by design). AC19 concurrency is only proven on a user's first run (no categories yet).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const REQUIRED = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'LIVE_TEST_USER_A_EMAIL',
  'LIVE_TEST_USER_A_PASSWORD',
] as const

const DEFAULT_CATEGORIES = ['Engineer', 'Research', 'Marketing', 'Video', 'Writing', 'Other']
const RUN = Date.now().toString(36)

type Row = Record<string, unknown> & { id: string }

function env(name: string): string {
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

/** Account B, or null when it is not set or Auth refuses its sign-in; any other failure (network) fails the run. */
async function signedInB(): Promise<{ client: SupabaseClient; userId: string } | null> {
  const email = env('LIVE_TEST_USER_B_EMAIL')
  const password = env('LIVE_TEST_USER_B_PASSWORD')
  if (!email || !password) return null
  const client = newClient()
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error?.code === 'invalid_credentials') return null
  if (error || !data.user) throw new Error(`sign-in failed for account B: ${error?.message ?? 'no user'}`)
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
let hasB = false
const NO_B = 'no account B: check between two accounts skipped, nothing written'
/** Clients that must not reach the other account's rows: account `who`, when there are two accounts, and anon. */
function outsiders(who: 'A' | 'B'): (readonly [string, SupabaseClient])[] {
  const other = who === 'A' ? a : b
  return hasB ? [[who, other], ['anon', anon]] : [['anon', anon]]
}
const created = { prompts: [] as string[], categories: [] as string[], sessions: [] as string[], library: [] as string[] }
let schema0002 = false
let schema0003 = false
let schema0006 = false
let schema0007 = false
let schema0008 = false

// Postgres / PostgREST codes for a missing table or column (0002 not applied).
const MISSING_SCHEMA = new Set(['42P01', '42703', 'PGRST204', 'PGRST205'])
// Each LIB-* test starts with ctx.skip(!schema0002, NO_0002): skipped before any write; the schema test fails.
const NO_0002 = 'migration 0002 not applied (no library_items or prompts.refs): LIB tests skipped, nothing written'
const NO_0003 = 'migration 0003 not applied (no prompts.variables): PTE test skipped, nothing written'
const NO_0006 = 'migration 0006 not applied (no prompts.source_session_id): GLINK test skipped, nothing written'
const NO_0007 = 'migration 0007 not applied (no prompts.tags): UIMF tags test skipped, nothing written'
const NO_0008 = 'migration 0008 not applied (no dictionary tables): DICT test skipped, nothing written'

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

// Same values as src/features/library/api.ts (COLUMNS, IDENTITY, newRow); not imported, it pulls in the app client.
const LIB_COLUMNS = 'id, type, plugin, name, description, transport'
const LIB_IDENTITY = 'user_id,marketplace,plugin,type,name'

/** A row exactly as the client sends it: no user_id (DB default auth.uid()), marketplace ''. */
function draft(type: string, name: string, plugin = '', description: string | null = null, transport: string | null = null): Item {
  return { type, plugin, name: `${name}${LIB_SUFFIX}`, description, transport, marketplace: '' }
}

/** saveItems (Add item) as `client`: one `insert ... on conflict (identity) do update returning`, like the client (T12). */
function saveAs(client: SupabaseClient, rows: Item[]) {
  return client.from('library_items').upsert(rows, { onConflict: LIB_IDENTITY }).select(LIB_COLUMNS)
}

/** importItems as user B: one `insert ... on conflict (identity) do nothing returning`, like the client. */
function importB(rows: Item[]) {
  return b.from('library_items').upsert(rows, { onConflict: LIB_IDENTITY, ignoreDuplicates: true }).select(LIB_COLUMNS)
}

async function libraryB(): Promise<Row[]> {
  return ok(
    await b
      .from('library_items')
      .select('id, user_id, type, marketplace, plugin, name, description, transport')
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
  const second = await signedInB()
  hasB = second !== null
  if (!hasB) console.warn('test:live: no account B, the checks between two accounts are skipped')
  const sb = second ?? sa
  if (hasB && sa.userId === sb.userId) throw new Error('LIVE_TEST_USER_A and LIVE_TEST_USER_B must be different users')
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
  // Read-only probe as B: 0006 adds prompts.source_session_id.
  schema0006 = present(await b.from('prompts').select('source_session_id').limit(1))
  // Read-only probe as B: 0007 adds prompts.tags.
  schema0007 = present(await b.from('prompts').select('tags').limit(1))
  // Read-only probe as B: 0008 adds the dictionary tables.
  schema0008 = present(await b.from('dictionary_domains').select('slug').limit(1))
})

afterAll(async () => {
  // A row may belong to A or B (a regressed rejection); RLS lets each owner delete only its own, so both try.
  const owners = [...new Set([a, b])].filter((client): client is SupabaseClient => Boolean(client))
  for (const client of owners) {
    // Prompts first, so category deletes move nothing; then sessions and categories.
    if (created.prompts.length) await client.from('prompts').delete().in('id', created.prompts)
    if (created.sessions.length) await client.from('generator_sessions').delete().in('id', created.sessions)
    if (created.categories.length) await client.from('categories').delete().in('id', created.categories)
  }
  if (schema0002) {
    // B owns almost every Library row; A owns the one of the merge-upsert isolation case. RLS scopes each delete.
    for (const client of owners) {
      if (created.library.length) await client.from('library_items').delete().in('id', created.library)
      await client.from('library_items').delete().like('name', `%${LIB_SUFFIX}`)
    }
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

  it('schema: migration 0006 applied (GLINK test needs it)', () => {
    expect(schema0006, NO_0006).toBe(true)
  })

  it('schema: migration 0007 applied (UIMF tags test needs it)', () => {
    expect(schema0007, NO_0007).toBe(true)
  })

  it('schema: migration 0008 applied (DICT test needs it)', () => {
    expect(schema0008, NO_0008).toBe(true)
  })

  it('ensure-defaults: six defaults exactly once, concurrent and repeated calls add nothing (AC19)', async () => {
    for (const client of new Set([a, b])) {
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
      for (const [who, client] of outsiders('B')) {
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

  it('one account: A reads only its own rows and cannot insert a row for another user', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const stranger = crypto.randomUUID()
    const targets = [
      { table: 'categories', ids: created.categories, insert: { name: `Forged ${RUN}` } },
      { table: 'prompts', ids: created.prompts, insert: { title: 'x', content: 'x' } },
      { table: 'generator_sessions', ids: created.sessions, insert: { intent: 'x' } },
      { table: 'library_items', ids: created.library, insert: draft('skill', 'stranger') },
    ]
    for (const { table, ids, insert } of targets) {
      // Fails on any foreign row; it proves isolation only while other users have rows (the owner's account does).
      expect(ok(await a.from(table).select('id').neq('user_id', userA).limit(1)), `A reads foreign ${table}`).toEqual([])
      const forged = track(ids, await a.from(table).insert({ ...insert, user_id: stranger }).select('id'))
      expect(forged.error?.code, `A inserts ${table} for another user`).toBe('42501')
    }
  })

  it('isolation: B cannot point its prompt at A category or template (same-owner FK)', async (ctx) => {
    ctx.skip(!hasB, NO_B)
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

  it('library_items own rows: B inserts without user_id, updates and deletes its own row (LMAN-AC2)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const added = track(
      created.library,
      await b.from('library_items').insert(draft('command', 'own', 'technical-team', 'live command')).select(LIB_COLUMNS),
    )
    const [row] = ok(added) as Row[]
    expect(row).toMatchObject({ type: 'command', plugin: 'technical-team', name: `own${LIB_SUFFIX}`, description: 'live command' })
    expect((await libraryB()).find((r) => r.id === row.id)?.user_id).toBe(userB)

    const edited = ok(
      await b.from('library_items').update({ description: 'edited' }).eq('id', row.id).select(LIB_COLUMNS).single<Row>(),
    )
    expect(edited.description).toBe('edited')

    expect(ok(await b.from('library_items').delete().in('id', [row.id]).select('id'))).toEqual([{ id: row.id }])
    expect(ok(await b.from('library_items').select('id').eq('id', row.id))).toEqual([])
  })

  it('library_items isolation: A and anon see and change none of B rows; A cannot insert as B (LIB-AC27)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const added = track(created.library, await b.from('library_items').insert(draft('skill', 'iso', '', 'mine')).select('id'))
    const [row] = ok(added)

    for (const [who, client] of outsiders('A')) {
      const read = await client.from('library_items').select('id').eq('id', row.id)
      expect(read.data ?? [], `${who} select`).toEqual([])

      const upd = await client.from('library_items').update({ description: 'hacked' }).eq('id', row.id).select('id')
      expect(upd.data ?? [], `${who} update`).toEqual([])

      const del = await client.from('library_items').delete().eq('id', row.id).select('id')
      expect(del.data ?? [], `${who} delete`).toEqual([])

      const ins = track(
        created.library,
        await client.from('library_items').insert({ ...draft('skill', 'forged'), user_id: userB }).select('id'),
      )
      expect(ins.error, `${who} insert as B`).not.toBeNull()
      if (who === 'A') expect(ins.error?.code).toBe('42501')
    }

    const own = ok(await b.from('library_items').select('description').eq('id', row.id).single<Row>())
    expect(own.description).toBe('mine')
  })

  it('library_items checks: duplicate identity 23505 on insert and edit; command without plugin 23514 (LMAN-AC2, AC5, E2)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    track(created.library, await b.from('library_items').insert(draft('skill', 'dup')).select('id'))
    const again = track(created.library, await b.from('library_items').insert(draft('skill', 'dup', '', 'again')).select('id'))
    expect(again.error?.code, 'same type + plugin + name').toBe('23505')

    const [other] = ok(track(created.library, await b.from('library_items').insert(draft('skill', 'dup2')).select('id')))
    const rename = await b.from('library_items').update({ name: `dup${LIB_SUFFIX}` }).eq('id', other.id).select('id')
    expect(rename.error?.code, 'edit onto an existing identity').toBe('23505')

    const bad: [string, Item][] = [
      ['command without plugin', draft('command', 'cmd')],
      ['bad transport', draft('mcp', 'm', '', null, 'ws')],
      ['bad name', draft('skill', 'bad name')],
      ['description over 500', draft('skill', 'long', '', 'x'.repeat(501))],
    ]
    for (const [label, item] of bad) {
      const res = track(created.library, await b.from('library_items').insert(item).select('id'))
      expect(res.error?.code, label).toBe('23514')
    }
  })

  it('library_items import: the client upsert returns only new rows, skips existing ones, owner from auth.uid() (LMAN-AC9, E3)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const [kept] = ok(
      track(created.library, await b.from('library_items').insert(draft('skill', 'imp-old', '', 'keep me')).select('id')),
    )

    const first = track(
      created.library,
      await importB([
        draft('skill', 'imp-old', '', 'overwrite?'),
        draft('mcp', 'imp-github', '', null, 'http'),
        draft('command', 'imp-feature', 'technical-team'),
      ]),
    )
    expect(first.error).toBeNull()
    expect((first.data ?? []).map((r) => r.name).sort()).toEqual([`imp-feature${LIB_SUFFIX}`, `imp-github${LIB_SUFFIX}`])

    const rows = (await libraryB()).filter((r) => String(r.name).startsWith('imp-'))
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.user_id === userB)).toBe(true)
    expect(rows.find((r) => r.id === kept.id)?.description).toBe('keep me')

    // Imported twice (two tabs, double click): no error, nothing new.
    const second = track(created.library, await importB([draft('mcp', 'imp-github', '', null, 'http')]))
    expect(second.error).toBeNull()
    expect(second.data).toEqual([])

    // One bad item fails the whole statement: nothing of it is stored.
    const bad = track(created.library, await importB([draft('skill', 'imp-atomic'), draft('command', 'imp-noplugin')]))
    expect(bad.error?.code).toBe('23514')
    expect((await libraryB()).some((r) => r.name === `imp-atomic${LIB_SUFFIX}`)).toBe(false)
  })

  it('library_items merge upsert: re-save updates the description in place, same id, no second row (LMAN-AC30, E1)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    const [stored] = ok(
      track(created.library, await b.from('library_items').insert(draft('skill', 'mrg', '', 'Review SQL')).select('id')),
    )

    // Re-drop with a new description plus one new item: one statement, both returned.
    const saved = track(created.library, await saveAs(b, [draft('skill', 'mrg', '', 'Review SQL files'), draft('skill', 'mrg-new', '', 'new')]))
    expect(saved.error).toBeNull()
    const updated = (saved.data ?? []).find((r) => r.name === `mrg${LIB_SUFFIX}`)
    expect(updated, 'existing row returned').toMatchObject({ id: stored.id, description: 'Review SQL files' })
    expect((saved.data ?? []).some((r) => r.name === `mrg-new${LIB_SUFFIX}`)).toBe(true)

    // A second tab saves the same item again (E1): an update, no error, still one row with the same id and owner.
    const again = track(created.library, await saveAs(b, [draft('skill', 'mrg', '', 'Review SQL files v2')]))
    expect(again.error).toBeNull()
    expect(again.data).toEqual([expect.objectContaining({ id: stored.id, description: 'Review SQL files v2' })])

    const rows = (await libraryB()).filter((r) => r.name === `mrg${LIB_SUFFIX}`)
    expect(rows).toEqual([expect.objectContaining({ id: stored.id, user_id: userB, marketplace: '', description: 'Review SQL files v2' })])
  })

  it('library_items merge upsert: same identity as another user creates or updates only the own row; user_id never moves (LMAN-AC30, LIB-AC27)', async (ctx) => {
    ctx.skip(!schema0002, NO_0002)
    ctx.skip(!hasB, NO_B)
    // A holds `skill||xusr`; the only Library row this suite writes as A.
    const [rowA] = ok(
      track(created.library, await a.from('library_items').insert(draft('skill', 'xusr', '', 'A keeps')).select('id')),
    ) as Row[]
    const unchangedA = async () => {
      const own = ok(await a.from('library_items').select('id, user_id, description').eq('name', `xusr${LIB_SUFFIX}`))
      expect(own, "A's row untouched").toEqual([{ id: rowA.id, user_id: userA, description: 'A keeps' }])
    }

    // B saves the same identity: the conflict key includes user_id, so B gets its own new row.
    const created1 = track(created.library, await saveAs(b, [draft('skill', 'xusr', '', 'B copy')]))
    expect(created1.error).toBeNull()
    const [rowB] = created1.data ?? []
    expect(rowB.id).not.toBe(rowA.id)
    expect(rowB.description).toBe('B copy')
    await unchangedA()

    // B saves it again: B's row is updated in place, A's still untouched.
    const updated = track(created.library, await saveAs(b, [draft('skill', 'xusr', '', 'B edit')]))
    expect(updated.error).toBeNull()
    expect(updated.data).toEqual([expect.objectContaining({ id: rowB.id, description: 'B edit' })])
    await unchangedA()

    // A forged user_id in the payload cannot take A's row nor create one for A: the insert check rejects it.
    const forged = track(created.library, await saveAs(b, [{ ...draft('skill', 'xusr', '', 'hijack'), user_id: userA }]))
    expect(forged.error?.code, 'upsert as A').toBe('42501')
    await unchangedA()

    const mine = (await libraryB()).filter((r) => r.name === `xusr${LIB_SUFFIX}`)
    expect(mine).toEqual([expect.objectContaining({ id: rowB.id, user_id: userB, description: 'B edit' })])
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
    for (const [who, client] of outsiders('B')) {
      const read = await client.from('prompts').select('variables').eq('id', plain.id)
      expect(read.data ?? [], `${who} select variables`).toEqual([])
      const write = await client.from('prompts').update({ variables: { hacked: {} } }).eq('id', plain.id).select('id')
      expect(write.data ?? [], `${who} update variables`).toEqual([])
    }
    expect((await getPrompt(a, plain.id)).variables).toEqual(meta)
  })

  it('prompts.source_session_id one prompt per session (23505), nulls on session delete without bumping updated_at, rejects another user\'s session (23503)', async (ctx) => {
    ctx.skip(!schema0006, NO_0006)
    const newSession = async (intent: string) => {
      const row = ok(await a.from('generator_sessions').insert({ intent: `${intent} ${RUN}` }).select().single<Row>())
      created.sessions.push(row.id)
      return row
    }
    const session = await newSession('link')

    // First Save: insert carries the link (one statement).
    const linked = await createPrompt(a, { source_session_id: session.id })
    expect(linked.source_session_id).toBe(session.id)

    // One prompt per session: a second link (another tab) is 23505.
    const dup = track(
      created.prompts,
      await a.from('prompts').insert({ title: 'x', content: 'x', source_session_id: session.id }).select('id'),
    )
    expect(dup.error?.code, 'second prompt for the session').toBe('23505')

    // B cannot link to A's session, on insert or update (same-owner composite FK; FK checks bypass RLS).
    // The session is already linked to A's prompt: B must still get 23503, never 23505, or it would learn
    // that A's session is linked (unique index is per user: (user_id, source_session_id)).
    if (hasB) {
      const steal = track(
        created.prompts,
        await b.from('prompts').insert({ title: 'x', content: 'x', source_session_id: session.id }).select('id'),
      )
      expect(steal.error?.code, 'B insert onto A session').toBe('23503')
      const own = await createPrompt(b)
      const move = await b.from('prompts').update({ source_session_id: session.id }).eq('id', own.id).select('id')
      expect(move.error?.code, 'B update onto A session').toBe('23503')
    }

    // A link change alone keeps updated_at (unlink, then relink).
    const unlinked = ok(
      await a.from('prompts').update({ source_session_id: null }).eq('id', linked.id).select().single<Row>(),
    )
    expect(unlinked.updated_at).toBe(linked.updated_at)
    const relinked = ok(
      await a.from('prompts').update({ source_session_id: session.id }).eq('id', linked.id).select().single<Row>(),
    )
    expect(relinked.updated_at).toBe(linked.updated_at)

    // Session delete: the FK nulls only the link; prompt kept, updated_at not bumped.
    expect(ok(await a.from('generator_sessions').delete().eq('id', session.id).select('id'))).toHaveLength(1)
    const kept = await getPrompt(a, linked.id)
    expect(kept.source_session_id).toBeNull()
    expect(kept.user_id).toBe(userA)
    expect(kept.updated_at).toBe(linked.updated_at)

    // Linked prompt deleted: the session is free again, a new prompt links to it (create-and-relink fallback).
    const other = await newSession('relink')
    const first = await createPrompt(a, { source_session_id: other.id })
    expect(ok(await a.from('prompts').delete().eq('id', first.id).select('id'))).toHaveLength(1)
    const again = await createPrompt(a, { source_session_id: other.id })
    expect(again.source_session_id).toBe(other.id)
  })

  it('prompts.tags stored per owner, normalized, limits enforced, organising tags does not bump updated_at', async (ctx) => {
    ctx.skip(!schema0007, NO_0007)
    // Insert without the column (old builds, Inbox, Generator save) gets {}.
    const plain = await createPrompt(a)
    expect(plain.tags).toEqual([])

    // Normalized tags round-trip in user order; Vietnamese (NFC, lowercase) is accepted. The same tag on
    // B's prompt is independent: no shared vocabulary, each owner sees only its own rows.
    const mine = `live-${RUN}`
    const tags = ['gỡ lỗi', 'frontend', mine]
    const tagged = await createPrompt(a, { tags })
    expect(tagged.tags).toEqual(tags)
    const theirs = hasB ? await createPrompt(b, { tags: [mine] }) : null
    const visibleToA = ok(await a.from('prompts').select('id').contains('tags', [mine]))
    expect(visibleToA.map((r) => r.id)).toEqual([tagged.id])

    // Limits = src/features/prompts/tags.ts (TAGS_MAX 10, TAG_MAX_LENGTH 32); each breach is the check, 23514.
    // 'ĐỖ' also proves the DB lower() agrees with JS toLowerCase for Vietnamese (collation); the NFD form of
    // 'gỡ' proves normalize(NFC) runs. JSON null arrives as SQL NULL: not null (23502), not the check.
    const eleven = Array.from({ length: 11 }, (_, i) => `t${i}`)
    const bad: [string, unknown, string][] = [
      ['11 tags', eleven, '23514'],
      ['33 chars', ['x'.repeat(33)], '23514'],
      ['empty tag', [''], '23514'],
      ['uppercase ascii', ['Debug'], '23514'],
      ['uppercase vietnamese', ['ĐỖ'], '23514'],
      ['NFD form', ['gỡ'.normalize('NFD')], '23514'],
      ['leading space', [' debug'], '23514'],
      ['trailing space', ['debug '], '23514'],
      ['double space', ['gỡ  lỗi'], '23514'],
      ['tab', ['a\tb'], '23514'],
      ['comma', ['a,b'], '23514'],
      ['duplicate', ['debug', 'debug'], '23514'],
      ['null element', ['debug', null], '23514'],
      ['null array', null, '23502'],
    ]
    for (const [label, value, code] of bad) {
      const ins = track(created.prompts, await a.from('prompts').insert({ title: 'x', content: 'x', tags: value }).select('id'))
      expect(ins.error?.code, `insert tags ${label}`).toBe(code)
    }
    const upd = await a.from('prompts').update({ tags: eleven }).eq('id', tagged.id).select('id')
    expect(upd.error?.code, 'update 11 tags').toBe('23514')

    // Boundaries are accepted: 10 tags, a 32-char tag.
    const ten = eleven.slice(0, 10)
    expect((await createPrompt(a, { tags: ten })).tags).toEqual(ten)
    const long = ['x'.repeat(32)]
    expect((await createPrompt(a, { tags: long })).tags).toEqual(long)

    // Organising: a tags-only update keeps updated_at (list order unchanged); a title edit bumps it.
    const retagged = ok(
      await a.from('prompts').update({ tags: ['frontend'] }).eq('id', tagged.id).select().single<Row>(),
    )
    expect(retagged.tags).toEqual(['frontend'])
    expect(retagged.updated_at).toBe(tagged.updated_at)
    const cleared = ok(await a.from('prompts').update({ tags: [] }).eq('id', tagged.id).select().single<Row>())
    expect(cleared.updated_at).toBe(tagged.updated_at)
    const edited = ok(
      await a.from('prompts').update({ title: `Tagged ${RUN}` }).eq('id', tagged.id).select().single<Row>(),
    )
    expect(Date.parse(String(edited.updated_at))).toBeGreaterThan(Date.parse(String(tagged.updated_at)))

    // Per owner through the existing prompts policies: B and anon neither read nor change A's tags.
    for (const [who, client] of outsiders('B')) {
      const read = await client.from('prompts').select('tags').eq('id', tagged.id)
      expect(read.data ?? [], `${who} select tags`).toEqual([])
      const write = await client.from('prompts').update({ tags: ['hacked'] }).eq('id', tagged.id).select('id')
      expect(write.data ?? [], `${who} update tags`).toEqual([])
    }
    expect((await getPrompt(a, tagged.id)).tags).toEqual([])
    if (theirs) expect((await getPrompt(b, theirs.id)).tags).toEqual([mine])
  })

  it('dictionary: signed-in users read every row, anon reads nothing, no app role writes or runs replace_dictionary (DICT-AC7)', async (ctx) => {
    ctx.skip(!schema0008, NO_0008)
    const seed = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, '../seed/dictionary.json'), 'utf8'),
    ) as { counts: { domains: number; sections: number; coreLinks: number; keywords: number } }
    const tables = [
      ['dictionary_domains', seed.counts.domains],
      ['dictionary_sections', seed.counts.sections],
      ['dictionary_core_links', seed.counts.coreLinks],
      ['dictionary_keywords', seed.counts.keywords],
    ] as const
    const counts = async () => {
      const seen: Record<string, number | null> = {}
      for (const [table] of tables) {
        const res = await a.from(table).select('position', { count: 'exact' }).limit(1)
        expect(res.error, `read ${table}`).toBeNull()
        seen[table] = res.count
      }
      return seen
    }
    const expected = Object.fromEntries(tables)
    expect(await counts(), 'rows visible to A (run the seed first)').toEqual(expected)

    // The embed the browser uses (src/features/dictionary/api.ts) resolves to one relationship per child table.
    const embed = await b.from('dictionary_domains').select('slug, dictionary_sections(name), dictionary_core_links(section_name)')
    expect(embed.error, 'embed sections and core links').toBeNull()
    expect(embed.data).toHaveLength(seed.counts.domains)

    // Every write below would change nothing even if a grant regressed: the insert breaks a check, the filters
    // match no row, and replace_dictionary({}) always rolls back. So 42501 (no privilege) is the only pass.
    for (const [who, client] of [['A', a], ['anon', anon]] as const) {
      for (const [table] of tables) {
        if (who === 'anon') expect((await client.from(table).select('position').limit(1)).error?.code, `anon reads ${table}`).toBe('42501')
        const none = -1
        expect((await client.from(table).insert({ position: none })).error?.code, `${who} inserts ${table}`).toBe('42501')
        expect((await client.from(table).update({ position: none }).eq('position', none)).error?.code, `${who} updates ${table}`).toBe('42501')
        expect((await client.from(table).delete().eq('position', none)).error?.code, `${who} deletes ${table}`).toBe('42501')
      }
      const rpc = await client.rpc('replace_dictionary', { doc: {} })
      expect(rpc.error?.code, `${who} runs replace_dictionary`).toBe('42501')
    }
    expect(await counts(), 'rows unchanged').toEqual(expected)
  })
})

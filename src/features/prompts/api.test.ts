import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { create, editTagsMany, get, listPage, listTags, listViewTags, tagsLiteral, PromptNotFoundError, remove, removeMany, setFavorite, update } from './api'
import type { PromptFilters } from './keys'
import { createFakePromptsDb, networkError, type FakePromptsDb } from './fakePromptsDb'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

let db: FakePromptsDb
beforeEach(() => {
  fakeSupabase.reset()
  db = createFakePromptsDb()
  db.install()
})

const empty = { categoryId: null, favorites: false, q: '' }
const first = { ...empty, tags: [] as string[], page: 1 }
/** Rows of page 1 for the filters: what the old unpaged `list` returned (fixtures here stay under one page). */
const list = async (filters: Partial<PromptFilters> = {}) => (await listPage({ ...first, ...filters })).rows

describe('prompts api (against the in-memory DB double)', () => {
  it('list returns starred first, then newest edit (PROM-AC16), with refs and without created_at', async () => {
    db.add({ id: 'old-star', is_favorite: true, updated_at: '2026-01-01T00:00:00+00:00' })
    db.add({ id: 'new', updated_at: '2026-12-01T00:00:00+00:00', refs: [{ type: 'mcp', plugin: '', name: 'github' }] })
    const rows = await list()
    expect(rows.map((r) => r.id)).toEqual(['old-star', 'new'])
    expect(rows[1].refs).toEqual([{ type: 'mcp', plugin: '', name: 'github' }])
    expect(rows[1]).not.toHaveProperty('created_at')
  })

  it('list filters by favorites, by category and by both', async () => {
    db.add({ id: 'a', is_favorite: true, category_id: 'c1' })
    db.add({ id: 'b', is_favorite: true, category_id: 'c2' })
    db.add({ id: 'c', category_id: 'c1' })
    expect((await list({ favorites: true })).map((r) => r.id).sort()).toEqual(['a', 'b'])
    expect((await list({ categoryId: 'c1' })).map((r) => r.id).sort()).toEqual(['a', 'c'])
    expect((await list({ favorites: true, categoryId: 'c1' })).map((r) => r.id)).toEqual(['a'])
  })

  it('list searches title or content, any case (PROM-AC17) and sends the trimmed text', async () => {
    db.add({ id: 't', title: 'SEO brief', content: 'x' })
    db.add({ id: 'c', title: 'y', content: 'optimise seo' })
    db.add({ id: 'n', title: 'other', content: 'z' })
    expect((await list({ q: '  SeO ' })).map((r) => r.id).sort()).toEqual(['c', 't'])
    expect(db.patterns).toEqual(['SeO'])
  })

  it('list treats % _ \\ , and quotes as literal text (PROM-E9)', async () => {
    db.add({ id: 'pct', title: '100% done' })
    db.add({ id: 'und', title: 'snake_case' })
    db.add({ id: 'bs', title: 'path\\to' })
    db.add({ id: 'cm', title: 'a, b' })
    db.add({ id: 'qt', title: `say "hi" it's` })
    db.add({ id: 'plain', title: '100 dones', content: 'snakeXcase' })
    const ids = async (q: string) => (await list({ q })).map((r) => r.id)
    expect(await ids('%')).toEqual(['pct'])
    expect(await ids('_')).toEqual(['und'])
    expect(await ids('e_c')).toEqual(['und'])
    expect(await ids('\\')).toEqual(['bs'])
    expect(await ids('a, b')).toEqual(['cm'])
    expect(await ids('"hi" it\'s')).toEqual(['qt'])
  })

  // I13. The expected set is plain case-insensitive substring of the title or of the content, not the code under test.
  it('a typed * matches only that character; % _ and backslash stay literal; rows and total agree (I13)', async () => {
    const texts = [
      'a*b', 'a-b', 'aXXb', 'a%b', 'a_b', 'a\\b', 'a\\\\b', 'say "hi"', 'x, y', 'f(x)', 'fx', 'v1.2', 'v102', '[x]', '{{name}}', '{name}',
      '^top', 'top', 'cost$', 'cost', 'a|b', 'ab', 'aab', 'a+b', 'ab?', '***=a', 'TIẾNG VIỆT Ở ĐÂY', 'tiếng việt',
    ]
    texts.forEach((t, i) => db.add({ id: `t${i}`, title: t, content: '-' }))
    texts.forEach((t, i) => db.add({ id: `c${i}`, title: '-', content: `line one\n${t}` }))
    const queries = [
      '*', 'a*b', '%', '_', '\\', 'a\\b', '"', '"hi"', ',', '(', ')', 'f(x)', '.', 'v1.2', '[', '[x]', '{{name}}', '^', '^top', '$', 'cost$', '|',
      'a|b', '+', 'a+b', '?', 'ab?', '***=', 'tiếng việt', 'Ở ĐÂY',
    ]
    for (const q of queries) {
      const wanted = [...db.rows].filter((r) => [r.title, r.content].some((v) => v.toLowerCase().includes(q.toLowerCase()))).map((r) => r.id)
      const page = await listPage({ ...first, q })
      expect({ q, total: page.total }).toEqual({ q, total: wanted.length })
      expect({ q, extra: page.rows.filter((r) => !wanted.includes(r.id)).map((r) => r.id) }).toEqual({ q, extra: [] })
      expect(page.rows.length).toBe(Math.min(wanted.length, 20))
    }
  })

  it('a phrase matches only wholly inside title or content, without any new migration (I16)', async () => {
    db.add({ id: 'split', title: 'Weekly report', content: 'Summary of sales', tags: ['split'] })
    db.add({ id: 'title', title: 'Report summary', content: 'x', tags: ['title'] })
    db.add({ id: 'content', title: 'y', content: 'the report summary', tags: ['content'] })
    const found = async (q: string) => (await list({ q })).map((r) => r.id).sort()
    expect(await found('report summary')).toEqual(['content', 'title'])
    expect(await found('weekly REPORT')).toEqual(['split'])
    expect(await found('summary of')).toEqual(['split'])
    // The count, the past-the-last-page path and the chip counts use the same filter.
    expect(await listPage({ ...first, q: 'report summary', page: 3 })).toMatchObject({ total: 2, page: 1 })
    expect((await listViewTags({ ...empty, q: 'report summary' })).flatMap((r) => r.tags).sort()).toEqual(['content', 'title'])
  })

  it('list throws the PostgREST error object as is', async () => {
    db.fail('list', networkError)
    await expect(list()).rejects.toMatchObject({ message: networkError.message })
  })

  it('setFavorite sends only is_favorite and does not touch updated_at (PROM-AC16)', async () => {
    const row = db.add({ id: 'a', updated_at: '2026-05-05T00:00:00+00:00' })
    await setFavorite('a', true)
    expect(row.is_favorite).toBe(true)
    expect(row.updated_at).toBe('2026-05-05T00:00:00+00:00')
    expect(db.calls).toEqual(['favorite:a:true'])
  })

  it('setFavorite fails when no row was updated, and when the request fails', async () => {
    await expect(setFavorite('missing', true)).rejects.toThrow('Prompt not found')
    db.add({ id: 'a' })
    db.fail('favorite')
    await expect(setFavorite('a', true)).rejects.toMatchObject({ message: networkError.message })
  })

  it('remove deletes the row; a missing row is success; a failure throws', async () => {
    db.add({ id: 'a' })
    await remove('a')
    expect(db.rows).toEqual([])
    await expect(remove('a')).resolves.toBeUndefined()
    db.fail('delete')
    await expect(remove('a')).rejects.toMatchObject({ message: networkError.message })
  })
})

describe('prompts api: editor calls (PROM-AC9, AC11, E8)', () => {
  it('get returns the row with its refs, or null when it does not exist', async () => {
    db.add({ id: 'a', refs: [{ type: 'skill', plugin: '', name: 'sql-review' }] })
    expect(await get('a')).toMatchObject({ id: 'a', refs: [{ type: 'skill', plugin: '', name: 'sql-review' }] })
    expect(await get('zzz')).toBeNull()
  })

  it('get surfaces a request error', async () => {
    db.fail('get', networkError)
    await expect(get('a')).rejects.toMatchObject({ message: networkError.message })
  })

  it('create sends text and refs together and returns the stored row with created_at = updated_at (AC9, LIB-AC16)', async () => {
    const refs = [{ type: 'command' as const, plugin: 'technical-team', name: 'feature' }]
    const input = { title: 'SEO brief', description: '', category_id: null, is_template: false, content: 'Write a brief', refs }
    const saved = await create(input)
    expect(saved).toMatchObject({ title: 'SEO brief', content: 'Write a brief', refs })
    expect(db.sent[0].payload).not.toHaveProperty('kind')
    expect(db.sent[0].payload).not.toHaveProperty('files')
    expect(saved.created_at).toBe(saved.updated_at)
    expect(db.rows).toHaveLength(1)
  })

  it('update sends the patch and returns the saved row with a later updated_at (AC11)', async () => {
    const before = db.add({ id: 'a', title: 'Old' })
    const saved = await update('a', { title: 'New' })
    expect(saved.title).toBe('New')
    expect(Date.parse(saved.updated_at)).toBeGreaterThan(Date.parse(before.created_at))
    expect(saved.created_at).toBe(before.created_at)
  })

  it('update on a prompt that is gone throws PromptNotFoundError instead of looking saved (E8)', async () => {
    await expect(update('gone', { title: 'x' })).rejects.toBeInstanceOf(PromptNotFoundError)
  })

  it('update surfaces a request error', async () => {
    db.add({ id: 'a' })
    db.fail('save', networkError)
    await expect(update('a', { title: 'x' })).rejects.toMatchObject({ message: networkError.message })
  })
})

describe('prompts api: variable metadata (PTE-AC18, AC24, E12)', () => {
  it('list and get return the variables column', async () => {
    const variables = { city: { hint: 'Where', example: 'Da Nang' } }
    db.add({ id: 'a', variables })
    expect((await list())[0].variables).toEqual(variables)
    expect((await get('a'))?.variables).toEqual(variables)
  })

  it('a row saved without variables (Inbox, Generator) reads as {} (E12)', async () => {
    const saved = await create({ title: 'T', description: '', category_id: null, is_template: false, content: 'x' })
    expect(db.sent[0].payload).not.toHaveProperty('variables')
    expect(saved.variables).toEqual({})
    expect((await get(saved.id))?.variables).toEqual({})
  })

  it('create and update carry the variables and read them back (AC18)', async () => {
    const variables = { city: { hint: 'Where', example: 'Da Nang' } }
    const input = { title: 'T', description: '', category_id: null, is_template: true, content: '{{city}}', variables }
    const saved = await create(input)
    expect(db.sent[0].payload).toMatchObject({ variables })
    const next = { city: { hint: 'New', example: '' } }
    const updated = await update(saved.id, { variables: next })
    expect(updated.variables).toEqual(next)
    expect((await get(saved.id))?.variables).toEqual(next)
  })
})

describe('prompts api: removeMany (UISET-AC1)', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`)

  it('deletes with one .in request and reports every id deleted', async () => {
    db.add({ id: 'a' })
    db.add({ id: 'b' })
    db.add({ id: 'c' })
    const result = await removeMany(['a', 'b'])
    expect(result).toEqual({ deleted: ['a', 'b'], failed: [] })
    expect(db.calls.filter((c) => c.startsWith('delete:'))).toEqual(['delete:a,b'])
    expect(db.rows.map((r) => r.id)).toEqual(['c'])
  })

  it('an id the DB did not return and that is gone already counts as deleted, after one lookup (F13)', async () => {
    db.add({ id: 'a' })
    expect(await removeMany(['a', 'ghost'])).toEqual({ deleted: ['a', 'ghost'], failed: [] })
    expect(db.calls).toEqual(['delete:a,ghost', 'list'])
  })

  it('every id returned needs no lookup', async () => {
    db.add({ id: 'a' })
    await removeMany(['a'])
    expect(db.calls).toEqual(['delete:a'])
  })

  it('when the lookup itself fails, the unreturned ids are failed', async () => {
    db.add({ id: 'a' })
    db.fail('list')
    expect(await removeMany(['a', 'ghost'])).toEqual({ deleted: ['a'], failed: ['ghost'] })
  })

  it('a row RLS filtered out (0 rows, no error) is failed and stays; the others are deleted (F13)', async () => {
    db.add({ id: 'a' })
    db.add({ id: 'b' })
    db.protectedIds.add('b')
    expect(await removeMany(['a', 'b'])).toEqual({ deleted: ['a'], failed: ['b'] })
    expect(db.rows.map((r) => r.id)).toEqual(['b'])
  })

  it('splits into chunks of at most 100 ids', async () => {
    for (const id of ids(250)) db.add({ id })
    const result = await removeMany(ids(250))
    expect(result.deleted).toHaveLength(250)
    const sizes = db.calls.filter((c) => c.startsWith('delete:')).map((c) => c.slice(7).split(',').length)
    expect(sizes).toEqual([100, 100, 50])
    expect(db.rows).toHaveLength(0)
  })

  it('a failed chunk is reported failed and the other chunks still run', async () => {
    for (const id of ids(150)) db.add({ id })
    db.fail('delete')
    const result = await removeMany(ids(150))
    expect(result.failed).toEqual(ids(150).slice(0, 100))
    expect(result.deleted).toEqual(ids(150).slice(100))
    expect(db.rows.map((r) => r.id)).toEqual(ids(150).slice(0, 100))
  })

  it('no ids sends nothing', async () => {
    expect(await removeMany([])).toEqual({ deleted: [], failed: [] })
    expect(db.calls).toEqual([])
  })
})

describe('prompts api: tags (UIMF-AC1)', () => {
  it('list and get return the tags column; a new row reads []', async () => {
    db.add({ id: 'a', tags: ['debug', 'frontend'] })
    db.add({ id: 'b' })
    const rows = await list()
    expect(rows.find((r) => r.id === 'a')?.tags).toEqual(['debug', 'frontend'])
    expect(rows.find((r) => r.id === 'b')?.tags).toEqual([])
    expect((await get('a'))?.tags).toEqual(['debug', 'frontend'])
  })

  it('create and update carry the tags and read them back', async () => {
    const input = { title: 'T', description: '', category_id: null, is_template: false, content: 'C', tags: ['b', 'a'] }
    const saved = await create(input)
    expect(db.sent[0].payload).toMatchObject({ tags: ['b', 'a'] })
    expect(saved.tags).toEqual(['b', 'a'])
    expect((await update(saved.id, { tags: ['c'] })).tags).toEqual(['c'])
    expect(db.sent[1].payload).toEqual({ tags: ['c'] })
  })

  it('create without tags sends none, so the DB default {} applies', async () => {
    await create({ title: 'T', description: '', category_id: null, is_template: false, content: 'C' })
    expect(db.sent[0].payload).not.toHaveProperty('tags')
  })

  it('listTags counts every tag of the owner, count desc then A-Z', async () => {
    db.add({ tags: ['b', 'a'] })
    db.add({ tags: ['b'] })
    db.add({ tags: [] })
    expect(await listTags()).toEqual([
      { tag: 'b', count: 2 },
      { tag: 'a', count: 1 },
    ])
  })

  it('listTags surfaces a request error', async () => {
    db.fail('list', networkError)
    await expect(listTags()).rejects.toMatchObject({ message: networkError.message })
  })
})

describe('prompts api: editTagsMany (PTAG-AC1, AC2)', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`)

  it('adds tags to every selected prompt, writes only `tags` and keeps updated_at', async () => {
    db.add({ id: 'a', tags: ['x'], updated_at: '2026-01-01T00:00:00+00:00' })
    db.add({ id: 'b', tags: [] })
    db.add({ id: 'other', tags: [] })
    const result = await editTagsMany(['a', 'b'], { add: ['new'], remove: [] })
    expect(result).toEqual({
      updated: [{ id: 'a', tags: ['x', 'new'] }, { id: 'b', tags: ['new'] }],
      unchanged: [],
      overLimit: [],
      failed: [],
    })
    expect(db.row('a')?.tags).toEqual(['x', 'new'])
    expect(db.row('a')?.updated_at).toBe('2026-01-01T00:00:00+00:00')
    expect(db.row('other')?.tags).toEqual([])
    expect(db.sent).toEqual([])
  })

  it('removes only the chosen tags', async () => {
    db.add({ id: 'a', tags: ['x', 'y'] })
    db.add({ id: 'b', tags: ['y'] })
    const result = await editTagsMany(['a', 'b'], { add: [], remove: ['y'] })
    expect(result.updated).toEqual([{ id: 'a', tags: ['x'] }, { id: 'b', tags: [] }])
    expect(db.row('b')?.tags).toEqual([])
  })

  it('reads tags fresh from the DB, not from what the list showed', async () => {
    db.add({ id: 'a', tags: ['list-view'] })
    db.row('a')!.tags = ['changed-elsewhere']
    await editTagsMany(['a'], { add: ['n'], remove: [] })
    expect(db.row('a')?.tags).toEqual(['changed-elsewhere', 'n'])
  })

  it('sends no request for a prompt whose tags do not change', async () => {
    db.add({ id: 'a', tags: ['x'] })
    db.add({ id: 'b', tags: [] })
    const result = await editTagsMany(['a', 'b'], { add: ['x'], remove: [] })
    expect(result.unchanged).toEqual(['a'])
    expect(result.updated).toEqual([{ id: 'b', tags: ['x'] }])
    expect(db.calls.filter((c) => c.startsWith('tags:'))).toEqual(['tags:b'])
  })

  it('skips a prompt that would exceed 10 tags and still updates the others', async () => {
    const full = Array.from({ length: 10 }, (_, i) => `t${i}`)
    db.add({ id: 'full', tags: full })
    db.add({ id: 'ok', tags: [] })
    const result = await editTagsMany(['full', 'ok'], { add: ['x'], remove: [] })
    expect(result.overLimit).toEqual(['full'])
    expect(result.updated).toEqual([{ id: 'ok', tags: ['x'] }])
    expect(db.row('full')?.tags).toEqual(full)
  })

  it('an id the read does not return is failed', async () => {
    db.add({ id: 'a' })
    const result = await editTagsMany(['a', 'ghost'], { add: ['x'], remove: [] })
    expect(result.failed).toEqual(['ghost'])
    expect(result.updated).toEqual([{ id: 'a', tags: ['x'] }])
  })

  it('a write error fails that prompt only; the others still go', async () => {
    db.add({ id: 'a' })
    db.add({ id: 'b' })
    db.fail('tags', { ...networkError, code: '23514' })
    const result = await editTagsMany(['a', 'b'], { add: ['x'], remove: [] })
    expect(result.failed).toEqual(['a'])
    expect(result.updated).toEqual([{ id: 'b', tags: ['x'] }])
    expect(db.row('a')?.tags).toEqual([])
  })

  it('a write that touches no row (gone or hidden) is failed', async () => {
    db.add({ id: 'a' })
    db.dropOnWrite = new Set(['a'])
    const result = await editTagsMany(['a'], { add: ['x'], remove: [] })
    expect(result).toEqual({ updated: [], unchanged: [], overLimit: [], failed: ['a'] })
  })

  it('a read error fails the ids of that chunk without throwing', async () => {
    db.add({ id: 'a' })
    db.fail('list', networkError)
    const result = await editTagsMany(['a'], { add: ['x'], remove: [] })
    expect(result).toEqual({ updated: [], unchanged: [], overLimit: [], failed: ['a'] })
    expect(db.row('a')?.tags).toEqual([])
  })

  it('reads in chunks of 100 ids; a failed chunk does not stop the next', async () => {
    for (const id of ids(150)) db.add({ id })
    db.fail('list', networkError)
    const result = await editTagsMany(ids(150), { add: ['x'], remove: [] })
    expect(db.calls.filter((c) => c === 'list')).toHaveLength(2)
    expect(result.failed).toEqual(ids(100))
    expect(result.updated.map((u) => u.id)).toEqual(ids(150).slice(100))
  })

  it('with no ids it makes no request', async () => {
    expect(await editTagsMany([], { add: ['x'], remove: [] })).toEqual({ updated: [], unchanged: [], overLimit: [], failed: [] })
    expect(db.calls).toEqual([])
  })
})

describe('prompts api: listPage (PAGE-1, PAGE-2)', () => {
  const addMany = (n: number, overrides: (i: number) => Parameters<FakePromptsDb['add']>[0]) => {
    for (let i = 0; i < n; i++) db.add(overrides(i))
  }

  it('listPage requests one page of 20 with filters and tags and returns the total count', async () => {
    const tags = ['a b', 'x"y']
    // 45 prompts in c1, 25 of them with both tags; every 5th starred; equal updated_at so only `id` orders ties.
    addMany(45, (i) => ({
      id: `p${String(i).padStart(2, '0')}`,
      category_id: 'c1',
      tags: i < 25 ? tags : ['a b'],
      is_favorite: i % 5 === 0,
    }))
    db.add({ id: 'other-cat', category_id: 'c2', tags })
    const result = await listPage({ categoryId: 'c1', favorites: false, q: '', tags, page: 2 })
    expect(result.total).toBe(25)
    expect(result.page).toBe(2)
    expect(result.rows).toHaveLength(5)
    // Starred first (p00 p05 p10 p15 p20), then the rest by id: page 2 = positions 21..25.
    expect(result.rows.map((r) => r.id)).toEqual(['p19', 'p21', 'p22', 'p23', 'p24'])
    expect(db.ranges).toEqual([[20, 39]])
    expect(db.tagFilters).toEqual(['{"a b","x\\"y"}'])
    expect(db.calls).toEqual(['list'])
  })

  it('listPage orders starred, newest edit, then id so pages never repeat or skip a row', async () => {
    addMany(30, (i) => ({ id: `p${String(i).padStart(2, '0')}`, is_favorite: i === 29, updated_at: i < 10 ? '2026-12-05T00:00:00+00:00' : '2026-12-01T00:00:00+00:00' }))
    const one = await listPage({ ...first, page: 1 })
    const two = await listPage({ ...first, page: 2 })
    const ids = [...one.rows, ...two.rows].map((r) => r.id)
    expect(ids).toHaveLength(30)
    expect(new Set(ids).size).toBe(30)
    expect(ids.slice(0, 12)).toEqual(['p29', ...Array.from({ length: 10 }, (_, i) => `p0${i}`), 'p10'])
  })

  it('listPage sends no tag filter without tags, and a filtered page counts only its view', async () => {
    addMany(3, () => ({ is_favorite: true }))
    db.add({})
    await expect(listPage({ ...first, favorites: true })).resolves.toMatchObject({ total: 3, page: 1 })
    expect(db.tagFilters).toEqual([])
  })

  it('tagsLiteral double-quotes each tag and backslash-escapes backslashes and quotes', () => {
    expect(tagsLiteral(['a'])).toBe('{"a"}')
    expect(tagsLiteral(['a b', 'x"y', 'c\\d', '{e}'])).toBe('{"a b","x\\"y","c\\\\d","{e}"}')
  })

  it('listPage throws any other error as is', async () => {
    db.fail('list', networkError)
    await expect(listPage(first)).rejects.toMatchObject({ message: networkError.message })
  })

  it.each(['error', 'empty'] as const)('listPage past the end falls back to the last page after one head count (%s)', async (mode) => {
    db.pastEnd = mode
    addMany(45, (i) => ({ id: `p${String(i).padStart(2, '0')}` }))
    const result = await listPage({ ...first, page: 9 })
    expect(result.page).toBe(3)
    expect(result.total).toBe(45)
    expect(result.rows).toHaveLength(5)
    expect(db.ranges).toEqual([[160, 179], [40, 59]])
    // The page query, one head count, then the last page.
    expect(db.calls).toEqual(['list', 'count', 'list'])
  })

  it.each(['error', 'empty'] as const)('listPage returns page 1 with no rows when the view is empty and a later page was asked (%s)', async (mode) => {
    db.pastEnd = mode
    db.add({ is_favorite: false })
    await expect(listPage({ ...first, favorites: true, page: 4 })).resolves.toEqual({ rows: [], total: 0, page: 1 })
    expect(db.calls).toEqual(['list', 'count'])
  })

  it('listPage serves the last page when the requested page is past the end', async () => {
    addMany(25, (i) => ({ id: `p${i}`, category_id: 'c1' }))
    addMany(30, (i) => ({ id: `q${i}`, category_id: 'c2' }))
    const result = await listPage({ ...first, categoryId: 'c1', page: 5 })
    expect(result).toMatchObject({ total: 25, page: 2 })
    expect(result.rows).toHaveLength(5)
  })

  it('page 1 of an empty view makes one request and returns total 0', async () => {
    await expect(listPage(first)).resolves.toEqual({ rows: [], total: 0, page: 1 })
    expect(db.calls).toEqual(['list'])
  })
})

describe('prompts api: listViewTags (PAGE-5)', () => {
  it('returns the tags of every row of the view, unpaged, with the same filters and no tag filter', async () => {
    for (let i = 0; i < 30; i++) db.add({ id: `v${i}`, category_id: 'c1', tags: [`t${i % 3}`] })
    db.add({ id: 'o', category_id: 'c2', tags: ['elsewhere'] })
    const rows = await listViewTags({ categoryId: 'c1', favorites: false, q: '' })
    expect(rows).toHaveLength(30)
    expect(rows.every((r) => r.tags.length === 1)).toBe(true)
    expect(db.ranges).toEqual([])
    expect(db.tagFilters).toEqual([])
  })

  it('surfaces a request error', async () => {
    db.fail('list', networkError)
    await expect(listViewTags(empty)).rejects.toMatchObject({ message: networkError.message })
  })
})

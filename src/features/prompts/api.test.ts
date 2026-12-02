import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { create, get, list, PromptNotFoundError, remove, setFavorite, update } from './api'
import { createFakePromptsDb, networkError, type FakePromptsDb } from './fakePromptsDb'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

let db: FakePromptsDb
beforeEach(() => {
  fakeSupabase.reset()
  db = createFakePromptsDb()
  db.install()
})

const empty = { categoryId: null, favorites: false, q: '' }

describe('prompts api (against the in-memory DB double)', () => {
  it('list returns starred first, then newest edit (PROM-AC16), with refs and without created_at', async () => {
    db.add({ id: 'old-star', is_favorite: true, updated_at: '2026-01-01T00:00:00+00:00' })
    db.add({ id: 'new', updated_at: '2026-12-01T00:00:00+00:00', refs: [{ type: 'mcp', plugin: '', name: 'github' }] })
    const rows = await list(empty)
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

  it('list searches title or content, any case (PROM-AC17) and sends one trimmed, escaped ILIKE pattern', async () => {
    db.add({ id: 't', title: 'SEO brief', content: 'x' })
    db.add({ id: 'c', title: 'y', content: 'optimise seo' })
    db.add({ id: 'n', title: 'other', content: 'z' })
    expect((await list({ q: '  SeO ' })).map((r) => r.id).sort()).toEqual(['c', 't'])
    expect(db.patterns).toEqual(['%SeO%'])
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

  it('list throws the PostgREST error object as is', async () => {
    db.fail('list', networkError)
    await expect(list(empty)).rejects.toMatchObject({ message: networkError.message })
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
    expect((await list(empty))[0].variables).toEqual(variables)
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

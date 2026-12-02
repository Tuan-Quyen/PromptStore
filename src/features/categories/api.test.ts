import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { create, ensureDefaults, list, promptCount, remove, rename } from './api'
import {
  createFakeCategoriesDb,
  duplicateError,
  networkError,
  protectedError,
  type FakeCategoriesDb,
} from './fakeCategoriesDb'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

let db: FakeCategoriesDb
beforeEach(() => {
  fakeSupabase.reset()
  db = createFakeCategoriesDb()
  db.install()
})

describe('categories api (against the in-memory DB double)', () => {
  it('ensureDefaults calls the RPC and seeds the 6 defaults once, idempotently (PROM-AC19)', async () => {
    await ensureDefaults()
    await ensureDefaults()
    expect(fakeSupabase.rpc).toHaveBeenCalledWith('ensure_default_categories')
    expect(db.names()).toEqual(['Engineer', 'Research', 'Marketing', 'Video', 'Writing', 'Other'])
    expect(db.system()?.name).toBe('Other')
  })

  it('ensureDefaults adds nothing for a user who already has categories (PROM-AC19)', async () => {
    db.add('Mine')
    await ensureDefaults()
    expect(db.names()).toEqual(['Mine'])
  })

  it('list returns the rows; create returns the new row; rename returns the updated row', async () => {
    db.add('Existing')
    const created = await create('Design')
    expect(created).toMatchObject({ name: 'Design', is_system: false })
    const renamed = await rename(created.id, 'UI')
    expect(renamed).toMatchObject({ id: created.id, name: 'UI' })
    expect((await list()).map((c) => c.name)).toEqual(['Existing', 'UI'])
  })

  it('throws the PostgREST error object as is, so errors.ts can map it', async () => {
    db.add('Design')
    await expect(create('design')).rejects.toBe(duplicateError)
    db.fail('list', networkError)
    await expect(list()).rejects.toBe(networkError)
    db.fail('rpc', networkError)
    await expect(ensureDefaults()).rejects.toBe(networkError)
  })

  it('remove moves the prompts to Other and loses none (PROM-AC22)', async () => {
    const design = db.add('Design')
    const other = db.add('Other', { is_system: true })
    db.addPrompts(design.id, 3)
    expect(await promptCount(design.id)).toBe(3)
    await remove(design.id)
    expect(db.names()).toEqual(['Other'])
    expect(db.prompts).toHaveLength(3)
    expect(db.prompts.every((p) => p.category_id === other.id)).toBe(true)
    expect(await promptCount(other.id)).toBe(3)
  })

  it('refuses to delete or rename Other and it remains (PROM-AC22a)', async () => {
    const other = db.add('Other', { is_system: true })
    await expect(remove(other.id)).rejects.toBe(protectedError)
    await expect(rename(other.id, 'Misc')).rejects.toBe(protectedError)
    expect(db.names()).toEqual(['Other'])
  })

  it('promptCount is 0 for an empty category and throws on failure', async () => {
    const empty = db.add('Empty')
    expect(await promptCount(empty.id)).toBe(0)
    db.fail('count')
    await expect(promptCount(empty.id)).rejects.toBe(networkError)
  })
})

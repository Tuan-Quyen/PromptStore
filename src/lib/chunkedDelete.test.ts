import { describe, expect, it } from 'vitest'
import { deleteInChunks, DELETE_CHUNK } from './chunkedDelete'

const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`)
const returning = (chunk: string[]) => Promise.resolve({ data: chunk.map((id) => ({ id })), error: null })
/** `check` double: the ids a `select('id').in('id', missing)` still finds. */
const present = (...found: string[]) => (missing: string[]) =>
  Promise.resolve({ data: missing.filter((id) => found.includes(id)).map((id) => ({ id })), error: null })
const never = (missing: string[]) => Promise.reject(new Error(`unexpected check of ${missing}`))

describe('deleteInChunks', () => {
  it('splits into chunks of at most 100 ids, in order', async () => {
    const sizes: number[] = []
    const result = await deleteInChunks(ids(250), (chunk) => (sizes.push(chunk.length), returning(chunk)), never)
    expect(DELETE_CHUNK).toBe(100)
    expect(sizes).toEqual([100, 100, 50])
    expect(result).toEqual({ deleted: ids(250), failed: [] })
  })

  it('an id not returned and still present (RLS filtered it) is failed', async () => {
    const result = await deleteInChunks(['a', 'b', 'c'], () => Promise.resolve({ data: [{ id: 'a' }, { id: 'c' }], error: null }), present('b'))
    expect(result).toEqual({ deleted: ['a', 'c'], failed: ['b'] })
  })

  it('an id not returned and absent (already deleted elsewhere) counts as deleted (F13)', async () => {
    const result = await deleteInChunks(['a', 'ghost'], () => Promise.resolve({ data: [{ id: 'a' }], error: null }), present())
    expect(result).toEqual({ deleted: ['a', 'ghost'], failed: [] })
  })

  it('checks only the missing ids, once per chunk, and not when every id came back', async () => {
    const asked: string[][] = []
    await deleteInChunks(['a', 'b'], returning, (m) => (asked.push(m), present()(m)))
    expect(asked).toEqual([])
    await deleteInChunks(['a', 'b', 'c'], () => Promise.resolve({ data: [{ id: 'a' }], error: null }), (m) => (asked.push(m), present()(m)))
    expect(asked).toEqual([['b', 'c']])
  })

  it('when the check itself errors, the missing ids are failed', async () => {
    const result = await deleteInChunks(
      ['a', 'b'],
      () => Promise.resolve({ data: [{ id: 'a' }], error: null }),
      () => Promise.resolve({ data: null, error: new Error('x') }),
    )
    expect(result).toEqual({ deleted: ['a'], failed: ['b'] })
  })

  it('a null data with no error and the id still present deletes nothing', async () => {
    expect(await deleteInChunks(['a'], () => Promise.resolve({ data: null, error: null }), present('a'))).toEqual({ deleted: [], failed: ['a'] })
  })

  it('a failing chunk is failed and the next chunk still runs', async () => {
    let n = 0
    const result = await deleteInChunks(ids(150), (chunk) =>
      n++ === 0 ? Promise.resolve({ data: null, error: new Error('x') }) : returning(chunk),
      never,
    )
    expect(result).toEqual({ deleted: ids(150).slice(100), failed: ids(150).slice(0, 100) })
  })

  it('no ids sends nothing', async () => {
    let calls = 0
    expect(await deleteInChunks([], (c) => (calls++, returning(c)), never)).toEqual({ deleted: [], failed: [] })
    expect(calls).toBe(0)
  })
})

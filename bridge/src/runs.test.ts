import { describe, expect, it } from 'vitest'
import { createRunRegistry } from './runs'

describe('createRunRegistry (PROM-E15, D5)', () => {
  it('allows one active run per session, others stay independent', () => {
    const runs = createRunRegistry()
    expect(runs.register('a')).not.toBeNull()
    expect(runs.register('a')).toBeNull()
    expect(runs.register('b')).not.toBeNull()
  })

  it('release frees the session and is idempotent', () => {
    const runs = createRunRegistry()
    const a = runs.register('a')!
    a.release()
    a.release()
    expect(runs.register('a')).not.toBeNull()
  })

  it('a stale release does not delete a newer entry', async () => {
    const runs = createRunRegistry({ settleTimeoutMs: 5 })
    const first = runs.register('a')!
    await runs.cancel('a') // gives up waiting and drops the entry
    const second = runs.register('a')!
    first.release()
    expect(runs.register('a')).toBeNull()
    second.release()
  })

  it('cancel returns false when nothing runs', async () => {
    expect(await createRunRegistry().cancel('nope')).toBe(false)
  })

  it('cancel aborts, waits for release, then frees the key', async () => {
    const runs = createRunRegistry()
    const run = runs.register('a')!
    let released = false
    const canceled = runs.cancel('a')
    expect(run.controller.signal.aborted).toBe(true)
    setTimeout(() => {
      released = true
      run.release()
    }, 20)
    expect(await canceled).toBe(true)
    expect(released).toBe(true)
    expect(runs.register('a')).not.toBeNull()
  })

  it('cancel drops the entry after the settle timeout when the child never closes', async () => {
    const runs = createRunRegistry({ settleTimeoutMs: 20 })
    runs.register('a')
    expect(await runs.cancel('a')).toBe(true)
    expect(runs.register('a')).not.toBeNull()
  })

  it('repeated cancels are harmless', async () => {
    const runs = createRunRegistry({ settleTimeoutMs: 20 })
    const run = runs.register('a')!
    const results = await Promise.all([runs.cancel('a'), runs.cancel('a')])
    expect(results).toEqual([true, true])
    run.release()
    expect(await runs.cancel('a')).toBe(false)
  })
})

import { describe, expect, it, vi } from 'vitest'
import { seedDictionary, type SeedClient } from './dictionarySeed'

const KEY = 'sb_secret_abcdefghijklmnop1234'
const env = { VITE_SUPABASE_URL: 'https://proj.example.test', SUPABASE_SECRET_KEY: KEY }
const doc = {
  counts: { domains: 2, sections: 3, coreLinks: 1, keywords: 4 },
  domains: [
    { slug: 'core-technical', name: 'Core technical', group: 'Technical', core: [], sections: [
      { name: 'Threading', keywords: [{ keyword: 'Thread', meaning: 'Luồng', note: 'Ghi chú' }, { keyword: 'Lock', meaning: 'Khoá', note: 'Ghi chú' }] },
      { name: 'Memory', keywords: [{ keyword: 'Heap', meaning: 'Vùng nhớ', note: 'Ghi chú' }] },
    ] },
    { slug: 'web', name: 'Web', group: 'Technical', core: ['Threading'], sections: [
      { name: 'HTTP', keywords: [{ keyword: 'Cookie', meaning: 'Cookie', note: 'Ghi chú' }] },
    ] },
  ],
}
const json = JSON.stringify(doc)

function setup(returned: unknown = doc.counts, rpcError: { message: string; code?: string; name?: string } | null = null) {
  const rpc = vi.fn(async () => ({ data: rpcError ? null : returned, error: rpcError }))
  const client: SeedClient = { rpc }
  const create = vi.fn(() => client)
  const out: string[] = []
  const log = { log: (m: string) => out.push(m), error: (m: string) => out.push(m) }
  const run = (apply: boolean, e: Record<string, string | undefined> = env, text = json) =>
    seedDictionary({ env: e, apply, read: () => text, createClient: create, log })
  return { rpc, create, out, run }
}

describe('DICT-AC9: dictionary seed', () => {
  it('writes nothing without --apply and fails when returned counts differ', async () => {
    const dry = setup()
    expect(await dry.run(false)).toBe(0)
    expect(dry.create).not.toHaveBeenCalled()
    expect(dry.rpc).not.toHaveBeenCalled()
    expect(dry.out.join('\n')).toContain('proj.example.test')
    expect(dry.out.join('\n')).toContain('dry run')

    const ok = setup()
    expect(await ok.run(true)).toBe(0)
    expect(ok.rpc).toHaveBeenCalledWith('replace_dictionary', { doc })

    const bad = setup({ ...doc.counts, keywords: 3 })
    expect(await bad.run(true)).toBe(1)
    expect(bad.out.join('\n')).toContain('keywords')
  })

  it('exits 1 on an RPC error without printing the key', async () => {
    const t = setup(null, { message: 'dictionary_count_mismatch', code: 'P0001' })
    expect(await t.run(true)).toBe(1)
    expect(t.out.join('\n')).toContain('P0001')
    expect(t.out.join('\n')).not.toContain(KEY)
  })

  it('names the missing variables, never values', async () => {
    const t = setup()
    expect(await t.run(true, { VITE_SUPABASE_URL: env.VITE_SUPABASE_URL })).toBe(1)
    expect(t.out.join('\n')).toContain('SUPABASE_SECRET_KEY')
    expect(t.create).not.toHaveBeenCalled()
  })

  it('rejects an invalid file before any call, even with --apply', async () => {
    const t = setup()
    const wrong = JSON.stringify({ ...doc, counts: { ...doc.counts, keywords: 5 } })
    expect(await t.run(true, env, wrong)).toBe(1)
    expect(await t.run(true, env, '{not json')).toBe(1)
    expect(t.create).not.toHaveBeenCalled()
  })

  it('a dry run also fails on an invalid file', async () => {
    const t = setup()
    expect(await t.run(false, env, '{}')).toBe(1)
  })

  it('never prints the key on any path', async () => {
    for (const apply of [false, true]) {
      const t = setup()
      await t.run(apply)
      expect(t.out.join('\n')).not.toContain(KEY)
    }
  })

  it('rejects a key with a newline or other characters outside printable ASCII before any client is made, without printing it', async () => {
    for (const bad of ['sb_secret_abc\ndef', 'sb_secret abc', 'sb_secret_é']) {
      const t = setup()
      expect(await t.run(true, { ...env, SUPABASE_SECRET_KEY: bad })).toBe(1)
      expect(t.create).not.toHaveBeenCalled()
      expect(t.out.join('\n')).toContain('SUPABASE_SECRET_KEY')
      expect(t.out.join('\n')).not.toContain('abc')
    }
  })

  it('requires https for a remote host, http only for loopback', async () => {
    const remote = setup()
    expect(await remote.run(true, { ...env, VITE_SUPABASE_URL: 'http://proj.example.test' })).toBe(1)
    expect(remote.create).not.toHaveBeenCalled()
    expect(remote.out.join('\n')).toContain('VITE_SUPABASE_URL')
    for (const url of ['http://localhost:54321', 'http://127.0.0.1:54321', 'http://[::1]:54321']) {
      const t = setup()
      expect(await t.run(true, { ...env, VITE_SUPABASE_URL: url })).toBe(0)
    }
  })

  it('prints only the error name when the error has no code', async () => {
    const t = setup(null, { message: 'secret detail ' + KEY, name: 'FetchError' })
    expect(await t.run(true)).toBe(1)
    expect(t.out.join('\n')).toContain('FetchError')
    expect(t.out.join('\n')).not.toContain(KEY)
  })
})

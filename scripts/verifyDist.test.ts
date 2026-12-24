import { describe, expect, it } from 'vitest'
import { checkDist, type DistFile } from './verifyDist'

const EMAIL = 'Owner@Example.Test'
const goodEnv = {
  VITE_SUPABASE_URL: 'https://x.example.test',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'pk',
  ADMIN_EMAIL: EMAIL,
}
const CSP = "default-src 'self'; connect-src 'self' https://x.example.test; object-src 'none'"
const clean = (extra = ''): DistFile[] => [{ name: 'assets/index.js', text: `var h="x";${extra}` }]
const run = (files: DistFile[], env: Record<string, string | undefined> = goodEnv, vercel = false, csp = CSP) =>
  checkDist(files, { csp, env, vercel })

describe('F2: bridge leftovers', () => {
  it.each([
    'BRIDGE_TOKEN',
    '/api/generator/turn',
    '/api/generator/cancel',
    '/api/generator/keywords',
    '/api/inbox',
    '/api/library/scan',
    '/api/health',
    '/api/settings',
    'promptstore.bridge',
    '127.0.0.1:8787',
  ])(
    'fails on %s',
    (needle) => {
      const { problems } = run(clean(`fetch("${needle}")`))
      expect(problems.some((p) => p.startsWith('assets/index.js:') && p.includes(needle))).toBe(true)
    },
  )

  it.each(['/api/broadcast'])('does not fail on %s', (needle) => {
    expect(run(clean(`fetch("${needle}")`)).problems).toEqual([])
  })
})

describe('LLOCAL-AC6: hosted dist has no library_items', () => {
  it('hosted dist has no library_items', () => {
    const { problems } = run(clean('sb.from("library_items").select()'))
    expect(problems.some((p) => p.startsWith('assets/index.js:') && p.includes('library_items'))).toBe(true)
  })
})

describe('LLOCAL F4: hosted dist has no scan schema', () => {
  it('fails on claudeAiConnectors', () => {
    const { problems } = run(clean('z.object({claudeAiConnectors:z.array(z.string())})'))
    expect(problems.some((p) => p.startsWith('assets/index.js:') && p.includes('claudeAiConnectors'))).toBe(true)
  })
})

describe('DICT: no bundled dictionary', () => {
  it('fails when the bundle contains dictionary data', () => {
    const { problems } = run(clean('var m="Luồng thực thi nhỏ nhất trong một tiến trình, chia sẻ bộ nhớ với các luồng khác cùng tiến trình."'))
    expect(problems.some((p) => p.startsWith('assets/index.js:') && p.includes('dictionary data'))).toBe(true)
  })

  it('fails when the bundle names the seed file', () => {
    expect(run(clean('import("supabase/seed/dictionary.json")')).problems.some((p) => p.includes('dictionary data'))).toBe(true)
  })

  it('does not fail on the table names the app reads', () => {
    expect(run(clean('sb.from("dictionary_keywords").select()')).problems).toEqual([])
  })
})

describe('F3: Vercel build env', () => {
  it.each(['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'])('fails on Vercel when %s is blank', (name) => {
    const { problems } = run(clean(), { ...goodEnv, [name]: '  ' }, true)
    expect(problems.some((p) => p.includes(name))).toBe(true)
  })

  it('does not need ADMIN_EMAIL on Vercel and does not look for an admin hash (UISET-AC8)', () => {
    const { ADMIN_EMAIL: _unused, ...env } = goodEnv
    void _unused
    const r = run([{ name: 'assets/index.js', text: 'var h="";' }], env, true)
    expect(r.problems).toEqual([])
  })

  it('passes on Vercel with a blank ADMIN_EMAIL', () => {
    expect(run(clean(), { ...goodEnv, ADMIN_EMAIL: '  ' }, true).problems).toEqual([])
  })

  it('passes on Vercel with the Supabase env set', () => {
    expect(run(clean(), goodEnv, true).problems).toEqual([])
  })

  it('does not fail outside Vercel with missing env', () => {
    expect(run([{ name: 'assets/index.js', text: 'x' }], {}, false).problems).toEqual([])
  })

  it('never prints env values', () => {
    const { problems, notes } = run(clean(`"${EMAIL.toLowerCase()}"`), goodEnv, true)
    const out = [...problems, ...notes].join('\n')
    expect(out).not.toContain('owner@example.test')
    expect(out).not.toContain('x.example.test')
  })
})

describe('F7: plain-email check skipped', () => {
  it('notes (name only) when ADMIN_EMAIL is unset', () => {
    const { notes } = run(clean(), {}, false)
    expect(notes).toEqual([expect.stringContaining('ADMIN_EMAIL')])
  })

  it('has no note when ADMIN_EMAIL is set, and still flags the plain email', () => {
    const r = run(clean(`"${EMAIL.toLowerCase()}"`))
    expect(r.notes).toEqual([])
    expect(r.problems.some((p) => p.includes('plain ADMIN_EMAIL'))).toBe(true)
  })
})

describe('UISET-AC9/AC10: Supabase host in the CSP connect-src', () => {
  it('passes on Vercel when the build-time host is in connect-src', () => {
    expect(run(clean(), goodEnv, true).problems).toEqual([])
  })

  it('fails on Vercel when the host is missing from connect-src (names the check, not the host)', () => {
    const csp = "default-src 'self'; connect-src 'self' https://other.example.test; object-src 'none'"
    const { problems } = run(clean(), goodEnv, true, csp)
    expect(problems.some((p) => p.includes('connect-src'))).toBe(true)
    expect(problems.join('\n')).not.toContain('x.example.test')
  })

  it('does not accept the host from another directive', () => {
    const csp = "default-src https://x.example.test; connect-src 'self'; img-src https://x.example.test"
    expect(run(clean(), goodEnv, true, csp).problems.some((p) => p.includes('connect-src'))).toBe(true)
  })

  it('does not accept a host that only shares a prefix', () => {
    const csp = "connect-src 'self' https://x.example.test.evil.test"
    expect(run(clean(), goodEnv, true, csp).problems.some((p) => p.includes('connect-src'))).toBe(true)
  })

  it('fails on Vercel when the CSP has no connect-src', () => {
    expect(run(clean(), goodEnv, true, "default-src 'self'").problems.some((p) => p.includes('connect-src'))).toBe(true)
  })

  it('is not checked outside Vercel', () => {
    expect(run(clean(), goodEnv, false, "connect-src 'self'").problems).toEqual([])
  })

  it('skips the host check when the URL is blank (the blank-env problem already fails)', () => {
    const { problems } = run(clean(), { ...goodEnv, VITE_SUPABASE_URL: ' ' }, true)
    expect(problems.some((p) => p.includes('connect-src'))).toBe(false)
  })
})

describe('I80: Supabase secret key', () => {
  // Assembled at run time so no key-shaped literal sits in the repo for secret scanners.
  const fakeKey = ['sb', 'secret', 'FAKE'.repeat(6)].join('_')

  it('a full sb_secret_ key shape fails, the bare prefix passes', () => {
    expect(run(clean(`var k="${fakeKey}"`)).problems).toEqual(['assets/index.js: contains a Supabase secret key (sb_secret_...)'])
    // supabase-js ships the bare prefix as a string.
    expect(run(clean('k.startsWith("sb_secret_")')).problems).toEqual([])
  })

  it('never prints the key', () => {
    const { problems, notes } = run(clean(`var k="${fakeKey}"`))
    expect(problems).toHaveLength(1)
    expect([...problems, ...notes].join('\n')).not.toContain('FAKE')
  })
})

describe('I80: inline <script> CSP hash', () => {
  const BODY = 'window.__FAKE_BOOT__ = 1'
  // sha256 of BODY, computed outside the code under test (openssl dgst -sha256 -binary | base64).
  const HASH = "'sha256-zEHS2jStEwMCjVjPwQ5kM16pIx9q59ikjWG2A1CJoi8='"
  const html = (script: string): DistFile[] => [{ name: 'index.html', text: `<html><head>${script}</head></html>` }]
  const withScriptSrc = (hash: string) => `${CSP}; script-src 'self' ${hash}`

  it('an inline script fails when its hash is missing from the CSP and passes when present', () => {
    const files = html(`<script>${BODY}</script>`)
    expect(run(files).problems).toEqual([`index.html: inline <script> hash ${HASH} is not in the vercel.json CSP`])
    expect(run(files, goodEnv, false, withScriptSrc(HASH)).problems).toEqual([])
  })

  it('does not check a <script src>', () => {
    expect(run(html('<script type="module" crossorigin src="/assets/index.js"></script>')).problems).toEqual([])
  })
})

describe('I96: legacy service_role JWT', () => {
  // Built at run time so no JWT literal sits in the repo.
  const b64 = (v: unknown) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')
  const jwt = (payload: unknown) => [b64({ alg: 'HS256', typ: 'JWT' }), b64(payload), b64('fake-signature')].join('.')
  const service = jwt({ iss: 'supabase', role: 'service_role' })
  const anon = jwt({ iss: 'supabase', role: 'anon' })
  const PROBLEM = 'assets/index.js: contains a Supabase service_role key (legacy JWT)'

  it('a service_role JWT fails the build and is not printed, an anon JWT passes (I96)', () => {
    const { problems, notes } = run(clean(`var k="${service}"`))
    expect(problems).toEqual([PROBLEM])
    const out = [...problems, ...notes].join('\n')
    for (const part of service.split('.')) expect(out).not.toContain(part)
    expect(run(clean(`var k="${anon}"`)).problems).toEqual([])
  })

  it('finds it next to an anon JWT, and glued behind another eyJ run', () => {
    expect(run(clean(`var a="${anon}",k="${service}"`)).problems).toEqual([PROBLEM])
    expect(run(clean(`var k="eyJx.${service}"`)).problems).toEqual([PROBLEM])
  })

  it.each([
    ['payload is not JSON', jwt('not json')],
    ['payload is JSON null', jwt('null')],
    ['two segments only', `${b64({ alg: 'x' })}.${b64({ role: 'service_role' })}`],
    ['junk', 'eyJ.@@@.sig eyJabc.def.ghi'],
  ])('does not crash or fail on a look-alike: %s', (_name, text) => {
    expect(run(clean(`var k="${text}"`)).problems).toEqual([])
  })
})

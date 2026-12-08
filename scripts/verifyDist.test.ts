import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { checkDist, type DistFile } from './verifyDist'

const EMAIL = 'Owner@Example.Test'
const HASH = createHash('sha256').update('owner@example.test').digest('hex')
const goodEnv = {
  VITE_SUPABASE_URL: 'https://x.example.test',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'pk',
  ADMIN_EMAIL: EMAIL,
}
const clean = (extra = ''): DistFile[] => [{ name: 'assets/index.js', text: `var h="${HASH}";${extra}` }]
const run = (files: DistFile[], env: Record<string, string | undefined> = goodEnv, vercel = false) =>
  checkDist(files, { csp: '', env, vercel })

describe('F2: bridge leftovers', () => {
  it.each(['BRIDGE_TOKEN', '/api/generator/turn', '/api/generator/cancel', '/api/inbox', '/api/health'])(
    'fails on %s',
    (needle) => {
      const { problems } = run(clean(`fetch("${needle}")`))
      expect(problems.some((p) => p.startsWith('assets/index.js:') && p.includes(needle))).toBe(true)
    },
  )

  it.each(['/api/library/scan', '/api/broadcast'])('does not fail on %s', (needle) => {
    expect(run(clean(`fetch("${needle}")`)).problems).toEqual([])
  })
})

describe('F3: Vercel build env', () => {
  it.each(['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'ADMIN_EMAIL'])('fails on Vercel when %s is blank', (name) => {
    const { problems } = run(clean(), { ...goodEnv, [name]: '  ' }, true)
    expect(problems.some((p) => p.includes(name))).toBe(true)
  })

  it('fails on Vercel when the bundle lacks the admin email hash', () => {
    const { problems } = run([{ name: 'assets/index.js', text: 'var h="";' }], goodEnv, true)
    expect(problems.some((p) => p.includes('VITE_ADMIN_EMAIL_SHA256'))).toBe(true)
  })

  it('passes on Vercel with full env and the hash in the bundle', () => {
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

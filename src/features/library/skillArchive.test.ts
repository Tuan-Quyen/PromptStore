import { describe, expect, it } from 'vitest'
import { LIBRARY_MAX_DROP_ENTRIES, LIBRARY_MAX_FILE_BYTES } from '@shared/library'
import { readSkillArchive } from './skillArchive'
import { skillFile, zip } from './skillArchive.testkit'

const md = (name: string) => `---\nname: ${name}\ndescription: Does things\n---\nbody`
const reasonOf = async (bytes: Buffer, name = 'a.skill') => {
  const r = await readSkillArchive(skillFile(name, bytes))
  return r.ok ? null : r.reason
}

describe('readSkillArchive', () => {
  it('a .skill zip yields its <name>/SKILL.md as a VFile', async () => {
    const bytes = zip([
      { name: 'demo/SKILL.md', data: md('demo') },
      { name: 'demo/references/a.md', data: 'ref one' },
      { name: 'demo/references/b.md', data: 'ref two', method: 0 },
    ])
    const r = await readSkillArchive(skillFile('demo.skill', bytes))
    expect(r).toEqual({ ok: true, file: { path: 'demo/SKILL.md', text: md('demo') } })
  })

  it('reads a stored (method 0) SKILL.md and prefixes a root SKILL.md with the archive name', async () => {
    const r = await readSkillArchive(skillFile('root-skill.skill', zip([{ name: 'SKILL.md', data: 'hi', method: 0 }])))
    expect(r).toEqual({ ok: true, file: { path: 'root-skill/SKILL.md', text: 'hi' } })
  })

  it('ignores path traversal: only the last segments name the file', async () => {
    const r = await readSkillArchive(skillFile('x.skill', zip([{ name: '../../etc/evil/SKILL.md', data: 'x' }])))
    expect(r).toEqual({ ok: true, file: { path: 'etc/evil/SKILL.md', text: 'x' } })
  })

  it('refuses a corrupt zip, a zip with no SKILL.md, and entries over the size cap', async () => {
    expect(await reasonOf(Buffer.from('this is not a zip at all'))).toMatch(/not a valid \.skill/i)
    expect(await reasonOf(zip([{ name: 'demo/readme.md', data: 'x' }]))).toMatch(/no SKILL\.md/i)
    expect(await reasonOf(zip([{ name: 'a/SKILL.md', data: 'x' }, { name: 'b/SKILL.md', data: 'y' }]))).toMatch(/more than one SKILL\.md/i)
    // honest oversize, deflate and stored
    const big = 'x'.repeat(LIBRARY_MAX_FILE_BYTES + 1)
    expect(await reasonOf(zip([{ name: 'a/SKILL.md', data: big }]))).toMatch(/too large/i)
    expect(await reasonOf(zip([{ name: 'a/SKILL.md', data: big, method: 0 }]))).toMatch(/too large/i)
    // a header that lies about its size must not get past the cap: the stream is cut while inflating
    expect(await reasonOf(zip([{ name: 'a/SKILL.md', data: big, claimSize: 10 }]))).toMatch(/too large/i)
    // truncated archive, encrypted entry, unsupported method
    const ok = zip([{ name: 'a/SKILL.md', data: md('a') }])
    expect(await reasonOf(ok.subarray(0, ok.length - 30))).toMatch(/not a valid \.skill/i)
    expect(await reasonOf(zip([{ name: 'a/SKILL.md', data: 'x', flags: 1 }]))).toMatch(/encrypted/i)
    expect(await reasonOf(zip([{ name: 'a/SKILL.md', data: 'x', method: 12 }]))).toMatch(/unsupported/i)
  })

  it('picks the shallowest SKILL.md when others are nested below it, and refuses a tie in depth', async () => {
    const nested = zip([
      { name: 'demo/examples/x/SKILL.md', data: 'nested' },
      { name: 'demo/SKILL.md', data: md('demo') },
    ])
    expect(await readSkillArchive(skillFile('demo.skill', nested))).toEqual({ ok: true, file: { path: 'demo/SKILL.md', text: md('demo') } })
    expect(await reasonOf(zip([{ name: 'a/SKILL.md', data: 'x' }, { name: 'b/SKILL.md', data: 'y' }, { name: 'c/d/SKILL.md', data: 'z' }]))).toMatch(/more than one SKILL\.md/i)
  })

  it('refuses a corrupt deflate stream inside an otherwise valid zip', async () => {
    const bytes = zip([{ name: 'a/SKILL.md', data: md('a') }])
    const at = bytes.indexOf(Buffer.from('a/SKILL.md')) + 'a/SKILL.md'.length
    bytes.fill(0xff, at, at + 4) // the first deflate bytes: an invalid block type
    expect(await reasonOf(bytes)).toMatch(/not a valid \.skill/i)
  })

  it('refuses more entries than the drop cap, and a zip64 marker', async () => {
    const many = Array.from({ length: LIBRARY_MAX_DROP_ENTRIES + 1 }, (_, i) => ({ name: `a/f${i}.md`, data: 'x', method: 0 }))
    expect(await reasonOf(zip([{ name: 'a/SKILL.md', data: 'x' }, ...many]))).toMatch(/too many files/i)
    const z64 = zip([{ name: 'a/SKILL.md', data: 'x' }])
    z64.writeUInt16LE(0xffff, z64.length - 22 + 10) // entry count of the end record
    expect(await reasonOf(z64)).toMatch(/zip64/i)
  })

  it('refuses an archive over the archive cap without reading it', async () => {
    const f = skillFile('huge.skill', Buffer.from('x'))
    Object.defineProperty(f, 'size', { value: 50 * 1024 * 1024 })
    expect(await readSkillArchive(f)).toEqual({ ok: false, reason: expect.stringMatching(/too large/i) })
  })
})

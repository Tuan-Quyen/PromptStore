import { describe, expect, it, vi } from 'vitest'
import { LIBRARY_MAX_DROP_ENTRIES, LIBRARY_MAX_FILE_BYTES } from '@shared/library'
import { TOO_LARGE, readDropped, readPicked } from './dropFiles'
import { zip } from './skillArchive.testkit'

type Node = { name: string; text?: string; bytes?: Uint8Array<ArrayBuffer>; size?: number; children?: Node[] }

const file = (name: string, text = ''): Node => ({ name, text })
const dir = (name: string, ...children: Node[]): Node => ({ name, children })

/** A fake FileSystemEntry tree; `readEntries` hands out `batch` entries at a time and `[]` at the end, like Chrome. */
function entryOf(n: Node, parent: string, reads: string[], batch = 2): FileSystemEntry {
  const fullPath = `${parent}/${n.name}`
  if (n.children) {
    const kids = n.children
    return {
      isFile: false,
      isDirectory: true,
      name: n.name,
      fullPath,
      createReader: () => {
        let at = 0
        return {
          readEntries: (ok: (e: FileSystemEntry[]) => void) => {
            const slice = kids.slice(at, at + batch)
            at += batch
            ok(slice.map((k) => entryOf(k, fullPath, reads, batch)))
          },
        }
      },
    } as unknown as FileSystemEntry
  }
  return {
    isFile: true,
    isDirectory: false,
    name: n.name,
    fullPath,
    file: (ok: (f: File) => void) => {
      const f = new File([n.bytes ?? n.text ?? ''], n.name)
      if (n.size !== undefined) Object.defineProperty(f, 'size', { value: n.size })
      const text = f.text.bind(f)
      f.text = () => {
        reads.push(fullPath)
        return text()
      }
      ok(f)
    },
  } as unknown as FileSystemEntry
}

function items(nodes: Node[], reads: string[] = []): DataTransferItem[] {
  return nodes.map((n) => ({ kind: 'file', webkitGetAsEntry: () => entryOf(n, '', reads) }) as unknown as DataTransferItem)
}

const paths = (r: { files: { path: string }[] }) => r.files.map((f) => f.path).sort()

describe('readDropped (LMAN-AC27, AC32)', () => {
  it('walks a dropped folder across readEntries batches into relative `/` paths', async () => {
    const tree = dir('tt', file('a.md', 'A'), file('b.md', 'B'), file('c.md', 'C'), dir('skills', dir('x', file('SKILL.md', 'S'))))
    const r = await readDropped(items([tree]))
    expect(paths(r)).toEqual(['tt/a.md', 'tt/b.md', 'tt/c.md', 'tt/skills/x/SKILL.md'])
    expect(r.files.find((f) => f.path === 'tt/a.md')?.text).toBe('A')
    expect(r.note).toBeNull()
  })

  it('reads a .skill file inside a dropped folder through the archive path', async () => {
    const bytes = new Uint8Array(zip([{ name: 'demo/SKILL.md', data: 'from zip' }]))
    const bad = { name: 'bad.skill', text: 'not a zip' }
    const r = await readDropped(items([dir('pack', { name: 'demo.skill', bytes }, bad)]))
    expect(r.files).toEqual([{ path: 'demo/SKILL.md', text: 'from zip' }])
    expect(r.refused).toEqual([{ name: 'bad.skill', reason: expect.stringMatching(/not a valid \.skill/i) }])
  })

  it('keeps loose dropped files as bare names', async () => {
    const r = await readDropped(items([file('one.md', '1'), file('two.md', '2')]))
    expect(paths(r)).toEqual(['one.md', 'two.md'])
  })

  it('refuses a file over the size cap without reading it (AC29)', async () => {
    const reads: string[] = []
    const big = { name: 'big.md', text: '', size: LIBRARY_MAX_FILE_BYTES + 1 }
    const r = await readDropped(items([big, file('ok.md', 'x')], reads))
    expect(r.refused).toEqual([{ name: 'big.md', reason: TOO_LARGE }])
    expect(TOO_LARGE).toBe('File too large (max 100 KB)')
    expect(paths(r)).toEqual(['ok.md'])
    expect(reads).not.toContain('/big.md')
  })

  it('reads a file of exactly the cap', async () => {
    const r = await readDropped(items([{ name: 'edge.md', text: 'e', size: LIBRARY_MAX_FILE_BYTES }]))
    expect(paths(r)).toEqual(['edge.md'])
  })

  it('stops at the entry cap and says so', async () => {
    const many = Array.from({ length: LIBRARY_MAX_DROP_ENTRIES + 5 }, (_, i) => file(`f${i}.md`, 'x'))
    const r = await readDropped(items([dir('big', ...many)]))
    expect(r.files.length).toBeLessThanOrEqual(LIBRARY_MAX_DROP_ENTRIES)
    expect(r.files.length).toBeGreaterThan(LIBRARY_MAX_DROP_ENTRIES - 5)
    expect(r.note).toBe(`Only the first ${LIBRARY_MAX_DROP_ENTRIES} entries were read`)
  })

  it('does not go deeper than 3 folders and skips node_modules, .git and dot-folders but not .claude-plugin', async () => {
    const tree = dir(
      'root',
      dir('a', dir('b', dir('c', file('ok.md', 'x'), dir('d', file('deep.md', 'x'))))),
      dir('node_modules', file('n.md', 'x')),
      dir('.git', file('g.md', 'x')),
      dir('.hidden', file('h.md', 'x')),
      dir('.claude-plugin', file('plugin.json', '{}')),
    )
    const r = await readDropped(items([tree]))
    expect(paths(r)).toEqual(['root/.claude-plugin/plugin.json', 'root/a/b/c/ok.md'])
  })

  it('only reads files the caller wants and lists the rest as skipped', async () => {
    const reads: string[] = []
    const r = await readDropped(items([dir('p', file('a.md', 'x'), file('logo.png', 'x'))], reads), (p) => p.endsWith('.md'))
    expect(paths(r)).toEqual(['p/a.md'])
    expect(r.skipped).toEqual(['p/logo.png'])
    expect(reads).toEqual(['/p/a.md'])
  })

  it('falls back to getAsFile() when webkitGetAsEntry is missing', async () => {
    const f = new File(['hi'], 'plain.md')
    const item = { kind: 'file', getAsFile: () => f } as unknown as DataTransferItem
    const r = await readDropped([item])
    expect(r.files).toEqual([{ path: 'plain.md', text: 'hi' }])
  })

  it('ignores dropped text items (kind string)', async () => {
    const r = await readDropped([{ kind: 'string' } as unknown as DataTransferItem])
    expect(r.files).toEqual([])
  })

  it('takes the entries before the first await (the drop event clears them afterwards)', async () => {
    const get = vi.fn(() => entryOf(file('x.md', 'x'), '', []))
    const p = readDropped([{ kind: 'file', webkitGetAsEntry: get } as unknown as DataTransferItem])
    expect(get).toHaveBeenCalledTimes(1)
    await p
  })
})

function picked(path: string, text = 'x', size?: number): File {
  const f = new File([text], path.split('/').pop() ?? path)
  if (path.includes('/')) Object.defineProperty(f, 'webkitRelativePath', { value: path })
  if (size !== undefined) Object.defineProperty(f, 'size', { value: size })
  return f
}

describe('readPicked (file and folder pickers)', () => {
  it('uses webkitRelativePath, else the file name, and applies the same caps and skips', async () => {
    const r = await readPicked([
      picked('tt/commands/a.md', 'A'),
      picked('tt/node_modules/n.md'),
      picked('tt/.git/g.md'),
      picked('tt/a/b/c/d/e.md'),
      picked('loose.md', 'L'),
      picked('tt/huge.md', 'x', LIBRARY_MAX_FILE_BYTES + 1),
    ])
    expect(paths(r)).toEqual(['loose.md', 'tt/commands/a.md'])
    expect(r.refused).toEqual([{ name: 'huge.md', reason: TOO_LARGE }])
  })

  it('stops at the entry cap', async () => {
    const many = Array.from({ length: LIBRARY_MAX_DROP_ENTRIES + 3 }, (_, i) => picked(`d/f${i}.md`))
    const r = await readPicked(many)
    expect(r.files).toHaveLength(LIBRARY_MAX_DROP_ENTRIES)
    expect(r.note).toBe(`Only the first ${LIBRARY_MAX_DROP_ENTRIES} entries were read`)
  })
})

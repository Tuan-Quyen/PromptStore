/**
 * Reads the SKILL.md of a `.skill` file (a zip: `<name>/SKILL.md` plus optional references) in the browser.
 * Nothing is uploaded or run, and the archive is treated as hostile: its size, entry count and the
 * inflated size of the one entry we read are capped, header sizes are never trusted, entry names are
 * only used for the fallback skill name, and anything odd is a refusal, never a throw.
 */
import { LIBRARY_MAX_DROP_ENTRIES, LIBRARY_MAX_FILE_BYTES } from '@shared/library'
import type { VFile } from '@shared/libraryFiles'

export type ArchiveRead = { ok: true; file: VFile } | { ok: false; reason: string }

const LIBRARY_MAX_ARCHIVE_BYTES = 5 * 1024 * 1024

const INVALID = 'Not a valid .skill file'
const TOO_LARGE = `SKILL.md too large (max ${LIBRARY_MAX_FILE_BYTES / 1024} KB)`
const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50
/** End record (22 bytes) + the longest comment a zip allows. */
const EOCD_WINDOW = 22 + 0xffff

class Refuse extends Error {}

type Entry = { name: string; method: number; flags: number; compressed: number; size: number; header: number }

function entries(view: DataView, bytes: Uint8Array): Entry[] {
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - EOCD_WINDOW); i--) {
    if (view.getUint32(i, true) === EOCD) {
      end = i
      break
    }
  }
  if (end < 0) throw new Refuse(INVALID)
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  if (count === 0xffff || at === 0xffffffff) throw new Refuse('Unsupported .skill file (zip64)')
  if (count > LIBRARY_MAX_DROP_ENTRIES) throw new Refuse(`Too many files in the .skill (max ${LIBRARY_MAX_DROP_ENTRIES})`)
  const out: Entry[] = []
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL) throw new Refuse(INVALID)
    const nameLen = view.getUint16(at + 28, true)
    const skip = nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (at + 46 + skip > bytes.length) throw new Refuse(INVALID)
    out.push({
      name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen)),
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      compressed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      header: view.getUint32(at + 42, true),
    })
    at += 46 + skip
  }
  return out
}

/** Inflates raw deflate data, stopping (and refusing) as soon as the output passes the cap. */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Refuse('This browser cannot read .skill files')
  // Not `Blob.stream()`: a plain ReadableStream also exists where Blob lacks it.
  const source = new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(new Uint8Array(data))
      c.close()
    },
  })
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > LIBRARY_MAX_FILE_BYTES) {
        void reader.cancel().catch(() => undefined)
        throw new Refuse(TOO_LARGE)
      }
      parts.push(value)
    }
  } catch (err) {
    if (err instanceof Refuse) throw err
    throw new Refuse(INVALID)
  }
  const out = new Uint8Array(total)
  let pos = 0
  for (const p of parts) {
    out.set(p, pos)
    pos += p.length
  }
  return out
}

async function bytesOf(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer())
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer))
    r.onerror = () => reject(r.error)
    r.readAsArrayBuffer(file)
  })
}

/** Folder segments only: empty, `.` and `..` are dropped so a hostile name cannot point anywhere. */
const safePath = (name: string) => name.split(/[\\/]+/).filter((s) => s !== '' && s !== '.' && s !== '..')

async function read(file: File): Promise<VFile> {
  if (file.size > LIBRARY_MAX_ARCHIVE_BYTES) throw new Refuse(`File too large (max ${LIBRARY_MAX_ARCHIVE_BYTES / 1024 / 1024} MB)`)
  const bytes = await bytesOf(file)
  if (bytes.length > LIBRARY_MAX_ARCHIVE_BYTES) throw new Refuse(`File too large (max ${LIBRARY_MAX_ARCHIVE_BYTES / 1024 / 1024} MB)`)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const found = entries(view, bytes).filter((e) => !e.name.endsWith('/') && safePath(e.name).pop()?.toLowerCase() === 'skill.md')
  if (found.length === 0) throw new Refuse('No SKILL.md in the .skill file')
  // Nested SKILL.md files (examples, fixtures) are fine: the shallowest one is the skill, a tie is ambiguous.
  const depth = (e: Entry) => safePath(e.name).length
  const top = Math.min(...found.map(depth))
  const shallowest = found.filter((e) => depth(e) === top)
  if (shallowest.length > 1) throw new Refuse('More than one SKILL.md in the .skill file')
  const e = shallowest[0]!
  if (e.flags & 1) throw new Refuse('Encrypted .skill files are not supported')
  if (e.method !== 0 && e.method !== 8) throw new Refuse('Unsupported compression in the .skill file')
  if (e.header + 30 > bytes.length || view.getUint32(e.header, true) !== LOCAL) throw new Refuse(INVALID)
  const start = e.header + 30 + view.getUint16(e.header + 26, true) + view.getUint16(e.header + 28, true)
  if (start + e.compressed > bytes.length) throw new Refuse(INVALID)
  const data = bytes.subarray(start, start + e.compressed)
  let text: Uint8Array
  if (e.method === 0) {
    if (data.length > LIBRARY_MAX_FILE_BYTES) throw new Refuse(TOO_LARGE)
    text = data
  } else text = await inflate(data)
  // A root SKILL.md has no folder to name the skill: use the archive's own name.
  const segments = safePath(e.name)
  const path = segments.length > 1 ? segments.join('/') : `${file.name.replace(/\.skill$/i, '')}/SKILL.md`
  return { path, text: new TextDecoder().decode(text) }
}

export async function readSkillArchive(file: File): Promise<ArchiveRead> {
  try {
    return { ok: true, file: await read(file) }
  } catch (err) {
    return { ok: false, reason: err instanceof Refuse ? err.message : INVALID }
  }
}

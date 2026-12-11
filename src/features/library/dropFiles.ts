/**
 * Reads dropped files and folders in the browser (design: library-manual-list, "Reading dropped files").
 * Nothing is uploaded and nothing is run: files are read as text, under the caps below.
 */
import { LIBRARY_MAX_DROP_ENTRIES, LIBRARY_MAX_FILE_BYTES } from '@shared/library'
import type { VFile } from '@shared/libraryFiles'
import { readSkillArchive } from './skillArchive'

export type Refused = { name: string; reason: string }
/**
 * `files` = read (path relative to the drop, `/`-separated, with the dropped folder's own name first);
 * `skipped` = paths the caller did not want, never read; `refused` = too large; `note` = a cap was hit.
 */
export type DropRead = { files: VFile[]; skipped: string[]; refused: Refused[]; note: string | null }
export type Wanted = (path: string) => boolean

export const TOO_LARGE = `File too large (max ${LIBRARY_MAX_FILE_BYTES / 1024} KB)`
const CAP_NOTE = `Only the first ${LIBRARY_MAX_DROP_ENTRIES} entries were read`
/** Folders below the dropped root that are still walked (the root is depth 0). */
const MAX_DEPTH = 3

/** `node_modules`, `.git` and every dot-folder except `.claude-plugin` are never walked. */
const skipDir = (name: string) => name === 'node_modules' || (name.startsWith('.') && name !== '.claude-plugin')

const everything: Wanted = () => true

class Collector {
  readonly out: DropRead = { files: [], skipped: [], refused: [], note: null }
  private seen = 0

  /** Counts one entry; false once the cap is hit (and the note is set). */
  take(): boolean {
    if (this.seen >= LIBRARY_MAX_DROP_ENTRIES) {
      this.out.note = CAP_NOTE
      return false
    }
    this.seen += 1
    return true
  }

  async add(path: string, file: File, wanted: Wanted): Promise<void> {
    if (!wanted(path)) {
      this.out.skipped.push(path)
      return
    }
    if (/\.skill$/i.test(path)) {
      const r = await readSkillArchive(file)
      if (r.ok) this.out.files.push(r.file)
      else this.out.refused.push({ name: path.split('/').pop() ?? path, reason: r.reason })
      return
    }
    if (file.size > LIBRARY_MAX_FILE_BYTES) {
      this.out.refused.push({ name: path.split('/').pop() ?? path, reason: TOO_LARGE })
      return
    }
    this.out.files.push({ path, text: await readText(file) })
  }
}

async function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result ?? ''))
    r.onerror = () => reject(r.error)
    r.readAsText(file)
  })
}

const fileOf = (e: FileSystemFileEntry) => new Promise<File>((ok, fail) => e.file(ok, fail))

/** `readEntries` returns batches: call it until it returns `[]`. */
async function childrenOf(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader()
  const all: FileSystemEntry[] = []
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail))
    if (batch.length === 0) return all
    all.push(...batch)
  }
}

async function walk(entry: FileSystemEntry, depth: number, c: Collector, wanted: Wanted): Promise<void> {
  if (!c.take()) return
  const path = entry.fullPath.replace(/^\/+/, '')
  if (entry.isFile) {
    await c.add(path, await fileOf(entry as FileSystemFileEntry), wanted)
    return
  }
  if (!entry.isDirectory || depth > MAX_DEPTH) return
  for (const child of await childrenOf(entry as FileSystemDirectoryEntry)) {
    if (child.isDirectory && skipDir(child.name)) continue
    await walk(child, depth + 1, c, wanted)
  }
}

/**
 * Files or folders from a drop event (`DataTransferItem.webkitGetAsEntry`; `getAsFile` where it is missing).
 * The entries are taken before the first await: the browser empties the list once the event handler returns.
 */
export async function readDropped(items: ArrayLike<DataTransferItem>, wanted: Wanted = everything): Promise<DropRead> {
  const entries: FileSystemEntry[] = []
  const plain: File[] = []
  for (const item of Array.from(items)) {
    if (item.kind !== 'file') continue
    const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null
    if (entry) entries.push(entry)
    else {
      const f = item.getAsFile?.()
      if (f) plain.push(f)
    }
  }
  const c = new Collector()
  for (const entry of entries) await walk(entry, 0, c, wanted)
  for (const f of plain) if (c.take()) await c.add(f.name, f, wanted)
  return c.out
}

/**
 * Files from `<input type=file multiple>` or the folder picker (`webkitdirectory`): `webkitRelativePath`
 * when set, else the file name. Same caps and skips as a drop.
 */
export async function readPicked(files: ArrayLike<File>, wanted: Wanted = everything): Promise<DropRead> {
  const c = new Collector()
  for (const f of Array.from(files)) {
    const path = f.webkitRelativePath || f.name
    const folders = path.split('/').slice(0, -1)
    // The root folder is depth 0; its files sit one level lower than a folder at the same depth.
    if (folders.length > MAX_DEPTH + 1) continue
    if (folders.some((s, i) => i > 0 && skipDir(s))) continue
    if (!c.take()) break
    await c.add(path, f, wanted)
  }
  return c.out
}

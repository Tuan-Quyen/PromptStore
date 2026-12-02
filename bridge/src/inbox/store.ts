import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { INBOX_MAX_PENDING, InboxDraft, type InboxDraftInput } from '@shared/inbox'

/** Default folder, relative to the bridge's cwd (the repo root under `npm run dev`); git-ignored. */
export const DEFAULT_INBOX_DIR = '.data/inbox'

export class InboxFullError extends Error {
  constructor() {
    super('The inbox is full')
    this.name = 'InboxFullError'
  }
}

export type InboxStore = {
  list: () => Promise<InboxDraft[]>
  add: (drafts: Array<InboxDraftInput & { source: InboxDraft['source']; intent?: string }>) => Promise<InboxDraft[]>
  /** false when no draft has this id. */
  remove: (id: string) => Promise<boolean>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * One JSON file per draft (`<uuid>.json`): no shared index to corrupt, survives bridge restarts (tsx watch).
 * Ids are generated here and checked against UUID before they touch a path, so no traversal is possible.
 */
export function createInboxStore(
  dir: string = DEFAULT_INBOX_DIR,
  { now = () => new Date(), maxPending = INBOX_MAX_PENDING }: { now?: () => Date; maxPending?: number } = {},
): InboxStore {
  const fileOf = (id: string) => join(dir, `${id}.json`)

  async function ids(): Promise<string[]> {
    try {
      return (await readdir(dir)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((id) => UUID.test(id))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err
    }
  }

  return {
    async list() {
      const drafts: InboxDraft[] = []
      for (const id of await ids()) {
        try {
          const parsed = InboxDraft.safeParse(JSON.parse(await readFile(fileOf(id), 'utf8')))
          if (parsed.success && parsed.data.id === id) drafts.push(parsed.data)
        } catch {
          // A file removed between readdir and read, or a broken file: skip it.
        }
      }
      return drafts.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title))
    },

    async add(inputs) {
      if ((await ids()).length + inputs.length > maxPending) throw new InboxFullError()
      await mkdir(dir, { recursive: true })
      const createdAt = now().toISOString()
      const saved: InboxDraft[] = []
      for (const input of inputs) {
        const draft = InboxDraft.parse({ ...input, id: randomUUID(), createdAt })
        // Write then rename: a reader never sees a half-written file.
        const tmp = join(dir, `${draft.id}.tmp`)
        await writeFile(tmp, JSON.stringify(draft, null, 2), 'utf8')
        await rename(tmp, fileOf(draft.id))
        saved.push(draft)
      }
      return saved
    },

    async remove(id) {
      if (!UUID.test(id)) return false
      try {
        await rm(fileOf(id))
        return true
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false
        throw err
      }
    },
  }
}

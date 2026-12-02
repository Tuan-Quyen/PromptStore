/** Default wait for a canceled run to settle before the entry is dropped anyway (D5). */
export const SETTLE_TIMEOUT_MS = 5_000

export type RunRegistration = {
  controller: AbortController
  /** Drops the entry and resolves `settled`. Idempotent; call it in `finally`, also on throw. */
  release: () => void
}

type Entry = { controller: AbortController; settled: Promise<void>; release: () => void }

export type RunRegistry = {
  /** One active run per session: returns null when `sessionId` is already running (PROM-E15). */
  register: (sessionId: string) => RunRegistration | null
  /**
   * Aborts the run of `sessionId`, waits until it has settled (child closed and entry released, at most
   * `settleTimeoutMs`), then makes sure the entry is gone. false when nothing was running (D5).
   */
  cancel: (sessionId: string) => Promise<boolean>
}

export function createRunRegistry(opts: { settleTimeoutMs?: number } = {}): RunRegistry {
  const settleTimeoutMs = opts.settleTimeoutMs ?? SETTLE_TIMEOUT_MS
  const entries = new Map<string, Entry>()

  return {
    register(sessionId) {
      if (entries.has(sessionId)) return null
      const controller = new AbortController()
      let resolveSettled!: () => void
      const settled = new Promise<void>((resolve) => (resolveSettled = resolve))
      const entry: Entry = {
        controller,
        settled,
        release: () => {
          // A later run may own the key after a forced drop: only delete our own entry.
          if (entries.get(sessionId) === entry) entries.delete(sessionId)
          resolveSettled()
        },
      }
      entries.set(sessionId, entry)
      return { controller, release: entry.release }
    },

    async cancel(sessionId) {
      const entry = entries.get(sessionId)
      if (!entry) return false
      entry.controller.abort()
      let timer: NodeJS.Timeout | undefined
      const giveUp = new Promise<void>((resolve) => (timer = setTimeout(resolve, settleTimeoutMs)))
      await Promise.race([entry.settled, giveUp])
      clearTimeout(timer)
      entry.release()
      return true
    },
  }
}

import type { LibraryItemInput } from '@shared/library'

/** Stable text of a catalog: equal Libraries give equal digests. */
export function digestOf(items: readonly LibraryItemInput[]): string {
  return JSON.stringify(items.map(({ type, plugin, name, description, argument_hint }) => [type, plugin, name, description, argument_hint ?? null]))
}

/**
 * What the Claude session of one generator session was last told about the Library (in memory, per page mount).
 * A resumed Claude session already holds the Library of the turn that sent it, so a later turn repeats it only
 * when there is no Claude session to resume, nothing was sent in this one, or the Library changed since.
 */
export function createLibraryDigest() {
  const sent = new Map<string, { claudeSessionId: string; digest: string }>()
  return {
    /** True when the turn must carry the Library. */
    needsLibrary(sessionId: string, claudeSessionId: string | null, items: readonly LibraryItemInput[]): boolean {
      if (claudeSessionId === null) return true
      const last = sent.get(sessionId)
      return !last || last.claudeSessionId !== claudeSessionId || last.digest !== digestOf(items)
    },
    /** Call after the turn was accepted: the Claude session `claudeSessionId` now holds `items`. */
    markSent(sessionId: string, claudeSessionId: string, items: readonly LibraryItemInput[]) {
      sent.set(sessionId, { claudeSessionId, digest: digestOf(items) })
    },
    /** Call when the turn was accepted without the Library: the session still holds the last one sent. */
    forget(sessionId: string) {
      sent.delete(sessionId)
    },
  }
}

export type LibraryDigest = ReturnType<typeof createLibraryDigest>

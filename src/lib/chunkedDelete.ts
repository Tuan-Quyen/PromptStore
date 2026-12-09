/** Ids per request: `.in('id', …)` puts them in the URL (limit unverified), so a big selection is split. */
export const DELETE_CHUNK = 100

/** `deleted` = ids confirmed removed or already gone; `failed` = every other requested id (errored chunk, a row RLS kept, an unverifiable one). */
export type DeleteManyResult = { deleted: string[]; failed: string[] }

/** What one chunk's `delete().in('id', chunk).select('id')` resolves with. */
type ChunkResponse = PromiseLike<{ data: { id: string }[] | null; error: unknown }>

/** What `select('id').in('id', missing)` resolves with: the ids that still exist. */
type CheckResponse = PromiseLike<{ data: { id: string }[] | null; error: unknown }>

/**
 * Deletes `ids` in chunks of `DELETE_CHUNK`, one request each, in order. A chunk that errors puts its ids in `failed`
 * and the next chunk still runs. An id the delete did not return is either gone already or kept by RLS (0 rows
 * affected, no error), and the delete cannot tell which: `check` looks the missing ids up once per chunk. Still
 * present = `failed`; absent = `deleted` (already gone, the state the caller wanted); a failing check = `failed`
 * (UISET F13).
 */
export async function deleteInChunks(
  ids: string[],
  run: (chunk: string[]) => ChunkResponse,
  check: (missing: string[]) => CheckResponse,
): Promise<DeleteManyResult> {
  const result: DeleteManyResult = { deleted: [], failed: [] }
  for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
    const chunk = ids.slice(i, i + DELETE_CHUNK)
    const { data, error } = await run(chunk)
    if (error) {
      result.failed.push(...chunk)
      continue
    }
    const returned = new Set((data ?? []).map((r) => r.id))
    const missing = chunk.filter((id) => !returned.has(id))
    const kept = new Set<string>()
    let verified = true
    if (missing.length > 0) {
      const found = await check(missing).then(
        (r) => r,
        () => ({ data: null, error: true }),
      )
      if (found.error) verified = false
      else for (const r of found.data ?? []) kept.add(r.id)
    }
    for (const id of chunk) {
      const gone = returned.has(id) || (verified && !kept.has(id))
      ;(gone ? result.deleted : result.failed).push(id)
    }
  }
  return result
}

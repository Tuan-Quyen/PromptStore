/**
 * Turns the user's search text into the inside of a PostgREST `or(...)`: the title or the content holds that exact
 * text, any case (PROM-AC17, E9). Each column is matched on its own, so a phrase cannot span the two.
 * `imatch` is Postgres `~*`, a regex: every metacharacter gets a backslash. Unlike like/ilike, PostgREST does not
 * rewrite `*` in it. The regex is then double-quoted for the or() list, where `\` and `"` take one more backslash, so
 * `,` `.` `(` `)` in it are not read as list syntax.
 */
export function toSearchFilter(q: string): string {
  const regex = q.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
  const value = `"${regex.replace(/[\\"]/g, '\\$&')}"`
  return `title.imatch.${value},content.imatch.${value}`
}

/**
 * Turns the user's search text into an ILIKE pattern that matches it literally anywhere (PROM-E9).
 * The backslash, `%` and `_` are LIKE metacharacters, so each gets a leading backslash (the default LIKE escape);
 * one pass over all three means the escapes added for `%` and `_` are not escaped again.
 * PostgREST rewrites every `*` in a like/ilike value to `%` before the query runs and has no escape for it, so a typed
 * `*` is sent as `_` (one-character wildcard): it still matches a literal asterisk, and can also match another character.
 * Commas, parentheses and quotes need no handling: the pattern is the value of one filter, never part of an
 * `or(...)` list.
 */
export function toIlike(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`).replaceAll('*', '_')}%`
}

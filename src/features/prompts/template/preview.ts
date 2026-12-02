import { renderTemplate, unfilledVariables } from './template'

/** "1 variable not filled: name" / "2 variables not filled: a, b" (PROM-AC25). */
export const unfilledMessage = (names: string[]) =>
  `${names.length} ${names.length === 1 ? 'variable' : 'variables'} not filled: ${names.join(', ')}`

const SENTINEL_OPEN = '\uE000'
const SENTINEL_CLOSE = '\uE001'

export type PreviewSegment = { text: string; unfilled: boolean }

/**
 * Preview text split into plain and unfilled-placeholder parts. `renderTemplate` leaves an unfilled placeholder as its
 * source text, which cannot be told from a typed value equal to it (E4), so unfilled names are rendered as sentinels
 * here and shown canonically as `{{name}}`.
 */
export function toSegments(content: string, values: Record<string, string>): PreviewSegment[] {
  const marked: Record<string, string> = {}
  for (const [name, value] of Object.entries(values)) {
    marked[name] = value.replaceAll(SENTINEL_OPEN, '').replaceAll(SENTINEL_CLOSE, '')
  }
  for (const name of unfilledVariables(content, values)) marked[name] = `${SENTINEL_OPEN}${name}${SENTINEL_CLOSE}`
  // split with one capture group alternates: text, name, text, name, ...
  const parts = renderTemplate(content, marked).split(new RegExp(`${SENTINEL_OPEN}([^${SENTINEL_CLOSE}]*)${SENTINEL_CLOSE}`))
  return parts
    .map((part, i) => (i % 2 === 1 ? { text: `{{${part}}}`, unfilled: true } : { text: part, unfilled: false }))
    .filter((s) => s.text !== '')
}

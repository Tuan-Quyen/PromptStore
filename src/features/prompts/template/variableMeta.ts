// Hint and Example per template variable, stored in `prompts.variables` (ADR-0008). The DB only checks that the value
// is a jsonb object; the inner shape is owned here, so every read tolerates bad data (PTE-E9).
// The form holds the metadata as an entry array, never an object keyed by name: `__proto__` and `constructor` are
// valid variable names. Object <-> array only at the api boundary (readVariableMeta / toStoredVariables).
import { isValidName, parseTemplate } from './template'

export type VariableMeta = { hint: string; example: string }
export type VariableMetaEntry = VariableMeta & { name: string }

export const VARIABLE_META_MAX = 200

const EMPTY: VariableMeta = { hint: '', example: '' }

/** Line breaks (one or more, any style) become one space (PTE-E10). */
export function collapseLineBreaks(text: string): string {
  return text.replace(/[\r\n]+/g, ' ')
}

const isEmpty = (meta: VariableMeta) => meta.hint === '' && meta.example === ''

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Entries from a stored `variables` value. Anything unusable is dropped, never thrown (PTE-E9). Sorted by name. */
export function readVariableMeta(raw: unknown): VariableMetaEntry[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return []
  const entries: VariableMetaEntry[] = []
  for (const [name, value] of Object.entries(raw)) {
    if (!isValidName(name) || typeof value !== 'object' || value === null || Array.isArray(value)) continue
    const record = value as Record<string, unknown>
    const entry = { name, hint: text(record.hint), example: text(record.example) }
    if (!isEmpty(entry)) entries.push(entry)
  }
  return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/**
 * What a save stores: only names still in `content` (PTE-E2, E15), line breaks collapsed and trimmed (E10), entries
 * with an empty Hint and Example left out. Nothing left = `{}` (PTE-AC24). `Object.fromEntries` defines own data
 * properties, so a `__proto__` name stays a plain key.
 */
export function toStoredVariables(entries: readonly VariableMetaEntry[], content: string): Record<string, VariableMeta> {
  const inContent = new Set(parseTemplate(content).map((v) => v.name))
  const kept: Array<[string, VariableMeta]> = []
  for (const entry of entries) {
    if (!inContent.has(entry.name)) continue
    const meta = { hint: collapseLineBreaks(entry.hint).trim(), example: collapseLineBreaks(entry.example).trim() }
    if (!isEmpty(meta)) kept.push([entry.name, meta])
  }
  return Object.fromEntries(kept)
}

/** Entries with `name` updated or appended; an entry whose fields both end up empty is removed (typing then clearing is not dirty). */
export function setVariableMeta(
  entries: readonly VariableMetaEntry[],
  name: string,
  patch: Partial<VariableMeta>,
): VariableMetaEntry[] {
  const current = metaFor(entries, name)
  const next = { hint: patch.hint ?? current.hint, example: patch.example ?? current.example }
  const rest = entries.filter((e) => e.name !== name)
  if (isEmpty(next)) return rest
  const at = entries.findIndex((e) => e.name === name)
  const entry = { name, ...next }
  return at === -1 ? [...rest, entry] : [...rest.slice(0, at), entry, ...rest.slice(at)]
}

/** Hint and Example of `name`; both '' when it has none. */
export function metaFor(entries: readonly VariableMetaEntry[], name: string): VariableMeta {
  const found = entries.find((e) => e.name === name)
  return found ? { hint: found.hint, example: found.example } : { ...EMPTY }
}

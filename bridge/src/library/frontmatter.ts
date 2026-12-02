/**
 * Minimal frontmatter reader for command and SKILL.md files: only the top-level `name` and
 * `description` keys. No YAML dependency, so no tags or anchors are ever interpreted (design: library-catalog).
 * Supported values: plain, 'single' and "double" quoted, block scalars (`|`, `>`, with `-`/`+`), and
 * indented continuation lines of a plain or quoted scalar. Anything else yields no value for that key.
 */
export type Frontmatter = { name?: string; description?: string }

const KEY_LINE = /^([A-Za-z_][A-Za-z0-9_-]*)[ \t]*:(?:[ \t]+(.*)|[ \t]*)$/
const BLOCK_HEADER = /^([|>])[+-]?[0-9]?[+-]?[ \t]*(?:#.*)?$/

function isIndented(line: string): boolean {
  return /^[ \t]+\S/.test(line) || /^[ \t]*$/.test(line)
}

function unquoteDouble(s: string): string {
  return s.replace(/\\(["\\/nt]|u[0-9a-fA-F]{4})/g, (_m, c: string) => {
    if (c === 'n') return '\n'
    if (c === 't') return '\t'
    if (c.startsWith('u')) return String.fromCharCode(parseInt(c.slice(1), 16))
    return c
  })
}

/** Value of one key: `first` is the text after `key:`, `rest` the following indented lines. */
function scalar(first: string, rest: string[]): string {
  const head = first.trim()
  const block = BLOCK_HEADER.exec(head)
  if (block) {
    const indent = rest.find((l) => l.trim() !== '')?.match(/^[ \t]*/)?.[0].length ?? 0
    const lines = rest.map((l) => l.slice(Math.min(indent, l.length - l.trimStart().length)))
    const text = block[1] === '|' ? lines.join('\n') : foldLines(lines)
    return text.trim()
  }
  const joined = [head, ...rest.map((l) => l.trim())].join(' ').trim()
  if (head.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)*)"/.exec(joined)
    return m?.[1] !== undefined ? unquoteDouble(m[1]) : ''
  }
  if (head.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'/.exec(joined)
    return m?.[1] !== undefined ? m[1].replace(/''/g, "'") : ''
  }
  if (head.startsWith('#')) return ''
  // Plain scalar: a ` #` starts a comment.
  return joined.replace(/\s+#.*$/, '').trim()
}

/** Folded block scalar: single newlines become spaces, blank lines stay as line breaks. */
function foldLines(lines: string[]): string {
  let out = ''
  let pendingBreaks = 0
  for (const line of lines) {
    if (line.trim() === '') {
      pendingBreaks++
      continue
    }
    if (out) out += pendingBreaks > 0 ? '\n'.repeat(pendingBreaks) : ' '
    pendingBreaks = 0
    out += line.trim()
  }
  return out
}

export function parseFrontmatter(text: string): Frontmatter {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
  if (lines[0]?.trimEnd() !== '---') return {}
  const end = lines.findIndex((l, i) => i > 0 && (l.trimEnd() === '---' || l.trimEnd() === '...'))
  if (end === -1) return {}

  const out: Frontmatter = {}
  for (let i = 1; i < end; i++) {
    const line = lines[i] ?? ''
    const m = KEY_LINE.exec(line)
    if (!m) continue
    const rest: string[] = []
    while (i + 1 < end && isIndented(lines[i + 1] ?? '')) rest.push(lines[++i] ?? '')
    const key = m[1]
    if (key !== 'name' && key !== 'description') continue
    if (out[key] !== undefined) continue
    const value = scalar(m[2] ?? '', rest)
    if (value !== '') out[key] = value
  }
  return out
}

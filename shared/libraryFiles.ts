/**
 * File parsers and item builders shared by the browser (dropped files, GitHub) and the bridge scanner
 * (design: library-manual-list). Pure: no node: imports, so the same code runs in both builds.
 * Nothing here ever copies a command, args, env, url or headers out of an `.mcp.json` (AC37).
 */
import {
  LIBRARY_MAX_ARGUMENT_HINT,
  LIBRARY_MAX_DESCRIPTION,
  LIBRARY_NAME,
  LibraryItemDraft,
  type Transport,
} from './library'

/**
 * Minimal frontmatter reader for command and SKILL.md files: only the top-level `name`,
 * `description` and `argument-hint` keys. No YAML dependency, so no tags or anchors are ever interpreted.
 * Supported values: plain, 'single' and "double" quoted, block scalars (`|`, `>`, with `-`/`+`), and
 * indented continuation lines of a plain or quoted scalar. Anything else yields no value for that key.
 * `broken: true` = the block never closes or a quoted value never ends.
 */
export type Frontmatter = { name?: string; description?: string; 'argument-hint'?: string; broken?: true }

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

/** Value of one key (`null` = a quoted value that never ends): `first` is the text after `key:`, `rest` the indented lines. */
function scalar(first: string, rest: string[]): string | null {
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
    return m?.[1] !== undefined ? unquoteDouble(m[1]) : null
  }
  if (head.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'/.exec(joined)
    return m?.[1] !== undefined ? m[1].replace(/''/g, "'") : null
  }
  if (head.startsWith('#')) return ''
  // Plain scalar: a ` #` starts a comment.
  return stripComment(joined).trim()
}

/** Cuts at the first `#` that follows whitespace. A linear scan: a regex here is quadratic on long space runs. */
function stripComment(s: string): string {
  for (let i = s.indexOf('#'); i !== -1; i = s.indexOf('#', i + 1)) {
    if (i > 0 && /\s/.test(s.charAt(i - 1))) return s.slice(0, i)
  }
  return s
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
  if (end === -1) return { broken: true }

  const out: Frontmatter = {}
  for (let i = 1; i < end; i++) {
    const line = lines[i] ?? ''
    const m = KEY_LINE.exec(line)
    if (!m) continue
    const rest: string[] = []
    while (i + 1 < end && isIndented(lines[i + 1] ?? '')) rest.push(lines[++i] ?? '')
    const key = m[1]
    if (key !== 'name' && key !== 'description' && key !== 'argument-hint') continue
    if (out[key] !== undefined) continue
    const value = scalar(m[2] ?? '', rest)
    if (value === null) out.broken = true
    else if (value !== '') out[key] = value
  }
  return out
}

export type Description = { text: string | null; cut: boolean }

/**
 * Format characters (\p{Cf}: zero-width, bidi marks and controls, soft hyphen, U+061C, U+180E, invisible operators,
 * interlinear annotation, tag characters ...), variation selectors, tag block U+E0000-E007F, the Hangul fillers
 * and U+034F: all render as nothing and can hide text from a reader.
 */
const INVISIBLE = /[\p{Cf}\p{Variation_Selector}\u{E0000}-\u{E007F}\u115F\u1160\u3164\uFFA0]|\u034F/u

function cleanText(value: unknown, max: number): Description {
  if (typeof value !== 'string') return { text: null, cut: false }
  let s = ''
  for (const ch of value) {
    const c = ch.charCodeAt(0)
    if (INVISIBLE.test(ch)) continue
    if (c === 9 || c === 10 || (c >= 32 && c !== 127 && !(c >= 128 && c < 160))) s += ch
    else if (c === 13) s += '\n'
  }
  s = s.trim()
  if (s === '') return { text: null, cut: false }
  if (s.length <= max) return { text: s, cut: false }
  let head = s.slice(0, max - 1)
  const last = head.charCodeAt(head.length - 1)
  if (last >= 0xd800 && last <= 0xdbff) head = head.slice(0, -1)
  return { text: `${head.trimEnd()}…`, cut: true }
}

/**
 * Trim, drop control characters and invisible Unicode (format characters, variation selectors, Hangul fillers; newline and tab stay),
 * cut to `LIBRARY_MAX_DESCRIPTION` with a closing "…" without splitting a surrogate pair; empty -> null.
 * Exported so the bridge can clean text stored before this existed.
 */
export function cleanDescription(value: unknown): Description {
  return cleanText(value, LIBRARY_MAX_DESCRIPTION)
}

/** Same cleaning as `cleanDescription`, cut to `LIBRARY_MAX_ARGUMENT_HINT`; empty or not a string -> null. */
export function cleanArgumentHint(value: unknown): string | null {
  return cleanText(value, LIBRARY_MAX_ARGUMENT_HINT).text
}

type Obj = Record<string, unknown>

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** `type` when it is a known transport; else `command` -> stdio; else `url` -> http; else null. The values are never kept. */
export function transportOf(config: Obj): Transport | null {
  const t = config['type']
  if (t === 'http' || t === 'sse' || t === 'stdio') return t
  if (config['command'] !== undefined && config['command'] !== null) return 'stdio'
  if (config['url'] !== undefined && config['url'] !== null) return 'http'
  return null
}

const LABEL_MAX = 128

/** A label of an invalid row from third-party text: cut to 128 characters with a closing "…". */
export function cutLabel(label: string): string {
  if (label.length <= LABEL_MAX) return label
  let head = label.slice(0, LABEL_MAX - 1)
  const last = head.charCodeAt(head.length - 1)
  if (last >= 0xd800 && last <= 0xdbff) head = head.slice(0, -1)
  return `${head}…`
}

const nonEmpty = (v: unknown): boolean => typeof v === 'string' && v !== ''

/** A top-level entry counts as a server only with a `command`, a `url` or a known `type`. */
function isServer(v: unknown): v is Obj {
  return isObj(v) && (nonEmpty(v['command']) || nonEmpty(v['url']) || v['type'] === 'http' || v['type'] === 'sse' || v['type'] === 'stdio')
}

/** The `mcpServers` map, else the top-level entries that look like servers, else null (E8). */
export function serversOf(json: unknown): Obj | null {
  if (!isObj(json)) return null
  if (isObj(json['mcpServers'])) return json['mcpServers']
  const servers = Object.entries(json).filter(([, v]) => isServer(v))
  return servers.length > 0 ? Object.fromEntries(servers) : null
}

/** A file read in the browser or on disk. `path` is relative to the dropped or scanned root, `/`-separated. */
export type VFile = { path: string; text: string }
/** A plugin folder: its name and the files under it (paths relative to the plugin root). */
export type PluginSource = { name: string; files: VFile[] }

/** A built item, or the reason it cannot be added (`name` labels the invalid row). `note` = a preview note. */
export type Built =
  | { ok: true; item: LibraryItemDraft; note: string | null }
  | { ok: false; name: string; reason: string }

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const CUT_NOTE = `Description cut to ${LIBRARY_MAX_DESCRIPTION} characters`

function built(item: unknown, label: string, note: string | null = null): Built {
  if (!LIBRARY_NAME.test(label)) return { ok: false, name: cutLabel(label), reason: "Name isn't valid" }
  const parsed = LibraryItemDraft.safeParse(item)
  if (parsed.success) return { ok: true, item: parsed.data, note }
  const issue = parsed.error.issues[0]?.path[0]
  const reason = issue === 'plugin' ? 'A command belongs to a plugin' : "Name isn't valid"
  return { ok: false, name: cutLabel(label), reason }
}

const base = (path: string) => path.split('/').pop() ?? path

/** Skill name: frontmatter `name`, else the folder of a `SKILL.md`, else the file name without `.md` (AC26, AC28). */
export function skillItem(file: VFile, plugin: string): Built {
  const segments = file.path.split('/')
  const fileName = base(file.path)
  const fm = parseFrontmatter(file.text)
  const isSkillFile = fileName.toLowerCase() === 'skill.md'
  const fallback = isSkillFile ? segments[segments.length - 2] : fileName.replace(/\.md$/i, '')
  const name = fm.name ?? fallback
  if (fm.broken) return { ok: false, name: cutLabel(name ?? fileName), reason: "Can't read the frontmatter" }
  if (name === undefined || name === '') {
    return { ok: false, name: cutLabel(fileName), reason: 'Needs a name: add `name:` to the frontmatter' }
  }
  const d = cleanDescription(fm.description)
  return built(
    { type: 'skill', plugin, name, description: d.text, argument_hint: cleanArgumentHint(fm['argument-hint']), transport: null },
    name,
    d.cut ? CUT_NOTE : null,
  )
}

/** Command name = file name without `.md`; a command needs a plugin. */
export function commandItem(file: VFile, plugin: string): Built {
  const name = base(file.path).replace(/\.md$/i, '')
  const fm = parseFrontmatter(file.text)
  if (fm.broken) return { ok: false, name: cutLabel(name), reason: "Can't read the frontmatter" }
  const d = cleanDescription(fm.description)
  return built(
    { type: 'command', plugin, name, description: d.text, argument_hint: cleanArgumentHint(fm['argument-hint']), transport: null },
    name,
    d.cut ? CUT_NOTE : null,
  )
}

/** Servers of a parsed `.mcp.json`: name + transport only, description null. `null` = not an `.mcp.json` file. */
export function mcpItems(json: unknown, plugin: string): Built[] | null {
  const servers = serversOf(json)
  if (servers === null) return null
  return Object.keys(servers)
    .sort(cmp)
    .flatMap((name) => {
      const config = servers[name]
      if (!isObj(config)) return []
      return [built({ type: 'mcp', plugin, name, description: null, transport: transportOf(config) }, name)]
    })
}

/** Commands (`commands/*.md`), skills (`skills/<dir>/SKILL.md`) and servers (`.mcp.json`) of one plugin folder. */
export function pluginItems(src: PluginSource): Built[] {
  const files = [...src.files].sort((a, b) => cmp(a.path, b.path))
  const out: Built[] = []
  for (const f of files) if (/^commands\/[^/]+\.md$/i.test(f.path)) out.push(commandItem(f, src.name))
  for (const f of files) if (/^skills\/[^/]+\/SKILL\.md$/i.test(f.path)) out.push(skillItem(f, src.name))
  const mcp = files.find((f) => f.path === '.mcp.json')
  if (mcp) {
    let json: unknown
    try {
      json = JSON.parse(mcp.text)
    } catch {
      json = undefined
    }
    const servers = mcpItems(json, src.name)
    if (servers === null) out.push({ ok: false, name: '.mcp.json', reason: 'Not an .mcp.json file' })
    else out.push(...servers)
  }
  return out
}

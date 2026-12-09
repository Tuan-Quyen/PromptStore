/**
 * Builds the candidates of "Add item" from dropped files (design: library-manual-list, T15): per chosen type,
 * the files are read by `dropFiles.ts` and turned into items by the shared builders. Output = `Built[]` for
 * `classify(candidates, rows)`. Nothing is run; an `.mcp.json` yields names and transports only and its
 * text never leaves this module (AC37).
 */
import { LIBRARY_NAME } from '@shared/library'
import { mcpItems, pluginItems, skillItem, type Built, type VFile } from '@shared/libraryFiles'
import type { DropRead, Wanted } from './dropFiles'

export type SourceType = 'skill' | 'plugin' | 'mcp'

const NOT_MCP = 'Not an .mcp.json file'
const base = (path: string) => path.split('/').pop() ?? path
const invalid = (name: string, reason: string): Built => ({ ok: false, name, reason })

/** A plugin folder's files that matter: `<folder>/commands/*.md`, `skills/*\/SKILL.md`, `.mcp.json`, `plugin.json`. */
const PLUGIN_FILE = /^[^/]+\/(?:commands\/[^/]+\.md|skills\/[^/]+\/SKILL\.md|\.mcp\.json|\.claude-plugin\/plugin\.json)$/i

const WANTED: Record<SourceType, Wanted> = {
  skill: (p) => /\.md$/i.test(p),
  plugin: (p) => PLUGIN_FILE.test(p),
  mcp: (p) => /\.json$/i.test(p),
}

/** Which files to read for a type; the rest are listed as `skipped`, never read. */
export const wantedFor = (type: SourceType): Wanted => WANTED[type]

function skills(read: DropRead): Built[] {
  // A loose file that is not `.md` is refused; inside a dropped folder, other files are simply not skills.
  const loose = read.skipped.filter((p) => !p.includes('/')).map((p) => invalid(p, 'Only .md files'))
  return [...read.files.map((f) => skillItem(f, '')), ...loose]
}

/** Name from `.claude-plugin/plugin.json` when it parses and is a valid name, else the folder name. */
function pluginName(folder: string, files: VFile[]): string {
  const json = files.find((f) => f.path === '.claude-plugin/plugin.json')
  if (!json) return folder
  try {
    const name = (JSON.parse(json.text) as { name?: unknown } | null)?.name
    return typeof name === 'string' && LIBRARY_NAME.test(name) ? name : folder
  } catch {
    return folder
  }
}

function plugins(read: DropRead): Built[] {
  const byFolder = new Map<string, VFile[]>()
  const loose: string[] = []
  for (const f of read.files) {
    const at = f.path.indexOf('/')
    if (at === -1) loose.push(f.path)
    else byFolder.set(f.path.slice(0, at), [...(byFolder.get(f.path.slice(0, at)) ?? []), { path: f.path.slice(at + 1), text: f.text }])
  }
  // Folders that held nothing wanted still deserve their "Nothing to add" row.
  for (const p of read.skipped) {
    const at = p.indexOf('/')
    if (at === -1) loose.push(p)
    else if (!byFolder.has(p.slice(0, at))) byFolder.set(p.slice(0, at), [])
  }
  const out: Built[] = loose.map((p) => invalid(p, 'Drop a plugin folder'))
  for (const [folder, files] of byFolder) {
    const items = pluginItems({ name: pluginName(folder, files), files })
    out.push(...(items.length > 0 ? items : [invalid(folder, 'Nothing to add in this folder')]))
  }
  return out
}

function mcp(read: DropRead): Built[] {
  const files = read.files.filter((f) => /\.json$/i.test(f.path))
  const named = files.filter((f) => base(f.path) === '.mcp.json')
  const pick = named.length === 1 ? named : files
  if (pick.length === 0) {
    const first = read.skipped[0]
    return first === undefined ? [] : [invalid(base(first), NOT_MCP)]
  }
  const only = pick[0]
  if (pick.length !== 1 || only === undefined) return [invalid(base(pick[0]?.path ?? ''), 'Drop one .mcp.json file')]
  let json: unknown
  try {
    json = JSON.parse(only.text)
  } catch {
    json = undefined
  }
  return mcpItems(json, '') ?? [invalid(base(only.path), NOT_MCP)]
}

/** Candidates from files already read: items and invalid rows (too large, wrong kind, unreadable). */
export function buildCandidates(type: SourceType, read: DropRead): Built[] {
  const refused = read.refused.map((r) => invalid(r.name, r.reason))
  const built = type === 'skill' ? skills(read) : type === 'plugin' ? plugins(read) : mcp(read)
  return [...built, ...refused]
}

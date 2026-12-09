import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import path from 'node:path'
import {
  LIBRARY_MAX_CONFIG_BYTES,
  LIBRARY_MAX_FILE_BYTES,
  LIBRARY_MAX_FILES_READ,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_SKIPPED,
  LIBRARY_NAME,
  ScannedItem,
  type ScanResponse,
  type SkipReason,
  type SkippedEntry,
} from '@shared/library'
import { commandItem, mcpItems, skillItem, type Built } from '@shared/libraryFiles'

/**
 * Read-only scanner of the local Claude Code install, USER scope only (ADR-0006, ADR-0015): plugins installed
 * at user scope (their commands, skills and servers), `~/.claude/skills`, and the top-level `mcpServers` of
 * `~/.claude.json`. It uses only lstat, stat, realpath, readdir and readFile, never follows a link, and builds
 * every item field by field, so a url, command, args, env, headers or file body cannot reach the result (AC14).
 * It does not know what is enabled: the user ticks what to import.
 */
export type ScanOptions = {
  /** Folder that holds `.claude/` and `.claude.json` (os.homedir() in production). */
  claudeHome: string
}

export type ScanOutcome = { found: false } | { found: true; response: ScanResponse }

type Source = SkippedEntry['source']
type Fail = SkipReason | 'budget'
type Read = { ok: true; text: string } | { ok: false; reason: Fail }
type Listing = { ok: true; entries: Dirent[] } | { ok: false; reason: SkipReason }
type Obj = Record<string, unknown>

type Ctx = {
  files: number
  /** The file budget ran out: stop reading and report `truncated`. */
  stop: boolean
  truncated: boolean
  skipped: SkippedEntry[]
  items: ScannedItem[]
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function failFrom(e: unknown): SkipReason {
  const code = isObj(e) ? e['code'] : undefined
  return code === 'ENOENT' || code === 'ENOTDIR' ? 'not_found' : 'unreadable'
}

function inside(root: string, p: string): boolean {
  const rel = path.relative(root, p)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}

const validName = (s: unknown): s is string => typeof s === 'string' && LIBRARY_NAME.test(s)

/** A source we could not read: only the source and the reason are kept, never a path. */
function skip(ctx: Ctx, source: Source, reason: SkipReason): void {
  if (ctx.skipped.length >= LIBRARY_MAX_SKIPPED) {
    ctx.truncated = true
    return
  }
  ctx.skipped.push({ source, reason })
}

/** Skips a failed read unless it was just absent (E4: an absent source is empty) or out of budget. */
function skipFail(ctx: Ctx, source: Source, reason: Fail, absentOk = false): void {
  if (reason === 'budget' || (absentOk && reason === 'not_found')) return
  skip(ctx, source, reason)
}

/** Reads one regular file: not a link, within `maxBytes`, real path inside `rootReal` (when given). */
async function readText(ctx: Ctx, file: string, rootReal: string | null, maxBytes: number): Promise<Read> {
  try {
    const info = await lstat(file)
    if (info.isSymbolicLink()) return { ok: false, reason: 'symlink' }
    if (!info.isFile()) return { ok: false, reason: 'unreadable' }
    if (info.size > maxBytes) return { ok: false, reason: 'too_large' }
    if (rootReal !== null && !inside(rootReal, await realpath(file))) return { ok: false, reason: 'outside_root' }
    if (ctx.stop || ctx.files >= LIBRARY_MAX_FILES_READ) {
      ctx.stop = true
      ctx.truncated = true
      return { ok: false, reason: 'budget' }
    }
    ctx.files++
    return { ok: true, text: await readFile(file, 'utf8') }
  } catch (e) {
    return { ok: false, reason: failFrom(e) }
  }
}

/** Lists a directory that is not a link and whose real path stays inside `rootReal`. */
async function listDir(dir: string, rootReal: string): Promise<Listing> {
  try {
    const info = await lstat(dir)
    if (info.isSymbolicLink()) return { ok: false, reason: 'symlink' }
    if (!info.isDirectory()) return { ok: false, reason: 'unreadable' }
    if (!inside(rootReal, await realpath(dir))) return { ok: false, reason: 'outside_root' }
    const entries = await readdir(dir, { withFileTypes: true })
    return { ok: true, entries: entries.sort((a, b) => cmp(a.name, b.name)) }
  } catch (e) {
    return { ok: false, reason: failFrom(e) }
  }
}

/** The real path of a directory that is not a link and stays inside `rootReal`, or why not. */
async function dirInfo(dir: string, rootReal: string): Promise<{ real: string } | SkipReason> {
  try {
    const info = await lstat(dir)
    if (info.isSymbolicLink()) return 'symlink'
    if (!info.isDirectory()) return 'unreadable'
    const real = await realpath(dir)
    return inside(rootReal, real) ? { real } : 'outside_root'
  } catch (e) {
    return failFrom(e)
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** Keeps a built item that the scan shape accepts; an item that cannot be built is skipped as invalid. */
function add(ctx: Ctx, source: Source, built: Built): void {
  const parsed = built.ok ? ScannedItem.safeParse(built.item) : null
  if (parsed?.success) ctx.items.push(parsed.data)
  else skip(ctx, source, 'invalid')
}

/** Commands, skills and servers of one plugin folder (`dir` is its real path). */
async function loadPluginChildren(ctx: Ctx, plugin: string, dir: string): Promise<void> {
  const source: Source = 'installed_plugins'

  const commands = await listDir(path.join(dir, 'commands'), dir)
  if (!commands.ok) skipFail(ctx, source, commands.reason, true)
  else {
    for (const e of commands.entries) {
      if (ctx.stop) return
      if (!/\.md$/i.test(e.name)) continue
      if (e.isSymbolicLink()) skip(ctx, source, 'symlink')
      else if (e.isFile()) {
        const r = await readText(ctx, path.join(dir, 'commands', e.name), dir, LIBRARY_MAX_FILE_BYTES)
        if (!r.ok) skipFail(ctx, source, r.reason)
        else {
          add(ctx, source, commandItem({ path: e.name, text: r.text }, plugin))
        }
      }
    }
  }

  const skills = await listDir(path.join(dir, 'skills'), dir)
  if (!skills.ok) skipFail(ctx, source, skills.reason, true)
  else {
    for (const e of skills.entries) {
      if (ctx.stop) return
      if (e.isSymbolicLink()) skip(ctx, source, 'symlink')
      else if (e.isDirectory()) {
        const r = await readText(ctx, path.join(dir, 'skills', e.name, 'SKILL.md'), dir, LIBRARY_MAX_FILE_BYTES)
        if (!r.ok) skipFail(ctx, source, r.reason, true)
        else {
          add(ctx, source, skillItem({ path: `${e.name}/SKILL.md`, text: r.text }, plugin))
        }
      }
    }
  }

  const mcp = await readText(ctx, path.join(dir, '.mcp.json'), dir, LIBRARY_MAX_FILE_BYTES)
  if (!mcp.ok) return skipFail(ctx, source, mcp.reason, true)
  const json = parseJson(mcp.text)
  if (!isObj(json)) return skip(ctx, source, 'invalid')
  for (const b of mcpItems(json, plugin) ?? []) add(ctx, source, b)
}

/** The user-scope entry with the newest `lastUpdated`; the array order breaks ties. */
function newestUserEntry(raw: unknown): Obj | undefined {
  const entries = Array.isArray(raw) ? (raw as unknown[]).filter(isObj).filter((e) => e['scope'] === 'user') : []
  const time = (e: Obj) => (typeof e['lastUpdated'] === 'string' ? Date.parse(e['lastUpdated']) : NaN)
  return entries.reduce<Obj | undefined>((best, e) => {
    if (best === undefined) return e
    const [a, b] = [time(e), time(best)]
    return !Number.isNaN(a) && (Number.isNaN(b) || a > b) ? e : best
  }, undefined)
}

async function loadInstalled(ctx: Ctx, claudeDir: string): Promise<void> {
  const source: Source = 'installed_plugins'
  const pluginsDir = path.join(claudeDir, 'plugins')
  const r = await readText(ctx, path.join(pluginsDir, 'installed_plugins.json'), null, LIBRARY_MAX_CONFIG_BYTES)
  if (!r.ok) return skipFail(ctx, source, r.reason, true)
  const json = parseJson(r.text)
  if (!isObj(json)) return skip(ctx, source, 'invalid')
  const plugins = isObj(json['plugins']) ? json['plugins'] : {}
  let pluginsReal: string
  try {
    pluginsReal = await realpath(pluginsDir)
  } catch {
    return skip(ctx, source, 'unreadable')
  }

  // One plugin name is offered once, even when two marketplaces carry it: the first read is kept (E5).
  const done = new Set<string>()
  for (const key of Object.keys(plugins).sort(cmp)) {
    if (ctx.stop) break
    const entry = newestUserEntry(plugins[key])
    if (entry === undefined) continue // project or local scope only: not offered (AC15)
    const at = key.lastIndexOf('@')
    const name = key.slice(0, at)
    const installPath = entry['installPath']
    if (at < 1 || !validName(name) || !validName(key.slice(at + 1)) || typeof installPath !== 'string' || !path.isAbsolute(installPath)) {
      skip(ctx, source, 'invalid')
      continue
    }
    if (done.has(name)) continue
    const info = await dirInfo(installPath, pluginsReal)
    if (typeof info === 'string') {
      skip(ctx, source, info)
      continue
    }
    done.add(name)
    await loadPluginChildren(ctx, name, info.real)
  }
}

/** `~/.claude/skills/<name>/SKILL.md`; `synced/` is not user scope and is not read. */
async function loadSkills(ctx: Ctx, claudeDir: string): Promise<void> {
  const source: Source = 'user_skills'
  const skillsDir = path.join(claudeDir, 'skills')
  let rootReal: string
  try {
    const info = await lstat(skillsDir)
    if (info.isSymbolicLink()) return skip(ctx, source, 'symlink')
    if (!info.isDirectory()) return skip(ctx, source, 'unreadable')
    rootReal = await realpath(skillsDir)
  } catch (e) {
    return skipFail(ctx, source, failFrom(e), true)
  }
  const top = await listDir(skillsDir, rootReal)
  if (!top.ok) return skip(ctx, source, top.reason)
  for (const e of top.entries) {
    if (ctx.stop) return
    if (e.isSymbolicLink()) skip(ctx, source, 'symlink')
    else if (e.isDirectory() && e.name !== 'synced') {
      const r = await readText(ctx, path.join(skillsDir, e.name, 'SKILL.md'), rootReal, LIBRARY_MAX_FILE_BYTES)
      if (!r.ok) skipFail(ctx, source, r.reason, true)
      else {
        add(ctx, source, skillItem({ path: `${e.name}/SKILL.md`, text: r.text }, ''))
      }
    }
  }
}

/** Top-level `mcpServers` of `~/.claude.json`: name and transport only. `projects[*]` is never read. */
async function loadMcp(ctx: Ctx, claudeJson: string): Promise<void> {
  const source: Source = 'claude_json'
  const r = await readText(ctx, claudeJson, null, LIBRARY_MAX_CONFIG_BYTES)
  if (!r.ok) return skipFail(ctx, source, r.reason, true)
  const json = parseJson(r.text)
  if (!isObj(json)) return skip(ctx, source, 'invalid')
  if (isObj(json['mcpServers'])) for (const b of mcpItems({ mcpServers: json['mcpServers'] }, '') ?? []) add(ctx, source, b)
}

export async function scanLibrary(opts: ScanOptions): Promise<ScanOutcome> {
  const claudeDir = path.join(opts.claudeHome, '.claude')
  try {
    if (!(await stat(claudeDir)).isDirectory()) return { found: false }
  } catch {
    return { found: false }
  }

  const ctx: Ctx = { files: 0, stop: false, truncated: false, skipped: [], items: [] }
  await loadInstalled(ctx, claudeDir)
  await loadSkills(ctx, claudeDir)
  await loadMcp(ctx, path.join(opts.claudeHome, '.claude.json'))

  // One row per identity (type + plugin + name), then the cap.
  const seen = new Set<string>()
  const items = ctx.items.filter((i) => {
    const id = `${i.type}\0${i.plugin}\0${i.name}`
    return !seen.has(id) && seen.add(id)
  })
  const truncated = ctx.truncated || items.length > LIBRARY_MAX_ITEMS
  return { found: true, response: { items: items.slice(0, LIBRARY_MAX_ITEMS), skipped: ctx.skipped, truncated } }
}

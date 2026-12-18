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
  type LibraryScan,
  type ScanCommand,
  type ScanConnector as Connector,
  type ScanMcpServer,
  type ScanPlugin,
  type ScanSkill,
  type SkipReason,
  type SkippedEntry,
} from '@shared/library'
import { ScanConnector } from '@shared/libraryScan'
import { cleanDescription, commandItem, skillItem, type Built } from '@shared/libraryFiles'

/**
 * Read-only scanner of Claude Code user scope on this machine (ADR-0022, ADR-0006): `~/.claude/skills`, plugins
 * with a `scope: "user"` install (commands, skills, MCP server names), the top-level `mcpServers` and
 * `claudeAiMcpEverConnected` of `~/.claude.json`. It never reads that file's `projects` section, a project
 * `.mcp.json` or a local or project plugin entry. An MCP server leaves here as its key only: only
 * `Object.keys` of `mcpServers` is taken, never a command, args, url, env or header. It uses only lstat, stat,
 * realpath, readdir and readFile, never follows a link, and builds every field by hand, so a file body cannot
 * reach the result.
 */
export type ScanOptions = {
  /** Folder that holds `.claude/` and `.claude.json` (os.homedir() in production). */
  claudeHome: string
}

export type ScanOutcome = { found: false } | { found: true; response: LibraryScan }

type Source = SkippedEntry['source']
type Fail = SkipReason | 'budget'
type Read = { ok: true; text: string } | { ok: false; reason: Fail }
type Listing = { ok: true; entries: Dirent[] } | { ok: false; reason: SkipReason }
type Obj = Record<string, unknown>

type Ctx = {
  /** `<name>@<marketplace>` keys that `enabledPlugins` switches off. */
  off: Set<string>
  files: number
  /** Entries kept so far, against LIBRARY_MAX_ITEMS. */
  count: number
  /** The file budget ran out: stop reading and report `truncated`. */
  stop: boolean
  truncated: boolean
  skipped: SkippedEntry[]
  skills: ScanSkill[]
  plugins: ScanPlugin[]
  mcpServers: ScanMcpServer[]
  connectors: Connector[]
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

/** Room for one more entry; a full scan is cut and reported `truncated`. */
function take(ctx: Ctx): boolean {
  if (ctx.count >= LIBRARY_MAX_ITEMS) {
    ctx.truncated = true
    return false
  }
  ctx.count++
  return true
}

const byName = (a: { name: string }, b: { name: string }) => cmp(a.name, b.name)

/** Server names of an `mcpServers` object: its keys only, the values are never touched. */
function mcpNames(ctx: Ctx, source: Source, servers: unknown): ScanMcpServer[] {
  const out: ScanMcpServer[] = []
  if (!isObj(servers)) return out
  for (const name of Object.keys(servers).sort(cmp)) {
    if (!validName(name)) skip(ctx, source, 'invalid')
    else if (take(ctx)) out.push({ name })
  }
  return out
}

/** Reads a JSON file inside `root`; `undefined` when absent, unreadable or malformed (skipped with the reason). */
async function readJsonFile(ctx: Ctx, source: Source, file: string, root: string | null, max: number): Promise<unknown> {
  const r = await readText(ctx, file, root, max)
  if (!r.ok) {
    skipFail(ctx, source, r.reason, true)
    return undefined
  }
  const json = parseJson(r.text)
  if (json === undefined) skip(ctx, source, 'invalid')
  return json
}

type Built1 = Extract<Built, { ok: true }>['item']
const keep = (ctx: Ctx, source: Source, built: Built): Built1 | undefined => {
  if (!built.ok) {
    skip(ctx, source, 'invalid')
    return undefined
  }
  return take(ctx) ? built.item : undefined
}

/** Commands and skills of one plugin folder (`dir` is its real path). */
async function loadPluginChildren(ctx: Ctx, plugin: string, dir: string): Promise<{ commands: ScanCommand[]; skills: ScanSkill[] }> {
  const source: Source = 'installed_plugins'
  const commands: ScanCommand[] = []
  const skills: ScanSkill[] = []

  const cmds = await listDir(path.join(dir, 'commands'), dir)
  if (!cmds.ok) skipFail(ctx, source, cmds.reason, true)
  else {
    for (const e of cmds.entries) {
      if (ctx.stop) break
      if (!/\.md$/i.test(e.name)) continue
      if (e.isSymbolicLink()) skip(ctx, source, 'symlink')
      else if (e.isFile()) {
        const r = await readText(ctx, path.join(dir, 'commands', e.name), dir, LIBRARY_MAX_FILE_BYTES)
        if (!r.ok) skipFail(ctx, source, r.reason)
        else {
          const item = keep(ctx, source, commandItem({ path: e.name, text: r.text }, plugin))
          if (item) commands.push({ name: item.name, description: item.description, argument_hint: item.argument_hint ?? null })
        }
      }
    }
  }

  const dirs = await listDir(path.join(dir, 'skills'), dir)
  if (!dirs.ok) skipFail(ctx, source, dirs.reason, true)
  else {
    for (const e of dirs.entries) {
      if (ctx.stop) break
      if (e.isSymbolicLink()) skip(ctx, source, 'symlink')
      else if (e.isDirectory()) {
        const r = await readText(ctx, path.join(dir, 'skills', e.name, 'SKILL.md'), dir, LIBRARY_MAX_FILE_BYTES)
        if (!r.ok) skipFail(ctx, source, r.reason, true)
        else {
          const item = keep(ctx, source, skillItem({ path: `${e.name}/SKILL.md`, text: r.text }, plugin))
          if (item) skills.push({ name: item.name, description: item.description })
        }
      }
    }
  }
  return { commands: commands.sort(byName), skills: skills.sort(byName) }
}

/** Description and MCP names of a plugin: `.claude-plugin/plugin.json` and `.mcp.json` (`mcpServers` keys only). */
async function loadPluginMeta(ctx: Ctx, dir: string): Promise<{ description: string | null; mcpServers: ScanMcpServer[] }> {
  const source: Source = 'installed_plugins'
  const manifest = await readJsonFile(ctx, source, path.join(dir, '.claude-plugin', 'plugin.json'), dir, LIBRARY_MAX_FILE_BYTES)
  const mcpFile = await readJsonFile(ctx, source, path.join(dir, '.mcp.json'), dir, LIBRARY_MAX_FILE_BYTES)
  const description = isObj(manifest) ? cleanDescription(manifest['description']).text : null
  const names = new Map<string, ScanMcpServer>()
  for (const json of [manifest, mcpFile]) {
    if (isObj(json)) for (const m of mcpNames(ctx, source, json['mcpServers'])) names.set(m.name, m)
  }
  return { description, mcpServers: [...names.values()].sort(byName) }
}

/** The newest `scope: "user"` entry of one plugin key; local, project and other scopes are not user scope. */
function newestUserEntry(raw: unknown): Obj | undefined {
  const time = (e: Obj) => (typeof e['lastUpdated'] === 'string' ? Date.parse(e['lastUpdated']) : NaN)
  let best: Obj | undefined
  for (const e of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isObj(e) || e['scope'] !== 'user') continue
    if (best === undefined) best = e
    else {
      const [a, b] = [time(e), time(best)]
      if (!Number.isNaN(a) && (Number.isNaN(b) || a > b)) best = e
    }
  }
  return best
}

/** `enabledPlugins` of `~/.claude/settings.json`: `<name>@<marketplace>` set to `false` = disabled. Nothing else is read. */
async function loadSettings(ctx: Ctx, settings: string): Promise<void> {
  const json = await readJsonFile(ctx, 'claude_settings', settings, null, LIBRARY_MAX_CONFIG_BYTES)
  if (json === undefined) return
  if (!isObj(json)) return skip(ctx, 'claude_settings', 'invalid')
  const enabled = json['enabledPlugins']
  if (isObj(enabled)) for (const [k, v] of Object.entries(enabled)) if (v === false) ctx.off.add(k)
}

/**
 * `~/.claude.json`: the top-level `mcpServers` keys and the `claudeAiMcpEverConnected` names. Nothing else is
 * read from it, in particular not `projects` (local scope).
 */
async function loadClaudeJson(ctx: Ctx, file: string): Promise<void> {
  const source: Source = 'claude_json'
  const json = await readJsonFile(ctx, source, file, null, LIBRARY_MAX_CONFIG_BYTES)
  if (json === undefined) return
  if (!isObj(json)) return skip(ctx, source, 'invalid')
  ctx.mcpServers.push(...mcpNames(ctx, source, json['mcpServers']))
  const ever = json['claudeAiMcpEverConnected']
  if (!Array.isArray(ever)) return
  const seen = new Set<string>()
  for (const raw of ever as unknown[]) {
    const parsed = ScanConnector.safeParse({ name: raw })
    if (!parsed.success) skip(ctx, source, 'invalid')
    else if (!seen.has(parsed.data.name)) {
      if (!take(ctx)) break
      seen.add(parsed.data.name)
      ctx.connectors.push({ name: parsed.data.name })
    }
  }
}

async function loadInstalled(ctx: Ctx, claudeDir: string): Promise<void> {
  const source: Source = 'installed_plugins'
  const pluginsDir = path.join(claudeDir, 'plugins')
  const json = await readJsonFile(ctx, source, path.join(pluginsDir, 'installed_plugins.json'), null, LIBRARY_MAX_CONFIG_BYTES)
  if (json === undefined) return
  if (!isObj(json)) return skip(ctx, source, 'invalid')
  const plugins = isObj(json['plugins']) ? json['plugins'] : {}
  let pluginsReal: string
  try {
    pluginsReal = await realpath(pluginsDir)
  } catch {
    return skip(ctx, source, 'unreadable')
  }

  // One plugin name is offered once, even when two marketplaces carry it: the first key read is kept.
  const done = new Set<string>()
  for (const key of Object.keys(plugins).sort(cmp)) {
    if (ctx.stop) break
    const entry = newestUserEntry(plugins[key])
    if (entry === undefined) continue
    const at = key.lastIndexOf('@')
    const name = key.slice(0, at)
    const marketplace = key.slice(at + 1)
    const installPath = entry['installPath']
    if (at < 1 || !validName(name) || !validName(marketplace) || typeof installPath !== 'string' || !path.isAbsolute(installPath)) {
      skip(ctx, source, 'invalid')
      continue
    }
    if (done.has(name)) continue
    if (ctx.plugins.length >= LIBRARY_MAX_ITEMS) {
      ctx.truncated = true
      break
    }
    const info = await dirInfo(installPath, pluginsReal)
    if (typeof info === 'string') {
      skip(ctx, source, info)
      continue
    }
    done.add(name)
    const meta = await loadPluginMeta(ctx, info.real)
    const children = await loadPluginChildren(ctx, name, info.real)
    ctx.plugins.push({ name, marketplace, description: meta.description, disabled: ctx.off.has(key), ...children, mcpServers: meta.mcpServers })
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
        const item = keep(ctx, source, skillItem({ path: `${e.name}/SKILL.md`, text: r.text }, ''))
        if (item) ctx.skills.push({ name: item.name, description: item.description })
      }
    }
  }
}

export async function scanLibrary(opts: ScanOptions): Promise<ScanOutcome> {
  const claudeDir = path.join(opts.claudeHome, '.claude')
  try {
    if (!(await stat(claudeDir)).isDirectory()) return { found: false }
  } catch {
    return { found: false }
  }

  const ctx: Ctx = {
    off: new Set(),
    files: 0,
    count: 0,
    stop: false,
    truncated: false,
    skipped: [],
    skills: [],
    plugins: [],
    mcpServers: [],
    connectors: [],
  }
  await loadSettings(ctx, path.join(claudeDir, 'settings.json'))
  await loadClaudeJson(ctx, path.join(opts.claudeHome, '.claude.json'))
  await loadInstalled(ctx, claudeDir)
  await loadSkills(ctx, claudeDir)

  return {
    found: true,
    response: {
      skills: ctx.skills.sort(byName),
      plugins: ctx.plugins.sort(byName),
      mcpServers: ctx.mcpServers.sort(byName),
      claudeAiConnectors: ctx.connectors.sort(byName),
      skipped: ctx.skipped,
      truncated: ctx.truncated,
    },
  }
}

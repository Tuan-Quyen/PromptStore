import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import path from 'node:path'
import {
  LIBRARY_MAX_CONFIG_BYTES,
  LIBRARY_MAX_FILE_BYTES,
  LIBRARY_MAX_FILES_READ,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_ORIGINS,
  LIBRARY_MAX_PATH,
  LIBRARY_MAX_PROJECTS,
  LIBRARY_MAX_SKIPPED,
  LIBRARY_NAME,
  refKey,
  ScannedItem,
  type LibraryItemDraft,
  type ScanOrigin,
  type ScanResponse,
  type SkipReason,
  type SkippedEntry,
} from '@shared/library'
import { commandItem, mcpItems, skillItem, type Built } from '@shared/libraryFiles'

/**
 * Read-only scanner of the local Claude Code install, every scope the CLI shows (ADR-0006, ADR-0015, ADR-0018):
 * user (`~/.claude/skills`, `mcpServers` of `~/.claude.json`), local (`projects[*].mcpServers`), project
 * (`<project>/.mcp.json`), plugins installed at any scope (commands, skills, `.mcp.json`, `plugin.json`
 * `mcpServers`) and the claude.ai connector names in `claudeAiMcpEverConnected`. It uses only lstat, stat,
 * realpath, readdir and readFile, never follows a link, and builds every item field by field, so a url, command,
 * args, env, headers or file body cannot reach the result (AC14, LCOL-AC20). One row per identity carries every
 * origin; it does not know what is enabled beyond `disabled`: the user ticks what to import.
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

/** A found item before the merge: the draft, where it came from, and the source that reports it when invalid. */
type Found = { draft: LibraryItemDraft; origins: ScanOrigin[]; source: Source }

type Ctx = {
  /** Folder that holds `.claude/` and `.claude.json`; shown as `~` in origin paths. */
  home: string
  /** Plugin names that `enabledPlugins` switches off. */
  disabled: Set<string>
  /** Project folders already looked at: path -> does not exist. */
  folders: Map<string, boolean>
  files: number
  /** The file budget ran out: stop reading and report `truncated`. */
  stop: boolean
  truncated: boolean
  skipped: SkippedEntry[]
  found: Found[]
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

/** Keeps a built item with its origins; an item that cannot be built is skipped as invalid. */
function add(ctx: Ctx, source: Source, built: Built, origins: ScanOrigin[]): void {
  if (built.ok) ctx.found.push({ draft: built.item, origins, source })
  else skip(ctx, source, 'invalid')
}

const USER: ScanOrigin = { scope: 'user', path: null, missing: false }
const CLAUDE_AI: ScanOrigin = { scope: 'claude.ai', path: null, missing: false }
const RANK: Record<ScanOrigin['scope'], number> = { user: 0, local: 1, project: 2, 'claude.ai': 3 }

const originCmp = (a: ScanOrigin, b: ScanOrigin) =>
  RANK[a.scope] - RANK[b.scope] || cmp(a.path ?? '', b.path ?? '') || Number(a.missing) - Number(b.missing)

/** A project folder path we are willing to look at: absolute, within the cap, no control or format character (bidi, zero-width). */
function usablePath(p: unknown): p is string {
  return (
    typeof p === 'string' &&
    p.length <= LIBRARY_MAX_PATH &&
    path.isAbsolute(p) &&
    !/[\p{Cc}\p{Cf}]/u.test(p)
  )
}

/** The path shown to the user: the home folder replaced by `~`. */
function shown(home: string, p: string): string {
  const rel = path.relative(home, p)
  if (rel === '') return '~'
  return inside(home, p) ? `~${path.sep}${rel}` : p
}

/** An origin for a project folder; one lstat per folder per scan. ENOENT/ENOTDIR = the folder is gone (E3). */
async function folderOrigin(ctx: Ctx, scope: 'local' | 'project', folder: string): Promise<ScanOrigin> {
  let missing = ctx.folders.get(folder)
  if (missing === undefined) {
    try {
      await lstat(folder)
      missing = false
    } catch (e) {
      missing = failFrom(e) === 'not_found'
    }
    ctx.folders.set(folder, missing)
  }
  return { scope, path: shown(ctx.home, folder), missing }
}

/** Server files named by a `plugin.json` `mcpServers` string or array: relative, inside the plugin. */
const MAX_PLUGIN_MCP_FILES = 10

/** `mcpServers` of `<plugin>/.claude-plugin/plugin.json`: an object, a relative file path, or a list of paths. */
async function loadPluginJson(ctx: Ctx, plugin: string, dir: string, origins: ScanOrigin[]): Promise<void> {
  const source: Source = 'plugin_json'
  const r = await readText(ctx, path.join(dir, '.claude-plugin', 'plugin.json'), dir, LIBRARY_MAX_FILE_BYTES)
  if (!r.ok) return skipFail(ctx, source, r.reason, true)
  const json = parseJson(r.text)
  if (!isObj(json)) return skip(ctx, source, 'invalid')
  const m = json['mcpServers']
  if (m === undefined) return
  if (isObj(m)) {
    for (const b of mcpItems({ mcpServers: m }, plugin) ?? []) add(ctx, source, b, origins)
    return
  }
  const refs = typeof m === 'string' ? [m] : Array.isArray(m) ? (m as unknown[]) : null
  if (refs === null) return skip(ctx, source, 'invalid')
  if (refs.length > MAX_PLUGIN_MCP_FILES) ctx.truncated = true
  for (const ref of refs.slice(0, MAX_PLUGIN_MCP_FILES)) {
    if (ctx.stop) return
    const rel = typeof ref === 'string' ? path.normalize(ref) : ''
    if (rel === '' || rel === '.' || path.isAbsolute(rel) || rel === '..' || rel.startsWith(`..${path.sep}`)) {
      skip(ctx, source, 'invalid')
      continue
    }
    const file = await readText(ctx, path.join(dir, rel), dir, LIBRARY_MAX_FILE_BYTES)
    if (!file.ok) {
      skipFail(ctx, source, file.reason)
      continue
    }
    const items = mcpItems(parseJson(file.text), plugin)
    if (items === null) skip(ctx, source, 'invalid')
    else for (const b of items) add(ctx, source, b, origins)
  }
}

/** Commands, skills and servers of one plugin folder (`dir` is its real path). */
async function loadPluginChildren(ctx: Ctx, plugin: string, dir: string, origins: ScanOrigin[]): Promise<void> {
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
          add(ctx, source, commandItem({ path: e.name, text: r.text }, plugin), origins)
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
          add(ctx, source, skillItem({ path: `${e.name}/SKILL.md`, text: r.text }, plugin), origins)
        }
      }
    }
  }

  const mcp = await readText(ctx, path.join(dir, '.mcp.json'), dir, LIBRARY_MAX_FILE_BYTES)
  if (!mcp.ok) skipFail(ctx, source, mcp.reason, true)
  else {
    const json = parseJson(mcp.text)
    if (!isObj(json)) skip(ctx, source, 'invalid')
    else for (const b of mcpItems(json, plugin) ?? []) add(ctx, source, b, origins)
  }

  await loadPluginJson(ctx, plugin, dir, origins)
}

type Entry = { raw: Obj; scope: 'user' | 'local' | 'project'; projectPath: string | null }

/** The entries of one plugin key at any scope; a local or project entry needs a usable `projectPath`. */
function entriesOf(ctx: Ctx, raw: unknown): Entry[] {
  const out: Entry[] = []
  for (const e of Array.isArray(raw) ? (raw as unknown[]).filter(isObj) : []) {
    const scope = e['scope']
    if (scope === 'user') out.push({ raw: e, scope, projectPath: null })
    else if (scope === 'local' || scope === 'project') {
      if (usablePath(e['projectPath'])) out.push({ raw: e, scope, projectPath: e['projectPath'] })
      else skip(ctx, 'installed_plugins', 'invalid')
    }
  }
  return out
}

/** The entry with the newest `lastUpdated`; the array order breaks ties. */
function newestEntry(entries: Entry[]): Entry | undefined {
  const time = (e: Entry) => (typeof e.raw['lastUpdated'] === 'string' ? Date.parse(e.raw['lastUpdated']) : NaN)
  return entries.reduce<Entry | undefined>((best, e) => {
    if (best === undefined) return e
    const [a, b] = [time(e), time(best)]
    return !Number.isNaN(a) && (Number.isNaN(b) || a > b) ? e : best
  }, undefined)
}

/** One origin per entry: user once, each project folder once, at most LIBRARY_MAX_ORIGINS folders looked at. */
async function pluginOrigins(ctx: Ctx, entries: Entry[]): Promise<ScanOrigin[]> {
  const out: ScanOrigin[] = entries.some((e) => e.scope === 'user') ? [USER] : []
  const folders = new Map<string, 'local' | 'project'>()
  for (const e of entries) if (e.projectPath !== null && e.scope !== 'user') folders.set(`${e.scope}|${e.projectPath}`, e.scope)
  const keys = [...folders.keys()].sort(cmp)
  if (keys.length > LIBRARY_MAX_ORIGINS) ctx.truncated = true
  for (const k of keys.slice(0, LIBRARY_MAX_ORIGINS)) {
    const scope = folders.get(k)
    if (scope !== undefined) out.push(await folderOrigin(ctx, scope, k.slice(scope.length + 1)))
  }
  return out
}

/** `enabledPlugins` of `~/.claude/settings.json`: `<name>@<marketplace>` set to `false` = disabled. Nothing else is read. */
async function loadSettings(ctx: Ctx, settings: string): Promise<Set<string>> {
  const off = new Set<string>()
  const r = await readText(ctx, settings, null, LIBRARY_MAX_CONFIG_BYTES)
  if (!r.ok) {
    skipFail(ctx, 'claude_settings', r.reason, true)
    return off
  }
  const json = parseJson(r.text)
  if (!isObj(json)) {
    skip(ctx, 'claude_settings', 'invalid')
    return off
  }
  const enabled = json['enabledPlugins']
  if (isObj(enabled)) for (const [k, v] of Object.entries(enabled)) if (v === false) off.add(k)
  return off
}

async function loadInstalled(ctx: Ctx, claudeDir: string, off: Set<string>): Promise<void> {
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
    const entries = entriesOf(ctx, plugins[key])
    const entry = newestEntry(entries)
    if (entry === undefined) continue
    const at = key.lastIndexOf('@')
    const name = key.slice(0, at)
    const installPath = entry.raw['installPath']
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
    if (off.has(key)) ctx.disabled.add(name)
    await loadPluginChildren(ctx, name, info.real, await pluginOrigins(ctx, entries))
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
        add(ctx, source, skillItem({ path: `${e.name}/SKILL.md`, text: r.text }, ''), [USER])
      }
    }
  }
}

/** `~/.claude.json` read once. Only `mcpServers`, `projects` and `claudeAiMcpEverConnected` are used (E6). */
async function readClaudeJson(ctx: Ctx, claudeJson: string): Promise<Obj | null> {
  const source: Source = 'claude_json'
  const r = await readText(ctx, claudeJson, null, LIBRARY_MAX_CONFIG_BYTES)
  if (!r.ok) {
    skipFail(ctx, source, r.reason, true)
    return null
  }
  const json = parseJson(r.text)
  if (!isObj(json)) {
    skip(ctx, source, 'invalid')
    return null
  }
  return json
}

/** User scope: the top-level `mcpServers`, name and transport only. */
function loadUserMcp(ctx: Ctx, json: Obj): void {
  if (isObj(json['mcpServers'])) {
    for (const b of mcpItems({ mcpServers: json['mcpServers'] }, '') ?? []) add(ctx, 'claude_json', b, [USER])
  }
}

/** Most project folders looked at (one lstat each); only folders that carry servers count against LIBRARY_MAX_PROJECTS. */
const MAX_PROJECT_FOLDERS = 1000

/** The real path of a project folder, a link to a folder resolved once; or why it cannot be read. */
async function projectRoot(dir: string): Promise<{ real: string } | SkipReason> {
  try {
    const real = await realpath(dir)
    return (await stat(real)).isDirectory() ? { real } : 'unreadable'
  } catch (e) {
    return failFrom(e)
  }
}

/**
 * Local scope (`projects[path].mcpServers`) and project scope (`<path>/.mcp.json`). A folder is looked at with one
 * realpath (a linked folder is resolved once) and one `.mcp.json` read that must be a regular file inside it; at
 * most LIBRARY_MAX_PROJECTS folders that carry servers are used, in sorted order, and MAX_PROJECT_FOLDERS looked at.
 * Both caps set `truncated` (the schema has one flag for every cut). A read failure is skipped once per reason.
 */
async function loadProjects(ctx: Ctx, json: Obj): Promise<void> {
  const source: Source = 'projects'
  const projects = json['projects']
  if (!isObj(projects)) return
  let used = 0
  let looked = 0
  const failed = new Set<SkipReason>()
  const skipOnce = (reason: SkipReason) => {
    if (!failed.has(reason)) {
      failed.add(reason)
      skip(ctx, source, reason)
    }
  }
  for (const key of Object.keys(projects).sort(cmp)) {
    if (ctx.stop) return
    if (!usablePath(key)) {
      skip(ctx, source, 'invalid')
      continue
    }
    if (looked >= MAX_PROJECT_FOLDERS) {
      ctx.truncated = true
      return
    }
    looked++
    const entry = projects[key]
    const servers = isObj(entry) ? entry['mcpServers'] : undefined
    const local = isObj(servers) ? (mcpItems({ mcpServers: servers }, '') ?? []) : []
    let project: Built[] = []
    const dir = await projectRoot(key)
    if (typeof dir === 'string') {
      // Gone or not a folder: nothing to read; a folder we may not read is reported once.
      if (dir !== 'not_found') skipOnce(dir)
    } else {
      const r = await readText(ctx, path.join(dir.real, '.mcp.json'), dir.real, LIBRARY_MAX_FILE_BYTES)
      if (!r.ok) {
        if (r.reason !== 'budget' && r.reason !== 'not_found') skipOnce(r.reason)
      } else {
        const items = mcpItems(parseJson(r.text), '')
        if (items === null) skip(ctx, source, 'invalid')
        else project = items
      }
    }
    if (local.length + project.length === 0) continue
    if (used >= LIBRARY_MAX_PROJECTS) {
      ctx.truncated = true
      return
    }
    used++
    if (local.length > 0) {
      const origin = await folderOrigin(ctx, 'local', key)
      for (const b of local) add(ctx, source, b, [origin])
    }
    if (project.length > 0) {
      const origin = await folderOrigin(ctx, 'project', key)
      for (const b of project) add(ctx, source, b, [origin])
    }
  }
}

/** claude.ai connectors: only the names in `claudeAiMcpEverConnected` (history, not a live list). */
function loadClaudeAi(ctx: Ctx, json: Obj): void {
  const source: Source = 'claude_json'
  const list = json['claudeAiMcpEverConnected']
  if (list === undefined) return
  if (!Array.isArray(list)) return skip(ctx, source, 'invalid')
  for (const raw of list as unknown[]) {
    const name = typeof raw === 'string' ? raw.replace(/^claude\.ai\s+/i, '').trim().replace(/\s+/g, '-') : ''
    if (!validName(name)) {
      skip(ctx, source, 'invalid')
      continue
    }
    add(ctx, source, { ok: true, item: { type: 'mcp', plugin: '', name, description: null, transport: null }, note: null }, [CLAUDE_AI])
  }
}

/** One row per identity: fields from the first origin (User, Local, Project, claude.ai), every origin kept. */
function merge(ctx: Ctx): { rows: ScannedItem[]; cut: boolean } {
  type Row = { draft: LibraryItemDraft; origins: ScanOrigin[]; source: Source; best: number }
  const rows = new Map<string, Row>()
  for (const f of ctx.found) {
    const key = refKey(f.draft)
    const best = Math.min(...f.origins.map((o) => RANK[o.scope]))
    const row = rows.get(key)
    if (row === undefined) rows.set(key, { draft: f.draft, origins: [...f.origins], source: f.source, best })
    else {
      row.origins.push(...f.origins)
      if (best < row.best) Object.assign(row, { draft: f.draft, best, source: f.source })
    }
  }
  let cut = false
  const out: ScannedItem[] = []
  for (const row of rows.values()) {
    const seen = new Set<string>()
    let origins = row.origins
      .filter((o) => {
        const k = `${o.scope}|${o.path ?? ''}|${o.missing}`
        return !seen.has(k) && seen.add(k)
      })
      .sort(originCmp)
    // A claude.ai row has no transport; a configured server of that name keeps its own fields and origins.
    if (row.draft.transport !== null) origins = origins.filter((o) => o.scope !== 'claude.ai')
    if (origins.length > LIBRARY_MAX_ORIGINS) {
      origins = origins.slice(0, LIBRARY_MAX_ORIGINS)
      cut = true
    }
    const parsed = ScannedItem.safeParse({ ...row.draft, origins, disabled: row.draft.plugin !== '' && ctx.disabled.has(row.draft.plugin) })
    if (parsed.success) out.push(parsed.data)
    else skip(ctx, row.source, 'invalid')
  }
  return { rows: out, cut }
}

export async function scanLibrary(opts: ScanOptions): Promise<ScanOutcome> {
  const claudeDir = path.join(opts.claudeHome, '.claude')
  try {
    if (!(await stat(claudeDir)).isDirectory()) return { found: false }
  } catch {
    return { found: false }
  }

  const ctx: Ctx = {
    home: opts.claudeHome,
    disabled: new Set(),
    folders: new Map(),
    files: 0,
    stop: false,
    truncated: false,
    skipped: [],
    found: [],
  }
  const claudeJson = await readClaudeJson(ctx, path.join(opts.claudeHome, '.claude.json'))
  const off = await loadSettings(ctx, path.join(claudeDir, 'settings.json'))
  await loadInstalled(ctx, claudeDir, off)
  await loadSkills(ctx, claudeDir)
  if (claudeJson !== null) {
    loadUserMcp(ctx, claudeJson)
    await loadProjects(ctx, claudeJson)
    loadClaudeAi(ctx, claudeJson)
  }

  const { rows, cut } = merge(ctx)
  const truncated = ctx.truncated || cut || rows.length > LIBRARY_MAX_ITEMS
  return { found: true, response: { items: rows.slice(0, LIBRARY_MAX_ITEMS), skipped: ctx.skipped, truncated } }
}

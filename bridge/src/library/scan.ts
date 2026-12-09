import type { Dirent } from 'node:fs'
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  LIBRARY_MAX_CONFIG_BYTES,
  LIBRARY_MAX_DESCRIPTION,
  LIBRARY_MAX_FILE_BYTES,
  LIBRARY_MAX_FILES_READ,
  LIBRARY_MAX_ITEMS,
  LIBRARY_MAX_PROJECTS,
  LIBRARY_MAX_SCOPES,
  LIBRARY_MAX_SKIPPED,
  LIBRARY_NAME,
  ScannedItem,
  type ScanResponse,
  type SkipReason,
  type SkippedEntry,
  type SkipScope,
  type Transport,
} from '@shared/library'
import {
  cmpOrdinal,
  compareSkills,
  comparePlugins,
  newest,
  normalizeProjectPath,
  parseTimestamp,
  type PluginCandidate,
  type SkillCandidate,
} from './dedupe'
import {
  enabledIn,
  explicitlyOff,
  mcpDisabled,
  parseBlocklist,
  parseSettings,
  pluginActive,
  skillOff,
  type Layer,
  type ProjectScope,
  type Scope,
} from './enabled'
import { parseFrontmatter } from './frontmatter'

/**
 * Read-only scanner of the local Claude Code install (ADR-0006). Roots are fixed here (`claudeHome` is
 * the home folder; tests pass a temp dir) plus the server-configured extra plugin dirs. It uses only
 * lstat, stat, realpath, readdir and readFile, never follows a link or junction, and builds every item
 * field by field, so a url, command, args, env, headers or file body cannot reach the result (AC3, E16).
 */
export type ScanOptions = {
  /** Folder that holds `.claude/` and `.claude.json` (os.homedir() in production). */
  claudeHome: string
  /** Absolute dirs from `extraPluginDirs` in .data/bridge.json (PUT /api/settings); direct children holding a plugin manifest are plugins. */
  extraPluginDirs: readonly string[]
}

export type ScanOutcome = { found: false } | { found: true; response: ScanResponse }

const MAX_SYNCED_DEPTH = 4
const MAX_PATH = 4096
const ORIGIN_PLUGINS = '~/.claude/plugins'
const ORIGIN_SKILLS = '~/.claude/skills'
const ORIGIN_SYNCED = '~/.claude/skills/synced'
const ORIGIN_SYNCED_PLUGINS = '~/.claude/plugins/synced'
const ORIGIN_CLAUDE_JSON = '~/.claude.json'

type Ctx = {
  files: number
  /** The file budget ran out: stop reading and report `truncated`. */
  stop: boolean
  truncated: boolean
  skipped: SkippedEntry[]
}

type Fail = SkipReason | 'budget'
type Read = { ok: true; text: string; mtimeMs: number } | { ok: false; reason: Fail }
type Listing = { ok: true; entries: Dirent[] } | { ok: false; reason: SkipReason }
type Obj = Record<string, unknown>

const NONE: SkipScope = { kind: 'none' }

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function errCode(e: unknown): string | undefined {
  return isObj(e) && typeof e['code'] === 'string' ? e['code'] : undefined
}

function failFrom(e: unknown): SkipReason {
  const code = errCode(e)
  return code === 'ENOENT' || code === 'ENOTDIR' ? 'not_found' : 'unreadable'
}

function inside(root: string, p: string): boolean {
  const rel = path.relative(root, p)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}

const validName = (s: unknown): s is string => typeof s === 'string' && LIBRARY_NAME.test(s)

function pluginScope(marketplace: string, plugin: string): SkipScope {
  return (marketplace === '' || validName(marketplace)) && validName(plugin)
    ? { kind: 'plugin', marketplace, plugin }
    : NONE
}

/** Trim, cut to the description limit without splitting a surrogate pair, empty -> null. */
function cut(value: unknown, max = LIBRARY_MAX_DESCRIPTION): string | null {
  if (typeof value !== 'string') return null
  let s = value.trim()
  if (s.length > max) {
    s = s.slice(0, max)
    const last = s.charCodeAt(s.length - 1)
    if (last >= 0xd800 && last <= 0xdbff) s = s.slice(0, -1)
  }
  return s === '' ? null : s
}

function skip(ctx: Ctx, name: string, reason: SkipReason, scope: SkipScope): void {
  if (ctx.skipped.length >= LIBRARY_MAX_SKIPPED) {
    // A dropped skip would lose its scope, so Sync must not mark anything missing from this scan.
    ctx.truncated = true
    return
  }
  ctx.skipped.push({ name: name.slice(0, MAX_PATH), reason, scope })
}

/** Reads one regular file: not a link, within `maxBytes`, real path inside `rootReal` (when given). */
async function readText(ctx: Ctx, file: string, rootReal: string | null, maxBytes: number): Promise<Read> {
  let info
  try {
    info = await lstat(file)
  } catch (e) {
    return { ok: false, reason: failFrom(e) }
  }
  if (info.isSymbolicLink()) return { ok: false, reason: 'symlink' }
  if (!info.isFile()) return { ok: false, reason: 'unreadable' }
  if (info.size > maxBytes) return { ok: false, reason: 'too_large' }
  if (rootReal !== null) {
    try {
      if (!inside(rootReal, await realpath(file))) return { ok: false, reason: 'outside_root' }
    } catch (e) {
      return { ok: false, reason: failFrom(e) }
    }
  }
  if (ctx.stop || ctx.files >= LIBRARY_MAX_FILES_READ) {
    ctx.stop = true
    ctx.truncated = true
    return { ok: false, reason: 'budget' }
  }
  ctx.files++
  try {
    return { ok: true, text: await readFile(file, 'utf8'), mtimeMs: info.mtimeMs }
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
    return { ok: true, entries: entries.sort((a, b) => cmpOrdinal(a.name, b.name)) }
  } catch (e) {
    return { ok: false, reason: failFrom(e) }
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** `type` when it is a known transport; else `command` -> stdio; else `url` -> http; else null. */
function transportOf(config: Obj): Transport | null {
  const t = config['type']
  if (t === 'http' || t === 'sse' || t === 'stdio') return t
  if (config['command'] !== undefined && config['command'] !== null) return 'stdio'
  if (config['url'] !== undefined && config['url'] !== null) return 'http'
  return null
}

type PluginScopeEntry = { scope: 'user' | 'project' | 'local'; projectPath: string | null }

type PluginCand = PluginCandidate & {
  name: string
  marketplace: string
  source: 'installed' | 'extra_dir' | 'synced'
  dir: string
  origin: string
  description: string | null
  scopes: PluginScopeEntry[]
  /** Synced only: the manifest's own `marketplaceName`, before it was made a valid Library name. */
  rawMarketplace?: string
  /** Set on a picked plugin that also exists in an extra dir: that copy has no enable flag. */
  hasFlaglessCopy?: boolean
  /** Set on a picked plugin that also exists in a synced dir: hidden only by an explicit `enabledPlugins` false (LSYN). */
  hasSyncedCopy?: boolean
  /** Set on a picked plugin: the raw synced marketplace names of its group, for the blocklist check. */
  rawMarketplaces?: string[]
}

type Collected = { items: ScannedItem[] }

function addItem(ctx: Ctx, out: Collected, item: unknown, label: string, scope: SkipScope): void {
  const parsed = ScannedItem.safeParse(item)
  if (parsed.success) out.items.push(parsed.data)
  else skip(ctx, label, 'invalid', scope)
}

async function readManifest(
  ctx: Ctx,
  dir: string,
): Promise<{ ok: true; manifest: Obj | null; mtimeMs: number } | { ok: false; reason: Fail }> {
  const file = path.join(dir, '.claude-plugin', 'plugin.json')
  const r = await readText(ctx, file, dir, LIBRARY_MAX_FILE_BYTES)
  if (!r.ok) return r.reason === 'not_found' ? { ok: true, manifest: null, mtimeMs: 0 } : r
  const json = parseJson(r.text)
  if (!isObj(json)) return { ok: false, reason: 'invalid' }
  return { ok: true, manifest: json, mtimeMs: r.mtimeMs }
}

function mergeScopes(into: PluginScopeEntry[], more: readonly PluginScopeEntry[]): void {
  for (const s of more) {
    if (into.length >= LIBRARY_MAX_SCOPES) return
    if (!into.some((x) => x.scope === s.scope && x.projectPath === s.projectPath)) into.push(s)
  }
}

function scopesOf(entries: readonly Obj[]): PluginScopeEntry[] {
  const out: PluginScopeEntry[] = []
  for (const e of entries) {
    const scope = e['scope']
    if (scope !== 'user' && scope !== 'project' && scope !== 'local') continue
    const p = e['projectPath']
    mergeScopes(out, [
      { scope, projectPath: typeof p === 'string' && p.length > 0 && p.length <= MAX_PATH ? p : null },
    ])
  }
  return out
}

/** `lastUpdated` text when it parses as a date; an unparsable value counts as absent (S16). */
function validTimestamp(v: unknown): string | null {
  return typeof v === 'string' && v.length <= 64 && parseTimestamp(v) !== null ? v : null
}

async function dirInfo(dir: string, rootReal: string | null): Promise<{ real: string; mtimeMs: number } | SkipReason> {
  try {
    const info = await lstat(dir)
    if (info.isSymbolicLink()) return 'symlink'
    if (!info.isDirectory()) return 'unreadable'
    const real = await realpath(dir)
    if (rootReal !== null && !inside(rootReal, real)) return 'outside_root'
    return { real, mtimeMs: info.mtimeMs }
  } catch (e) {
    return failFrom(e)
  }
}

/** A settings layer from one file: absent = nothing set; any failure = unknown (never excludes, LACT-AC5). */
async function readLayer(ctx: Ctx, file: string, rootReal: string | null, label: string): Promise<Layer> {
  const r = await readText(ctx, file, rootReal, LIBRARY_MAX_CONFIG_BYTES)
  if (!r.ok) {
    if (r.reason === 'not_found') return 'absent'
    if (r.reason !== 'budget') skip(ctx, label, r.reason, NONE)
    return 'unknown'
  }
  const settings = parseSettings(parseJson(r.text))
  if (settings === null) {
    skip(ctx, label, 'invalid', NONE)
    return 'unknown'
  }
  return settings
}

async function readScope(ctx: Ctx, dir: string, rootReal: string | null, prefix: string): Promise<Scope> {
  return {
    base: await readLayer(ctx, path.join(dir, 'settings.json'), rootReal, `${prefix}settings.json`),
    local: await readLayer(ctx, path.join(dir, 'settings.local.json'), rootReal, `${prefix}settings.local.json`),
  }
}

/** `<projectPath>/.claude/settings*.json`; neither the project folder nor its `.claude` may be a link. */
async function readProjectScope(ctx: Ctx, projectPath: string): Promise<ProjectScope> {
  const unknown: Scope = { base: 'unknown', local: 'unknown' }
  if (!path.isAbsolute(projectPath) || projectPath.includes('\u0000')) return 'missing'
  // Windows: only a drive-letter root; UNC and device paths would send lstat over the network (no fs call).
  if (process.platform === 'win32' && !/^[A-Za-z]:\\$/.test(path.parse(projectPath).root)) return 'missing'
  const dir = path.join(projectPath, '.claude')
  for (const [folder, absentIs] of [[projectPath, 'missing'], [dir, 'absent']] as const) {
    try {
      const info = await lstat(folder)
      if (info.isSymbolicLink()) {
        skip(ctx, folder, 'symlink', NONE)
        return unknown
      }
      if (!info.isDirectory()) {
        skip(ctx, folder, 'unreadable', NONE)
        return unknown
      }
    } catch (e) {
      const reason = failFrom(e)
      if (reason === 'not_found') return absentIs === 'missing' ? 'missing' : { base: 'absent', local: 'absent' }
      skip(ctx, folder, reason, NONE)
      return unknown
    }
  }
  let real: string
  try {
    real = await realpath(dir)
  } catch (e) {
    skip(ctx, dir, failFrom(e), NONE)
    return unknown
  }
  return readScope(ctx, dir, real, `${dir}${path.sep}`)
}

type Active = {
  user: Scope
  blocked: ReadonlySet<string> | null
  projects: Map<string, ProjectScope>
}

async function loadActive(ctx: Ctx, claudeDir: string): Promise<Active> {
  const user = await readScope(ctx, claudeDir, null, '')
  let blocked: Set<string> | null = new Set()
  const b = await readText(ctx, path.join(claudeDir, 'plugins', 'blocklist.json'), null, LIBRARY_MAX_CONFIG_BYTES)
  if (!b.ok) {
    if (b.reason !== 'not_found') {
      blocked = null
      if (b.reason !== 'budget') skip(ctx, 'blocklist.json', b.reason, NONE)
    }
  } else {
    blocked = parseBlocklist(parseJson(b.text))
    if (blocked === null) skip(ctx, 'blocklist.json', 'invalid', NONE)
  }
  return { user, blocked, projects: new Map() }
}

/** LACT-AC1/AC2: an installed plugin counts when enabled and not blocked; extra-dir copies have no flag. */
async function isActivePlugin(ctx: Ctx, active: Active, p: PluginCand): Promise<boolean> {
  if (p.marketplace === '') return true
  const key = `${p.name}@${p.marketplace}`
  if (active.blocked?.has(key)) return false
  if (p.rawMarketplaces?.some((raw) => active.blocked?.has(`${p.name}@${raw}`))) return false
  if (p.hasFlaglessCopy === true) return true
  if (p.hasSyncedCopy === true) {
    const keys = [key, ...(p.rawMarketplaces ?? []).map((raw) => `${p.name}@${raw}`)]
    if (!keys.some((k) => explicitlyOff(active.user, k))) return true
  }
  if (enabledIn(active.user, key) !== false) return true
  const projects: ProjectScope[] = []
  for (const s of p.scopes) {
    if (s.scope === 'user' || s.projectPath === null) continue
    const k = normalizeProjectPath(s.projectPath)
    let scope = active.projects.get(k)
    if (scope === undefined) {
      scope = await readProjectScope(ctx, s.projectPath)
      active.projects.set(k, scope)
    }
    projects.push(scope)
  }
  return pluginActive(active.user, key, projects)
}

type InstalledKey = { name: string; marketplace: string }

async function loadInstalled(
  ctx: Ctx,
  claudeDir: string,
): Promise<{ cands: PluginCand[]; keys: InstalledKey[] }> {
  const cands: PluginCand[] = []
  const keys: InstalledKey[] = []
  const pluginsDir = path.join(claudeDir, 'plugins')
  const r = await readText(ctx, path.join(pluginsDir, 'installed_plugins.json'), null, LIBRARY_MAX_CONFIG_BYTES)
  if (!r.ok) {
    // E23: an absent file is read as empty, not a skip.
    if (r.reason !== 'not_found' && r.reason !== 'budget') {
      skip(ctx, 'installed_plugins.json', r.reason, { kind: 'installed_plugins' })
    }
    return { cands, keys }
  }
  const json = parseJson(r.text)
  if (!isObj(json)) {
    skip(ctx, 'installed_plugins.json', 'invalid', { kind: 'installed_plugins' })
    return { cands, keys }
  }
  const plugins = isObj(json['plugins']) ? json['plugins'] : {}
  let pluginsReal: string | null
  try {
    pluginsReal = await realpath(pluginsDir)
  } catch {
    pluginsReal = null
  }

  for (const key of Object.keys(plugins).sort(cmpOrdinal)) {
    if (ctx.stop) break
    const at = key.lastIndexOf('@')
    const name = key.slice(0, at)
    const marketplace = key.slice(at + 1)
    if (at < 1 || !validName(name) || !validName(marketplace)) {
      skip(ctx, key, 'invalid', NONE)
      continue
    }
    keys.push({ name, marketplace })
    const scope = pluginScope(marketplace, name)
    const raw = plugins[key]
    const entries = Array.isArray(raw) ? raw.filter(isObj) : []
    if (entries.length === 0) {
      skip(ctx, key, 'invalid', scope)
      continue
    }
    // Newest lastUpdated supplies the data (E3); the array order breaks ties.
    const ordered = entries
      .map((e, i) => ({ e, i, t: parseTimestamp(validTimestamp(e['lastUpdated'])) }))
      .sort((a, b) => (a.t === b.t ? a.i - b.i : a.t === null ? 1 : b.t === null ? -1 : b.t - a.t))
    const entry = ordered[0]?.e as Obj
    const installPath = entry['installPath']
    if (typeof installPath !== 'string' || !path.isAbsolute(installPath)) {
      skip(ctx, key, 'invalid', scope)
      continue
    }
    if (pluginsReal === null) {
      skip(ctx, key, 'outside_root', scope)
      continue
    }
    const info = await dirInfo(installPath, pluginsReal)
    if (typeof info === 'string') {
      skip(ctx, key, info, scope)
      continue
    }
    const m = await readManifest(ctx, info.real)
    if (!m.ok) {
      if (m.reason !== 'budget') skip(ctx, key, m.reason, scope)
      continue
    }
    const version = cut(m.manifest?.['version'], 128) ?? cut(entry['version'], 128)
    cands.push({
      version,
      lastUpdated: validTimestamp(entry['lastUpdated']),
      rootOrder: 0,
      mtimeMs: info.mtimeMs,
      path: info.real,
      name,
      marketplace,
      source: 'installed',
      dir: info.real,
      origin: ORIGIN_PLUGINS,
      description: cut(m.manifest?.['description']),
      scopes: scopesOf(entries),
    })
  }
  return { cands, keys }
}

async function loadExtra(ctx: Ctx, dirs: readonly string[]): Promise<PluginCand[]> {
  const cands: PluginCand[] = []
  const seen = new Set<string>()
  for (const [i, configured] of dirs.entries()) {
    if (ctx.stop) break
    if (seen.has(configured)) continue
    seen.add(configured)
    let root: string
    let entries: Dirent[]
    try {
      root = await realpath(configured)
      if (!(await stat(root)).isDirectory()) throw Object.assign(new Error('not a directory'), { code: 'ENOTDIR' })
      entries = (await readdir(root, { withFileTypes: true })).sort((a, b) => cmpOrdinal(a.name, b.name))
    } catch (e) {
      // Missing or unreadable dir (AC31): reported, never fatal.
      skip(ctx, configured, errCode(e) === 'ENOENT' ? 'not_found' : 'unreadable', { kind: 'extra_dirs' })
      continue
    }
    for (const entry of entries) {
      if (ctx.stop) break
      const child = path.join(root, entry.name)
      if (entry.isSymbolicLink()) {
        skip(ctx, child, 'symlink', NONE)
        continue
      }
      if (!entry.isDirectory()) continue
      const folderScope = pluginScope('', entry.name)
      const info = await dirInfo(child, root)
      if (typeof info === 'string') {
        skip(ctx, child, info, folderScope)
        continue
      }
      const m = await readManifest(ctx, info.real)
      if (!m.ok) {
        if (m.reason !== 'budget') skip(ctx, child, m.reason, folderScope)
        continue
      }
      // No manifest: not a plugin folder.
      if (m.manifest === null) continue
      const name = m.manifest['name']
      if (!validName(name)) {
        skip(ctx, child, 'invalid', folderScope)
        continue
      }
      cands.push({
        version: cut(m.manifest['version'], 128),
        lastUpdated: null,
        rootOrder: i + 1,
        mtimeMs: info.mtimeMs,
        path: info.real,
        name,
        marketplace: '',
        source: 'extra_dir',
        dir: info.real,
        origin: configured,
        description: cut(m.manifest['description']),
        scopes: [],
      })
    }
  }
  return cands
}

const RESERVED_DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i

/** A Library name that is also one plain path segment: no separator, `..`, NUL, stream colon, trailing dot or device name. */
function plainSegment(s: unknown): s is string {
  return validName(s) && !s.includes(':') && !s.endsWith('.') && !RESERVED_DEVICE.test(s)
}

/** `marketplaceName` as a Library name ("My Uploads" -> "My-Uploads"); null when nothing usable is left. */
function syncedMarketplace(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v
    .slice(0, 512)
    .trim()
    .replace(/[^A-Za-z0-9._:@-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 128)
  return validName(s) ? s : null
}

/**
 * LSYN: plugins synced from the claude.ai account, `~/.claude/plugins/synced/<root>/manifest.json`. Each manifest
 * entry names one active folder, `<name>` or `<name>~g<generation>`; stale generations, `.bucket-*` and any
 * unlisted folder are never read. A listed plugin counts as in use unless enabledPlugins has an explicit false for it.
 */
async function loadSynced(
  ctx: Ctx,
  claudeDir: string,
  firstRootOrder: number,
): Promise<{ cands: PluginCand[]; keys: InstalledKey[] }> {
  const cands: PluginCand[] = []
  const keys: InstalledKey[] = []
  const scope: SkipScope = { kind: 'synced_plugins' }
  const pluginsDir = path.join(claudeDir, 'plugins')
  const syncedDir = path.join(pluginsDir, 'synced')
  let pluginsReal: string
  try {
    pluginsReal = await realpath(pluginsDir)
  } catch (e) {
    if (failFrom(e) !== 'not_found') skip(ctx, 'synced', 'unreadable', scope)
    return { cands, keys }
  }
  const top = await listDir(syncedDir, pluginsReal)
  if (!top.ok) {
    // An absent synced dir is not a skip (LSYN-AC4).
    if (top.reason !== 'not_found') skip(ctx, 'synced', top.reason, scope)
    return { cands, keys }
  }
  let syncedReal: string
  try {
    syncedReal = await realpath(syncedDir)
  } catch {
    skip(ctx, 'synced', 'unreadable', scope)
    return { cands, keys }
  }

  let rootIndex = 0
  for (const e of top.entries) {
    if (ctx.stop) break
    if (e.name.startsWith('.')) continue
    if (e.isSymbolicLink()) {
      skip(ctx, 'synced', 'symlink', scope)
      continue
    }
    if (!e.isDirectory()) continue
    const root = await dirInfo(path.join(syncedReal, e.name), syncedReal)
    if (typeof root === 'string') {
      skip(ctx, 'synced', root, scope)
      continue
    }
    const r = await readText(ctx, path.join(root.real, 'manifest.json'), root.real, LIBRARY_MAX_CONFIG_BYTES)
    if (!r.ok) {
      // A folder without a manifest is not a synced root.
      if (r.reason !== 'not_found' && r.reason !== 'budget') skip(ctx, 'synced/manifest.json', r.reason, scope)
      continue
    }
    const json = parseJson(r.text)
    if (!isObj(json) || !Array.isArray(json['plugins'])) {
      skip(ctx, 'synced/manifest.json', 'invalid', scope)
      continue
    }
    const rootOrder = firstRootOrder + rootIndex++
    const listed = json['plugins'] as unknown[]
    // Cap per manifest; a dropped entry means the scan is partial, so Sync must not mark anything missing.
    if (listed.length > LIBRARY_MAX_ITEMS) ctx.truncated = true
    for (const entry of listed.slice(0, LIBRARY_MAX_ITEMS)) {
      if (ctx.stop) break
      if (!isObj(entry)) {
        skip(ctx, 'synced/manifest.json', 'invalid', scope)
        continue
      }
      const name = entry['name']
      const label = `synced/${typeof name === 'string' ? name : '?'}`
      const marketplace = syncedMarketplace(entry['marketplaceName'])
      const generation = entry['generation']
      const badGeneration =
        generation !== undefined && (typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1)
      if (!plainSegment(name) || marketplace === null || badGeneration) {
        skip(ctx, label, 'invalid', marketplace !== null && validName(name) ? pluginScope(marketplace, name) : scope)
        continue
      }
      keys.push({ name, marketplace })
      const pScope = pluginScope(marketplace, name)
      const folder = generation === undefined ? name : `${name}~g${String(generation)}`
      const info = await dirInfo(path.join(root.real, folder), root.real)
      if (typeof info === 'string') {
        skip(ctx, label, info, pScope)
        continue
      }
      const m = await readManifest(ctx, info.real)
      if (!m.ok) {
        if (m.reason !== 'budget') skip(ctx, label, m.reason, pScope)
        continue
      }
      cands.push({
        version: cut(m.manifest?.['version'], 128) ?? cut(entry['version'], 128),
        lastUpdated: validTimestamp(entry['updatedAt']),
        rootOrder,
        mtimeMs: info.mtimeMs,
        path: info.real,
        name,
        marketplace,
        source: 'synced',
        dir: info.real,
        origin: ORIGIN_SYNCED_PLUGINS,
        description: cut(m.manifest?.['description']) ?? cut(entry['description']),
        scopes: [],
        rawMarketplace: (entry['marketplaceName'] as string).trim(),
      })
    }
  }
  return { cands, keys }
}

/** Groups candidates by identity, then picks the newest copy of each group (E6, E19, S5). */
function pickPlugins(cands: readonly PluginCand[], keys: readonly InstalledKey[]): PluginCand[] {
  const marketplacesOf = new Map<string, Set<string>>()
  for (const k of keys) {
    const set = marketplacesOf.get(k.name) ?? new Set<string>()
    set.add(k.marketplace)
    marketplacesOf.set(k.name, set)
  }
  const groups = new Map<string, { marketplace: string; name: string; list: PluginCand[] }>()
  for (const c of cands) {
    let marketplace = c.marketplace
    if (c.source === 'extra_dir') {
      // Exactly one installed or synced plugin of that name is the same plugin (LSYN-E1); none or several: own key.
      const mks = marketplacesOf.get(c.name)
      marketplace = mks?.size === 1 ? ([...mks][0] ?? '') : ''
    }
    const id = `${marketplace}\0${c.name}`
    const g = groups.get(id) ?? { marketplace, name: c.name, list: [] }
    g.list.push(c)
    groups.set(id, g)
  }
  const picked: PluginCand[] = []
  for (const g of [...groups.values()].sort((a, b) => cmpOrdinal(a.name, b.name) || cmpOrdinal(a.marketplace, b.marketplace))) {
    const win = newest(g.list, comparePlugins)
    if (!win) continue
    const scopes: PluginScopeEntry[] = []
    for (const c of g.list) mergeScopes(scopes, c.scopes)
    picked.push({
      ...win,
      marketplace: g.marketplace,
      scopes,
      hasFlaglessCopy: g.list.some((c) => c.source === 'extra_dir'),
      hasSyncedCopy: g.list.some((c) => c.source === 'synced'),
      rawMarketplaces: g.list.flatMap((c) => (c.rawMarketplace === undefined ? [] : [c.rawMarketplace])),
    })
  }
  return picked
}

/** Commands, skills and servers of the winning plugin copy, all with that copy's origin. */
async function loadPluginChildren(ctx: Ctx, out: Collected, p: PluginCand, user: Scope): Promise<void> {
  const scope = pluginScope(p.marketplace, p.name)
  const base = { plugin: p.name, marketplace: p.marketplace }
  const details = { origin: p.origin }

  const commands = await listDir(path.join(p.dir, 'commands'), p.dir)
  if (!commands.ok) {
    if (commands.reason !== 'not_found') skip(ctx, `${p.name}/commands`, commands.reason, scope)
  } else {
    for (const e of commands.entries) {
      if (ctx.stop) return
      if (!/\.md$/i.test(e.name)) continue
      const label = `${p.name}/commands/${e.name}`
      if (e.isSymbolicLink()) {
        skip(ctx, label, 'symlink', scope)
        continue
      }
      if (!e.isFile()) continue
      const r = await readText(ctx, path.join(p.dir, 'commands', e.name), p.dir, LIBRARY_MAX_FILE_BYTES)
      if (!r.ok) {
        if (r.reason !== 'budget') skip(ctx, label, r.reason, scope)
        continue
      }
      addItem(
        ctx,
        out,
        {
          type: 'command',
          ...base,
          name: e.name.replace(/\.md$/i, ''),
          description: cut(parseFrontmatter(r.text).description),
          transport: null,
          details,
        },
        label,
        scope,
      )
    }
  }

  const skills = await listDir(path.join(p.dir, 'skills'), p.dir)
  if (!skills.ok) {
    if (skills.reason !== 'not_found') skip(ctx, `${p.name}/skills`, skills.reason, scope)
  } else {
    for (const e of skills.entries) {
      if (ctx.stop) return
      const label = `${p.name}/skills/${e.name}`
      if (e.isSymbolicLink()) {
        skip(ctx, label, 'symlink', scope)
        continue
      }
      if (!e.isDirectory()) continue
      const r = await readText(ctx, path.join(p.dir, 'skills', e.name, 'SKILL.md'), p.dir, LIBRARY_MAX_FILE_BYTES)
      if (!r.ok) {
        if (r.reason !== 'not_found' && r.reason !== 'budget') skip(ctx, label, r.reason, scope)
        continue
      }
      const fm = parseFrontmatter(r.text)
      if (skillOff(user, `${p.name}:${fm.name ?? e.name}`)) continue // LACT-AC3
      addItem(
        ctx,
        out,
        { type: 'skill', ...base, name: fm.name ?? e.name, description: cut(fm.description), transport: null, details },
        label,
        scope,
      )
    }
  }

  const label = `${p.name}/.mcp.json`
  const mcp = await readText(ctx, path.join(p.dir, '.mcp.json'), p.dir, LIBRARY_MAX_FILE_BYTES)
  if (!mcp.ok) {
    if (mcp.reason !== 'not_found' && mcp.reason !== 'budget') skip(ctx, label, mcp.reason, scope)
    return
  }
  const json = parseJson(mcp.text)
  if (!isObj(json)) {
    skip(ctx, label, 'invalid', scope)
    return
  }
  // Servers sit under `mcpServers`, else the top-level object is the server map.
  const servers = isObj(json['mcpServers']) ? json['mcpServers'] : json
  for (const name of Object.keys(servers).sort(cmpOrdinal)) {
    const config = servers[name]
    if (!isObj(config)) continue
    addItem(
      ctx,
      out,
      {
        type: 'mcp',
        ...base,
        name,
        description: null,
        transport: transportOf(config),
        details: { origin: p.origin, source: 'plugin', projects: [] },
      },
      `${p.name}/.mcp.json:${name}`,
      scope,
    )
  }
}

type SkillCand = SkillCandidate & { name: string; description: string | null; source: 'user' | 'synced'; origin: string }

async function loadSkills(ctx: Ctx, claudeDir: string): Promise<SkillCand[]> {
  const cands: SkillCand[] = []
  const skillsDir = path.join(claudeDir, 'skills')
  const scope: SkipScope = { kind: 'user_skills' }
  let rootReal: string
  try {
    const info = await lstat(skillsDir)
    if (info.isSymbolicLink()) {
      skip(ctx, skillsDir, 'symlink', scope)
      return cands
    }
    if (!info.isDirectory()) {
      skip(ctx, skillsDir, 'unreadable', scope)
      return cands
    }
    rootReal = await realpath(skillsDir)
  } catch (e) {
    // E23: an absent skills folder is read as empty.
    if (failFrom(e) !== 'not_found') skip(ctx, skillsDir, 'unreadable', scope)
    return cands
  }

  async function readSkill(dir: string, source: 'user' | 'synced', rootOrder: number): Promise<void> {
    const file = path.join(dir, 'SKILL.md')
    const r = await readText(ctx, file, rootReal, LIBRARY_MAX_FILE_BYTES)
    if (!r.ok) {
      if (r.reason !== 'not_found' && r.reason !== 'budget') skip(ctx, file, r.reason, scope)
      return
    }
    const fm = parseFrontmatter(r.text)
    cands.push({
      name: fm.name ?? path.basename(dir),
      description: cut(fm.description),
      source,
      origin: source === 'user' ? ORIGIN_SKILLS : ORIGIN_SYNCED,
      mtimeMs: r.mtimeMs,
      rootOrder,
      path: file,
    })
  }

  async function walk(dir: string, depth: number): Promise<void> {
    const list = await listDir(dir, rootReal)
    if (!list.ok) {
      if (list.reason !== 'not_found') skip(ctx, dir, list.reason, scope)
      return
    }
    if (list.entries.some((e) => e.name === 'SKILL.md' && e.isFile())) await readSkill(dir, 'synced', 1)
    for (const e of list.entries) {
      if (ctx.stop) return
      const child = path.join(dir, e.name)
      if (e.isSymbolicLink()) {
        skip(ctx, child, 'symlink', scope)
      } else if (e.isDirectory() && depth < MAX_SYNCED_DEPTH) {
        await walk(child, depth + 1)
      }
    }
  }

  const top = await listDir(skillsDir, rootReal)
  if (!top.ok) {
    skip(ctx, skillsDir, top.reason, scope)
    return cands
  }
  for (const e of top.entries) {
    if (ctx.stop) break
    const child = path.join(skillsDir, e.name)
    if (e.isSymbolicLink()) {
      skip(ctx, child, 'symlink', scope)
    } else if (e.isDirectory()) {
      if (e.name === 'synced') await walk(child, 0)
      else await readSkill(child, 'user', 0)
    }
  }
  return cands
}

type McpEntry = { name: string; config: Obj }

async function loadMcp(ctx: Ctx, claudeJson: string, out: Collected): Promise<void> {
  const scope: SkipScope = { kind: 'claude_json' }
  const r = await readText(ctx, claudeJson, null, LIBRARY_MAX_CONFIG_BYTES)
  if (!r.ok) {
    // E23: an absent ~/.claude.json is read as empty.
    if (r.reason !== 'not_found' && r.reason !== 'budget') skip(ctx, '.claude.json', r.reason, scope)
    return
  }
  const json = parseJson(r.text)
  if (!isObj(json)) {
    skip(ctx, '.claude.json', 'invalid', scope)
    return
  }
  const collect = (map: unknown): McpEntry[] =>
    isObj(map) ? Object.entries(map).flatMap(([name, config]) => (isObj(config) ? [{ name, config }] : [])) : []

  const user = new Map(collect(json['mcpServers']).map((e) => [e.name, e.config]))
  // Case/slash variants of one project path are one project (E21); the first spelling is shown.
  const projects = new Map<string, { display: string; servers: Map<string, Obj> }>()
  const disabled = new Map<string, Set<string>>()
  if (isObj(json['projects'])) {
    for (const [display, value] of Object.entries(json['projects'])) {
      if (!isObj(value)) continue
      const key = normalizeProjectPath(display)
      const p = projects.get(key) ?? { display, servers: new Map<string, Obj>() }
      for (const e of collect(value['mcpServers'])) p.servers.set(e.name, e.config)
      projects.set(key, p)
      // LACT-AC4: names only; anything that is not a string is ignored.
      const off = disabled.get(key) ?? new Set<string>()
      const list = value['disabledMcpServers']
      if (Array.isArray(list)) for (const n of list as unknown[]) if (typeof n === 'string') off.add(n)
      disabled.set(key, off)
    }
  }
  const projectKeys = [...projects.keys()].sort(cmpOrdinal)
  const names = new Set<string>(user.keys())
  for (const p of projects.values()) for (const n of p.servers.keys()) names.add(n)

  for (const name of [...names].sort(cmpOrdinal)) {
    const where = projectKeys.filter((k) => projects.get(k)?.servers.has(name))
    const userConfig = user.get(name)
    const config = userConfig ?? projects.get(where[0] ?? '')?.servers.get(name)
    if (!config) continue
    // A user-level server runs in every known project, a project server in its own.
    if (mcpDisabled(userConfig ? projectKeys : where, disabled, name)) continue
    const shown = where
      .map((k) => projects.get(k)?.display ?? '')
      .filter((d) => d.length > 0 && d.length <= MAX_PATH)
      .slice(0, LIBRARY_MAX_PROJECTS)
    addItem(
      ctx,
      out,
      {
        type: 'mcp',
        plugin: '',
        marketplace: '',
        name,
        description: null,
        transport: transportOf(config),
        details: { origin: ORIGIN_CLAUDE_JSON, source: userConfig ? 'user' : 'project', projects: shown },
      },
      `.claude.json:${name.slice(0, 200)}`,
      NONE,
    )
  }
}

export async function scanLibrary(opts: ScanOptions): Promise<ScanOutcome> {
  const claudeDir = path.join(opts.claudeHome, '.claude')
  try {
    if (!(await stat(claudeDir)).isDirectory()) return { found: false }
  } catch {
    return { found: false }
  }

  const ctx: Ctx = { files: 0, stop: false, truncated: false, skipped: [] }
  const plugins: Collected = { items: [] }
  const skills: Collected = { items: [] }
  const servers: Collected = { items: [] }

  const installed = await loadInstalled(ctx, claudeDir)
  const extra = await loadExtra(ctx, opts.extraPluginDirs)
  // Synced roots come after every extra dir in the root order (LIB-E19, LSYN-AC2).
  const synced = await loadSynced(ctx, claudeDir, opts.extraPluginDirs.length + 1)
  const active = await loadActive(ctx, claudeDir)
  const picks = pickPlugins([...installed.cands, ...extra, ...synced.cands], [...installed.keys, ...synced.keys])
  for (const p of picks) {
    if (!(await isActivePlugin(ctx, active, p))) continue
    addItem(
      ctx,
      plugins,
      {
        type: 'plugin',
        plugin: p.name,
        marketplace: p.marketplace,
        name: p.name,
        description: p.description,
        transport: null,
        details: {
          origin: p.origin,
          source: p.source,
          version: p.version,
          lastUpdated: p.lastUpdated,
          scopes: p.scopes,
        },
      },
      p.name,
      pluginScope(p.marketplace, p.name),
    )
    await loadPluginChildren(ctx, plugins, p, active.user)
  }

  const bySkillName = new Map<string, SkillCand[]>()
  for (const c of await loadSkills(ctx, claudeDir)) bySkillName.set(c.name, [...(bySkillName.get(c.name) ?? []), c])
  for (const name of [...bySkillName.keys()].sort(cmpOrdinal)) {
    const win = newest(bySkillName.get(name) ?? [], compareSkills)
    if (!win || skillOff(active.user, name)) continue
    addItem(
      ctx,
      skills,
      {
        type: 'skill',
        plugin: '',
        marketplace: '',
        name,
        description: win.description,
        transport: null,
        details: { origin: win.origin, source: win.source },
      },
      `skills/${name.slice(0, 200)}`,
      NONE,
    )
  }

  await loadMcp(ctx, path.join(opts.claudeHome, '.claude.json'), servers)

  // One row per identity (the table's unique key), then the cap (E7).
  const seen = new Set<string>()
  const items: ScannedItem[] = []
  for (const item of [...plugins.items, ...skills.items, ...servers.items]) {
    const id = `${item.type}\0${item.marketplace}\0${item.plugin}\0${item.name}`
    if (seen.has(id)) continue
    seen.add(id)
    items.push(item)
  }
  const truncated = ctx.truncated || items.length > LIBRARY_MAX_ITEMS
  return {
    found: true,
    response: { items: items.slice(0, LIBRARY_MAX_ITEMS), skipped: ctx.skipped, truncated },
  }
}

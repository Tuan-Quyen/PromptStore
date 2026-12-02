/**
 * Pure rules for "what Claude actually uses" (LACT). No file access here: scan.ts reads the files and
 * hands the parsed layers in. Only `enabledPlugins` and `skillOverrides` are ever taken from a settings
 * file, so nothing else in it (env, hooks, tokens) can reach a result.
 */

export type Settings = {
  enabled: ReadonlyMap<string, boolean>
  overrides: ReadonlyMap<string, string>
}

/** `absent` = the file does not exist (nothing set); `unknown` = unreadable or malformed (never excludes). */
export type Layer = Settings | 'absent' | 'unknown'

/** `settings.json` (base) with `settings.local.json` on top. */
export type Scope = { base: Layer; local: Layer }

/** A project folder that does not exist: nothing there can enable a plugin. */
export type ProjectScope = Scope | 'missing'

export type Tri = boolean | 'unknown'

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function pick<T>(map: unknown, keep: (v: unknown) => v is T): Map<string, T> | null {
  if (map === undefined) return new Map()
  if (!isObj(map)) return null
  const out = new Map<string, T>()
  for (const [k, v] of Object.entries(map)) if (keep(v)) out.set(k, v)
  return out
}

/** `null` = malformed (not an object, or a known key of the wrong shape). Other keys are ignored. */
export function parseSettings(json: unknown): Settings | null {
  if (!isObj(json)) return null
  const enabled = pick(json['enabledPlugins'], (v): v is boolean => typeof v === 'boolean')
  const overrides = pick(json['skillOverrides'], (v): v is string => typeof v === 'string')
  return enabled && overrides ? { enabled, overrides } : null
}

/** `plugins` entries are `{ plugin: "name@marketplace" }` or plain strings. `null` = malformed. */
export function parseBlocklist(json: unknown): Set<string> | null {
  if (!isObj(json) || !Array.isArray(json['plugins'])) return null
  const out = new Set<string>()
  for (const e of json['plugins'] as unknown[]) {
    const key = typeof e === 'string' ? e : isObj(e) ? e['plugin'] : undefined
    if (typeof key === 'string') out.add(key)
  }
  return out
}

/** The local file wins over the base file; an unreadable layer that could have decided the key is `unknown`. */
function lookup<T>(s: Scope, take: (x: Settings) => ReadonlyMap<string, T>, key: string): T | 'unknown' | undefined {
  for (const layer of [s.local, s.base]) {
    if (layer === 'absent') continue
    if (layer === 'unknown') return 'unknown'
    const v = take(layer).get(key)
    if (v !== undefined) return v
  }
  return undefined
}

/** A key with no entry is disabled (`claude plugin list` shows it as disabled). */
export function enabledIn(s: Scope, key: string): Tri {
  const v = lookup(s, (x) => x.enabled, key)
  return v === undefined ? false : v
}

/** True only for an explicit `false` entry (the local file wins); no entry or an `unknown` layer is not "off". */
export function explicitlyOff(s: Scope, key: string): boolean {
  return lookup(s, (x) => x.enabled, key) === false
}

/** True only for a known "off". `unknown` never excludes (LACT-AC5). */
export function skillOff(s: Scope, key: string): boolean {
  return lookup(s, (x) => x.overrides, key) === 'off'
}

/**
 * Enabled at user scope, or in the settings of one of its own projects. `unknown` anywhere keeps the
 * plugin so a read failure never hides it (and Sync never marks it missing, LIB-E22).
 */
export function pluginActive(user: Scope, key: string, projects: readonly ProjectScope[]): boolean {
  if (enabledIn(user, key) !== false) return true
  return projects.some((p) => p !== 'missing' && enabledIn(p, key) !== false)
}

/**
 * MCP server from ~/.claude.json: excluded only when every project that can run it disables it.
 * `where` = projects that run it (a user-level server runs in every known project; a project server in
 * its own), `disabled` = names disabled per project key. No project at all means nothing disables it.
 */
export function mcpDisabled(where: readonly string[], disabled: ReadonlyMap<string, ReadonlySet<string>>, name: string): boolean {
  return where.length > 0 && where.every((k) => disabled.get(k)?.has(name) === true)
}

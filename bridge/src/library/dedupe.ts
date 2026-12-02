/**
 * Pure "newest copy wins" rules of the scanner (design: library-catalog § Dedupe). Every comparator is a
 * total order, so the winner never depends on the order the roots were read (LIB-E19).
 */

export type Semver = { major: bigint; minor: bigint; patch: bigint }

/** Strict `MAJOR.MINOR.PATCH` digits only; a pre-release, build tag or leading `v` is not semver (S16). */
export function parseSemver(version: string | null): Semver | null {
  const m = version === null ? null : /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  if (!m) return null
  return { major: BigInt(m[1] ?? '0'), minor: BigInt(m[2] ?? '0'), patch: BigInt(m[3] ?? '0') }
}

function cmpBig(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function cmpNum(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Ordinal (code unit) comparison: locale-independent. */
export function cmpOrdinal(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Epoch ms of a parsable `lastUpdated`, else null (an unparsable value counts as absent, S16). */
export function parseTimestamp(value: string | null): number | null {
  if (value === null) return null
  const t = Date.parse(value)
  return Number.isNaN(t) ? null : t
}

export type PluginCandidate = {
  version: string | null
  lastUpdated: string | null
  /** 0 = installed, then extra dirs in env order (1, 2, ...). */
  rootOrder: number
  mtimeMs: number
  path: string
}

/** Negative when `a` is newer (sorts first). */
export function comparePlugins(a: PluginCandidate, b: PluginCandidate): number {
  const sa = parseSemver(a.version)
  const sb = parseSemver(b.version)
  if ((sa === null) !== (sb === null)) return sa === null ? 1 : -1
  if (sa && sb) {
    const bySemver = cmpBig(sb.major, sa.major) || cmpBig(sb.minor, sa.minor) || cmpBig(sb.patch, sa.patch)
    if (bySemver) return bySemver
  }
  const ta = parseTimestamp(a.lastUpdated)
  const tb = parseTimestamp(b.lastUpdated)
  if ((ta === null) !== (tb === null)) return ta === null ? 1 : -1
  if (ta !== null && tb !== null && ta !== tb) return cmpNum(tb, ta)
  return cmpNum(a.rootOrder, b.rootOrder) || cmpNum(b.mtimeMs, a.mtimeMs) || cmpOrdinal(a.path, b.path)
}

export type SkillCandidate = {
  mtimeMs: number
  /** 0 = `~/.claude/skills`, 1 = `skills/synced`. */
  rootOrder: number
  path: string
}

/** Negative when `a` is newer (S15): later SKILL.md mtime, then root order, then path. */
export function compareSkills(a: SkillCandidate, b: SkillCandidate): number {
  return cmpNum(b.mtimeMs, a.mtimeMs) || cmpNum(a.rootOrder, b.rootOrder) || cmpOrdinal(a.path, b.path)
}

/** The first element of the total order; undefined for an empty list. */
export function newest<T>(list: readonly T[], compare: (a: T, b: T) => number): T | undefined {
  let best: T | undefined
  for (const item of list) if (best === undefined || compare(item, best) < 0) best = item
  return best
}

/** Project paths that differ only by slash style or letter case are one project (E21). */
export function normalizeProjectPath(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase()
}

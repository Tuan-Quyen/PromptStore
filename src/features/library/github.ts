/**
 * Reads every plugin of a public GitHub repository in the browser (design: library-manual-list, "GitHub repo", T16).
 * Two REST calls (default branch, one recursive git tree) find the plugins; only the files the builders need are
 * then read from raw.githubusercontent.com. No token, cookie or referrer is sent. The result is `PluginSource[]`
 * (+ rows that cannot be added and a note); the item logic stays in `shared/libraryFiles.ts`. No file body is kept.
 */
import { LIBRARY_MAX_FILE_BYTES, LIBRARY_MAX_REPO_FILES, LIBRARY_MAX_REPO_PLUGINS, LIBRARY_NAME } from '@shared/library'
import { cutLabel, type PluginSource, type VFile } from '@shared/libraryFiles'
import { TOO_LARGE, type Refused } from './dropFiles'

export const MSG_BAD_URL = 'Paste a github.com repository URL'
export const MSG_NOT_FOUND = 'Repository not found or it is private'
export const MSG_BRANCH_SLASH = 'Branch names with / are not supported: use the default branch URL'
export const MSG_NO_PLUGIN = 'No plugin found at this address'
export const MSG_OFFLINE = "Couldn't reach GitHub"
export const MSG_LIMIT = 'GitHub limit reached, try again later'
const OTHER_REPO = 'In another repository: paste its URL'
const NO_FOLDER = 'Folder not found in this repository'
const NOTHING_HERE = 'Nothing to add in this folder'

export type GithubErrorKind = 'bad-url' | 'not-found' | 'rate-limit' | 'offline' | 'no-plugin' | 'aborted'
/** One failure = one message (`message`); `retry` = show a Retry button. `aborted` = the dialog closed: show nothing. */
export class GithubError extends Error {
  constructor(
    readonly kind: GithubErrorKind,
    message: string,
  ) {
    super(message)
    this.name = 'GithubError'
  }
  get retry(): boolean {
    return this.kind === 'offline'
  }
}

/** `plugins` = what to add; `invalid` = roots or files that cannot be added; `note` = a cap cut the read. */
export type GithubRead = {
  plugins: PluginSource[]
  invalid: Refused[]
  note: string | null
}

export type RepoAddress = {
  owner: string
  repo: string
  ref: string | null
  path: string
}

const PART = /^[A-Za-z0-9_.-]{1,100}$/
const TIMEOUT_MS = 15_000
const IN_FLIGHT = 6
const API = 'https://api.github.com'
const RAW = 'https://raw.githubusercontent.com'

/** `https://github.com/<owner>/<repo>` or `…/tree/<ref>/<path>`; anything else is refused before any request. */
export function parseRepoUrl(input: string): RepoAddress | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.username || url.password || url.port) return null
  const parts = url.pathname.split('/').filter((p) => p !== '')
  const [owner, rawRepo, kind, ref, ...rest] = parts
  const repo = rawRepo?.replace(/\.git$/i, '')
  if (owner === undefined || repo === undefined || !PART.test(owner) || !PART.test(repo)) return null
  if (kind === undefined) return { owner, repo, ref: null, path: '' }
  if (kind !== 'tree' || ref === undefined) return null
  let segments: string[]
  try {
    segments = [ref, ...rest].map(decodeURIComponent)
  } catch {
    return null
  }
  const [r, ...p] = segments
  if (r === undefined || segments.some((s) => s === '' || s === '.' || s.includes('..') || s.includes('/') || s.includes('\\'))) return null
  return { owner, repo, ref: r, path: p.join('/') }
}

const hhmm = (epochSeconds: number) => {
  const d = new Date(epochSeconds * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function limitMessage(res: Response): string {
  const reset = Number(res.headers.get('x-ratelimit-reset'))
  return Number.isFinite(reset) && reset > 0 ? `GitHub limit reached, try again at ${hhmm(reset)}` : MSG_LIMIT
}

/**
 * One GET: no credentials, no referrer, 15 s timeout, aborted with the caller's signal. The timer and the abort cover
 * `read` (the body) too. Throws `GithubError`.
 */
async function request<T>(
  url: string,
  signal: AbortSignal | undefined,
  notFound: GithubError | null,
  read: (res: Response) => Promise<T>,
): Promise<T> {
  if (signal?.aborted) throw new GithubError('aborted', 'Cancelled')
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  const onAbort = () => ctl.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const res = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctl.signal,
    })
    if (!res.ok) {
      if ((res.status === 403 || res.status === 429) && (res.status === 429 || res.headers.get('x-ratelimit-remaining') === '0')) {
        throw new GithubError('rate-limit', limitMessage(res))
      }
      if (res.status === 404 && notFound) throw notFound
      throw new GithubError('offline', MSG_OFFLINE)
    }
    return await read(res)
  } catch (e) {
    if (e instanceof GithubError) throw e
    throw signal?.aborted ? new GithubError('aborted', 'Cancelled') : new GithubError('offline', MSG_OFFLINE)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

const getJson = (url: string, signal: AbortSignal | undefined, notFound: GithubError | null): Promise<unknown> =>
  request(url, signal, notFound, (res) => res.json() as Promise<unknown>)

/** The body of a raw file; null when it is over `LIBRARY_MAX_FILE_BYTES` (content-length when present, else the text). */
const getRaw = (url: string, signal: AbortSignal | undefined): Promise<string | null> =>
  request(url, signal, null, async (res) => {
    if (Number(res.headers.get('content-length')) > LIBRARY_MAX_FILE_BYTES) return null
    const body = await res.text()
    return new TextEncoder().encode(body).length > LIBRARY_MAX_FILE_BYTES ? null : body
  })

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

type Entry = { path: string; size: number }
const NOT_FOUND = new GithubError('not-found', MSG_NOT_FOUND)
const NO_BRANCH = new GithubError('not-found', MSG_BRANCH_SLASH)

function entriesOf(body: unknown): { files: Entry[]; truncated: boolean } {
  if (!isObj(body) || !Array.isArray(body['tree'])) throw new GithubError('offline', MSG_OFFLINE)
  const files: Entry[] = []
  for (const e of body['tree'] as unknown[]) {
    if (isObj(e) && e['type'] === 'blob' && typeof e['path'] === 'string') {
      files.push({
        path: e['path'],
        size: typeof e['size'] === 'number' ? e['size'] : 0,
      })
    }
  }
  return { files, truncated: body['truncated'] === true }
}

const join = (...parts: string[]) => parts.filter((p) => p !== '').join('/')
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/')
const base = (p: string) => p.split('/').pop() ?? p

/** A marketplace `source` that is a folder of this repository, as a repo path; null = another repository; false = not a folder here. */
function localRoot(source: unknown, dir: string, pluginRoot: string): string | null | false {
  if (typeof source !== 'string') return null
  const relative = source === '.' || source.startsWith('./') || (pluginRoot !== '' && !/[:@]/.test(source))
  if (!relative) return null
  const segments = [...(source.startsWith('./') || source === '.' ? [] : pluginRoot.split('/')), ...source.split('/')].filter(
    (s) => s !== '' && s !== '.',
  )
  if (segments.some((s) => s === '..' || s.includes('\\'))) return false
  return join(dir, ...segments)
}

type Root = { path: string; entryName: string | null }

/** Reads `items` with at most `IN_FLIGHT` requests running; results keep their order. The first error stops the rest. */
async function pool<T, R>(items: T[], signal: AbortSignal | undefined, run: (item: T, signal: AbortSignal) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length)
  const stop = new AbortController()
  const onAbort = () => stop.abort()
  signal?.addEventListener('abort', onAbort)
  let next = 0
  const worker = async () => {
    try {
      for (let i = next++; i < items.length && !stop.signal.aborted; i = next++) out[i] = await run(items[i] as T, stop.signal)
    } catch (e) {
      stop.abort()
      throw e
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(IN_FLIGHT, items.length) }, worker))
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
  return out
}

/** The only files of a plugin root that are read. */
const wantedUnder = (rel: string): boolean =>
  /^(?:\.claude-plugin\/plugin\.json|\.mcp\.json|commands\/[^/]+\.md|skills\/[^/]+\/SKILL\.md)$/i.test(rel)

/**
 * Every plugin of the repository at `input` (or of the `/tree/<ref>/<path>` folder). Throws `GithubError`
 * (one message per failure, nothing partial). `signal` aborts every request (the dialog closed).
 */
export async function readGithubRepo(input: string, signal?: AbortSignal): Promise<GithubRead> {
  const addr = parseRepoUrl(input)
  if (!addr) throw new GithubError('bad-url', MSG_BAD_URL)
  const { owner, repo, path: scope } = addr
  const repoApi = `${API}/repos/${owner}/${repo}`

  // (1) default branch, unless the URL names a ref.
  let ref = addr.ref
  if (ref === null) {
    const body = await getJson(repoApi, signal, NOT_FOUND)
    ref = isObj(body) ? str(body['default_branch']) : null
    if (ref === null || ref === '') throw new GithubError('offline', MSG_OFFLINE)
  }
  // (2) the whole tree.
  // A ref with `/` is read as the first segment, so a 404 with a path in the URL may be that.
  const treeMissing = addr.ref !== null && scope !== '' ? NO_BRANCH : NOT_FOUND
  const tree = entriesOf(await getJson(`${repoApi}/git/trees/${encodeURIComponent(ref)}?recursive=1`, signal, treeMissing))
  const inScope = tree.files.filter((f) => scope === '' || f.path.startsWith(`${scope}/`))
  const sizes = new Map(inScope.map((f) => [f.path, f.size]))
  const hasDir = (dir: string) => tree.files.some((f) => dir === '' || f.path.startsWith(`${dir}/`))

  const invalid: Refused[] = []
  const notes: string[] = []
  if (tree.truncated) notes.push('The repository is too large to list completely: only part of it was read')

  const rawText = (path: string, sig: AbortSignal | undefined): Promise<string | null> =>
    getRaw(`${RAW}/${owner}/${repo}/${encodePath(ref)}/${encodePath(path)}`, sig)
  const tooLarge = (path: string) => (sizes.get(path) ?? 0) > LIBRARY_MAX_FILE_BYTES
  let fetched = 0

  // Discovery. (a) every plugin.json; (b) the marketplace.json of this address.
  const roots = new Map<string, Root>()
  const pluginJson = /(?:^|\/)\.claude-plugin\/plugin\.json$/
  for (const f of inScope) {
    if (!pluginJson.test(f.path)) continue
    const path = f.path.replace(/\/?\.claude-plugin\/plugin\.json$/, '')
    roots.set(path, { path, entryName: null })
  }
  const marketPath = join(scope, '.claude-plugin/marketplace.json')
  const hasMarket = sizes.has(marketPath)
  if (hasMarket) {
    if (tooLarge(marketPath)) invalid.push({ name: 'marketplace.json', reason: TOO_LARGE })
    else {
      fetched += 1
      const marketText = await rawText(marketPath, signal)
      let market: unknown
      try {
        market = marketText === null ? null : JSON.parse(marketText)
      } catch {
        market = null
      }
      const list = isObj(market) && Array.isArray(market['plugins']) ? (market['plugins'] as unknown[]) : null
      if (marketText === null) invalid.push({ name: 'marketplace.json', reason: TOO_LARGE })
      else if (list === null)
        invalid.push({
          name: 'marketplace.json',
          reason: "Can't read the file",
        })
      else {
        const meta = isObj(market) && isObj(market['metadata']) ? market['metadata'] : {}
        const pluginRoot = (str(meta['pluginRoot']) ?? '')
          .split('/')
          .filter((s) => s !== '' && s !== '.')
          .join('/')
        for (const entry of list) {
          if (!isObj(entry)) continue
          const entryName = str(entry['name'])
          const label = cutLabel(entryName ?? str(entry['source']) ?? 'plugin')
          const root = localRoot(entry['source'], scope, pluginRoot)
          if (root === null) invalid.push({ name: label, reason: OTHER_REPO })
          else if (root === false || !hasDir(root)) invalid.push({ name: label, reason: NO_FOLDER })
          else
            roots.set(root, {
              path: root,
              entryName: roots.get(root)?.entryName ?? entryName,
            })
        }
      }
    }
  }
  // (c) Neither found, but the address itself looks like a plugin folder: one plugin.
  if (roots.size === 0 && !hasMarket) {
    const rootsHere = inScope.some((f) =>
      /^(?:commands\/|skills\/|\.mcp\.json$)/.test(scope === '' ? f.path : f.path.slice(scope.length + 1)),
    )
    if (rootsHere) roots.set(scope, { path: scope, entryName: null })
  }
  if (roots.size === 0 && invalid.length === 0) throw new GithubError('no-plugin', MSG_NO_PLUGIN)

  // Caps: plugins, then files (marketplace.json counts as one).
  let picked = [...roots.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  if (picked.length > LIBRARY_MAX_REPO_PLUGINS) {
    picked = picked.slice(0, LIBRARY_MAX_REPO_PLUGINS)
    notes.push(`Only the first ${LIBRARY_MAX_REPO_PLUGINS} plugins were read`)
  }
  const want: { root: Root; rel: string; path: string }[] = []
  for (const root of picked) {
    const prefix = root.path === '' ? '' : `${root.path}/`
    const own = inScope
      .filter((f) => f.path.startsWith(prefix) && wantedUnder(f.path.slice(prefix.length)))
      .map((f) => ({ root, rel: f.path.slice(prefix.length), path: f.path }))
      .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
    for (const w of own) {
      if (tooLarge(w.path)) invalid.push({ name: base(w.path), reason: TOO_LARGE })
      else want.push(w)
    }
  }
  const room = LIBRARY_MAX_REPO_FILES - fetched
  if (want.length > room) {
    want.length = Math.max(room, 0)
    notes.push(`Only the first ${LIBRARY_MAX_REPO_FILES} files were read`)
  }

  // (3) raw files, a few at a time.
  const texts = await pool(want, signal, (w, sig) => rawText(w.path, sig))
  const byRoot = new Map<Root, VFile[]>()
  want.forEach((w, i) => {
    const body = texts[i]
    if (body === null || body === undefined) invalid.push({ name: base(w.path), reason: TOO_LARGE })
    else byRoot.set(w.root, [...(byRoot.get(w.root) ?? []), { path: w.rel, text: body }])
  })

  const plugins: PluginSource[] = []
  const taken = new Set<string>()
  for (const root of picked) {
    const files = byRoot.get(root) ?? []
    const folder = root.path === '' ? repo : base(root.path)
    const name = [nameInPluginJson(files), root.entryName, folder].find((n) => n !== null && LIBRARY_NAME.test(n)) ?? folder
    if (!LIBRARY_NAME.test(name)) invalid.push({ name: cutLabel(name), reason: "Name isn't valid" })
    else if (taken.has(name)) invalid.push({ name: cutLabel(name), reason: 'Duplicate plugin name' })
    else if (files.length === 0) invalid.push({ name, reason: NOTHING_HERE })
    else {
      taken.add(name)
      plugins.push({ name, files })
    }
  }
  if (plugins.length === 0 && invalid.length === 0) throw new GithubError('no-plugin', MSG_NO_PLUGIN)
  return { plugins, invalid, note: notes.length > 0 ? notes.join('. ') : null }
}

/** `name` of a fetched `.claude-plugin/plugin.json`, when it parses; the caller checks it against `LIBRARY_NAME`. */
function nameInPluginJson(files: VFile[]): string | null {
  const f = files.find((x) => x.path === '.claude-plugin/plugin.json')
  if (!f) return null
  try {
    const parsed: unknown = JSON.parse(f.text)
    return isObj(parsed) ? str(parsed['name']) : null
  } catch {
    return null
  }
}

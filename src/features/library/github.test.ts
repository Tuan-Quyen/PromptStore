import { afterEach, describe, expect, it, vi } from 'vitest'
import { LIBRARY_MAX_FILE_BYTES, LIBRARY_MAX_REPO_FILES, LIBRARY_MAX_REPO_PLUGINS } from '@shared/library'
import { GithubError, parseRepoUrl, readGithubRepo } from './github'

type Reply = {
  status?: number
  body?: unknown
  headers?: Record<string, string>
}
type Tree = { path: string; size?: number }[]

const repoJson = (branch = 'main'): Reply => ({
  body: { default_branch: branch },
})
const treeJson = (tree: Tree, truncated = false): Reply => ({
  body: {
    truncated,
    tree: tree.map((t) => ({ path: t.path, type: 'blob', size: t.size ?? 10 })),
  },
})

/** Fetch fake: `routes` maps a URL to a reply (raw files: text or JSON); anything else is a 404. Records every call. */
function fakeFetch(routes: Record<string, Reply | string>) {
  const calls: { url: string; init: RequestInit | undefined }[] = []
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    const r = routes[url]
    if (r === undefined) return new Response('', { status: 404 })
    if (typeof r === 'string') return new Response(r)
    const body = r.body === undefined ? '' : typeof r.body === 'string' ? r.body : JSON.stringify(r.body)
    return new Response(body, { status: r.status ?? 200, headers: r.headers })
  })
  vi.stubGlobal('fetch', fn)
  return { fn, calls }
}

const API = 'https://api.github.com/repos/acme/team-plugins'
const RAW = 'https://raw.githubusercontent.com/acme/team-plugins/main'
const URL_ = 'https://github.com/acme/team-plugins'
const cmd = (d: string) => `---\ndescription: ${d}\n---\nbody`

afterEach(() => vi.unstubAllGlobals())

const failure = async (p: Promise<unknown>): Promise<GithubError> => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  )
  expect(e).toBeInstanceOf(GithubError)
  return e as GithubError
}

describe('GitHub reader (LMAN-AC35, AC36, AC46)', () => {
  it('a repo URL lists every plugin from marketplace.json and plugin.json with two API calls, each failure one message', async () => {
    const { calls } = fakeFetch({
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson([
        { path: '.claude-plugin/marketplace.json' },
        { path: 'plugins/alpha/.claude-plugin/plugin.json' },
        { path: 'plugins/alpha/commands/hi.md' },
        { path: 'plugins/alpha/README.md' },
        { path: 'tools/beta/commands/go.md' },
        { path: 'tools/beta/skills/pdf/SKILL.md' },
        { path: 'tools/beta/.mcp.json' },
        { path: 'tools/beta/src/index.ts' },
      ]),
      [`${RAW}/.claude-plugin/marketplace.json`]: JSON.stringify({
        plugins: [
          { name: 'beta', source: './tools/beta' },
          { name: 'far', source: { source: 'github', repo: 'other/repo' } },
          { name: 'lost', source: './nowhere' },
        ],
      }),
      [`${RAW}/plugins/alpha/.claude-plugin/plugin.json`]: JSON.stringify({
        name: 'alpha-real',
      }),
      [`${RAW}/plugins/alpha/commands/hi.md`]: cmd('Say hi'),
      [`${RAW}/tools/beta/commands/go.md`]: cmd('Go'),
      [`${RAW}/tools/beta/skills/pdf/SKILL.md`]: cmd('Pdf'),
      [`${RAW}/tools/beta/.mcp.json`]: '{"mcpServers":{"db":{"command":"npx"}}}',
    })
    const out = await readGithubRepo(URL_)
    expect(out.plugins.map((p) => [p.name, p.files.map((f) => f.path)])).toEqual([
      ['alpha-real', ['.claude-plugin/plugin.json', 'commands/hi.md']],
      ['beta', ['.mcp.json', 'commands/go.md', 'skills/pdf/SKILL.md']],
    ])
    expect(out.invalid).toEqual([
      { name: 'far', reason: 'In another repository: paste its URL' },
      { name: 'lost', reason: 'Folder not found in this repository' },
    ])
    expect(out.note).toBeNull()
    // Two REST calls; the rest go to raw only for the wanted files (marketplace + 2 + 3 plugin files + plugin.json).
    expect(calls.filter((c) => c.url.startsWith('https://api.github.com/')).map((c) => c.url)).toEqual([
      API,
      `${API}/git/trees/main?recursive=1`,
    ])
    expect(calls.filter((c) => c.url.startsWith(RAW))).toHaveLength(6)
    expect(calls.map((c) => c.url)).not.toContain(`${RAW}/plugins/alpha/README.md`)
    for (const c of calls)
      expect(c.init).toMatchObject({
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
    expect(
      calls.every(
        (c) =>
          !JSON.stringify(c.init?.headers ?? {})
            .toLowerCase()
            .includes('authorization'),
      ),
    ).toBe(true)

    // Each failure is one message.
    const bad = await failure(readGithubRepo('https://example.com/acme/x'))
    expect([bad.kind, bad.message, bad.retry]).toEqual(['bad-url', 'Paste a github.com repository URL', false])

    fakeFetch({ [API]: { status: 404 } })
    expect((await failure(readGithubRepo(URL_))).message).toBe('Repository not found or it is private')

    fakeFetch({
      [API]: {
        status: 403,
        headers: {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': '1800000000',
        },
      },
    })
    const d = new Date(1800000000 * 1000)
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    expect((await failure(readGithubRepo(URL_))).message).toBe(`GitHub limit reached, try again at ${hhmm}`)

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const off = await failure(readGithubRepo(URL_))
    expect([off.kind, off.message, off.retry]).toEqual(['offline', "Couldn't reach GitHub", true])

    fakeFetch({
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson([{ path: 'README.md' }, { path: 'src/a.ts' }]),
    })
    expect((await failure(readGithubRepo(URL_))).message).toBe('No plugin found at this address')
  })

  it('a /tree/<ref>/<path> URL gives that one plugin and skips the default-branch call', async () => {
    const { calls } = fakeFetch({
      [`${API}/git/trees/dev?recursive=1`]: treeJson([
        { path: 'alpha/.claude-plugin/plugin.json' },
        { path: 'alpha/commands/a.md' },
        { path: 'beta/.claude-plugin/plugin.json' },
        { path: 'beta/commands/b.md' },
      ]),
      'https://raw.githubusercontent.com/acme/team-plugins/dev/beta/.claude-plugin/plugin.json': '{"name":"beta"}',
      'https://raw.githubusercontent.com/acme/team-plugins/dev/beta/commands/b.md': cmd('B'),
    })
    const out = await readGithubRepo(`${URL_}/tree/dev/beta`)
    expect(out.plugins.map((p) => p.name)).toEqual(['beta'])
    expect(calls.map((c) => c.url)).toEqual([
      `${API}/git/trees/dev?recursive=1`,
      'https://raw.githubusercontent.com/acme/team-plugins/dev/beta/.claude-plugin/plugin.json',
      'https://raw.githubusercontent.com/acme/team-plugins/dev/beta/commands/b.md',
    ])
  })

  it('a repo with commands/ or skills/ at the root and no manifest is one plugin named after the repo', async () => {
    fakeFetch({
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson([{ path: 'commands/x.md' }, { path: 'docs/a.md' }]),
      [`${RAW}/commands/x.md`]: cmd('X'),
    })
    const out = await readGithubRepo(URL_)
    expect(out.plugins).toEqual([
      {
        name: 'team-plugins',
        files: [{ path: 'commands/x.md', text: cmd('X') }],
      },
    ])
  })

  it('marketplace entries resolve under metadata.pluginRoot and name the plugin when plugin.json does not', async () => {
    fakeFetch({
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson([{ path: '.claude-plugin/marketplace.json' }, { path: 'pkgs/fmt/commands/f.md' }]),
      [`${RAW}/.claude-plugin/marketplace.json`]: JSON.stringify({
        metadata: { pluginRoot: './pkgs' },
        plugins: [{ name: 'formatter', source: 'fmt' }],
      }),
      [`${RAW}/pkgs/fmt/commands/f.md`]: cmd('F'),
    })
    const out = await readGithubRepo(URL_)
    expect(out.plugins.map((p) => p.name)).toEqual(['formatter'])
  })

  it('rejects an invalid or duplicate plugin name as a row, never as a plugin', async () => {
    fakeFetch({
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson([
        { path: 'a/.claude-plugin/plugin.json' },
        { path: 'b/.claude-plugin/plugin.json' },
        { path: 'c/.claude-plugin/plugin.json' },
      ]),
      [`${RAW}/a/.claude-plugin/plugin.json`]: '{"name":"same"}',
      [`${RAW}/b/.claude-plugin/plugin.json`]: '{"name":"same"}',
      [`${RAW}/c/.claude-plugin/plugin.json`]: '{"name":"!!bad"}',
    })
    const out = await readGithubRepo(URL_)
    expect(out.plugins.map((p) => p.name)).toEqual(['same', 'c'])
    expect(out.invalid).toEqual([{ name: 'same', reason: 'Duplicate plugin name' }])
  })

  it('does not fetch a file over 100 KB and lists it as too large', async () => {
    const { calls } = fakeFetch({
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson([
        { path: 'p/.claude-plugin/plugin.json' },
        { path: 'p/commands/big.md', size: LIBRARY_MAX_FILE_BYTES + 1 },
        { path: 'p/commands/ok.md', size: LIBRARY_MAX_FILE_BYTES },
      ]),
      [`${RAW}/p/.claude-plugin/plugin.json`]: '{}',
      [`${RAW}/p/commands/ok.md`]: cmd('ok'),
    })
    const out = await readGithubRepo(URL_)
    expect(out.invalid).toEqual([{ name: 'big.md', reason: 'File too large (max 100 KB)' }])
    expect(calls.map((c) => c.url)).not.toContain(`${RAW}/p/commands/big.md`)
    expect(out.plugins[0]?.files.map((f) => f.path)).toEqual(['.claude-plugin/plugin.json', 'commands/ok.md'])
  })

  it('reads at most 50 plugins and 300 files and says so; a truncated tree adds a note', async () => {
    const many = Array.from({ length: LIBRARY_MAX_REPO_PLUGINS + 5 }, (_, i) => `p${String(i).padStart(2, '0')}`)
    const routes: Record<string, Reply | string> = { [API]: repoJson() }
    for (const n of many) routes[`${RAW}/${n}/commands/c.md`] = cmd(n)
    routes[`${API}/git/trees/main?recursive=1`] = treeJson(
      many.map((n) => ({ path: `${n}/.claude-plugin/plugin.json` })).concat(many.map((n) => ({ path: `${n}/commands/c.md` }))),
      true,
    )
    for (const n of many) routes[`${RAW}/${n}/.claude-plugin/plugin.json`] = '{}'
    const { calls } = fakeFetch(routes)
    const out = await readGithubRepo(URL_)
    expect(out.plugins).toHaveLength(LIBRARY_MAX_REPO_PLUGINS)
    expect(out.note).toContain(`Only the first ${LIBRARY_MAX_REPO_PLUGINS} plugins were read`)
    expect(out.note).toContain('too large to list completely')
    expect(calls.filter((c) => c.url.startsWith(RAW))).toHaveLength(LIBRARY_MAX_REPO_PLUGINS * 2)

    const files = Array.from({ length: LIBRARY_MAX_REPO_FILES + 20 }, (_, i) => `commands/c${String(i).padStart(3, '0')}.md`)
    const r2: Record<string, Reply | string> = {
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson(files.map((path) => ({ path }))),
    }
    for (const f of files) r2[`${RAW}/${f}`] = cmd(f)
    const second = fakeFetch(r2)
    const out2 = await readGithubRepo(URL_)
    expect(out2.plugins[0]?.files).toHaveLength(LIBRARY_MAX_REPO_FILES)
    expect(out2.note).toBe(`Only the first ${LIBRARY_MAX_REPO_FILES} files were read`)
    expect(second.calls.filter((c) => c.url.startsWith(RAW))).toHaveLength(LIBRARY_MAX_REPO_FILES)
  })

  it('aborts when the signal fires (before and during the fetch)', async () => {
    const ctl = new AbortController()
    ctl.abort()
    const { fn } = fakeFetch({})
    expect((await failure(readGithubRepo(URL_, ctl.signal))).kind).toBe('aborted')
    expect(fn).not.toHaveBeenCalled()

    const live = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_u: string, init: RequestInit) =>
          new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')))),
      ),
    )
    const pending = failure(readGithubRepo(URL_, live.signal))
    live.abort()
    expect((await pending).kind).toBe('aborted')
  })

  it('abort and timeout also cut the body read', async () => {
    const hang = (init?: RequestInit) =>
      new Response(
        new ReadableStream({
          start(c) {
            init?.signal?.addEventListener('abort', () => c.error(new DOMException('x', 'AbortError')))
          },
        }),
      )
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => hang(init)))
    const live = new AbortController()
    const pending = failure(readGithubRepo(URL_, live.signal))
    await new Promise((r) => setTimeout(r, 20))
    live.abort()
    expect((await pending).kind).toBe('aborted')

    vi.useFakeTimers()
    try {
      const slow = failure(readGithubRepo(URL_))
      await vi.advanceTimersByTimeAsync(15_001)
      expect((await slow).kind).toBe('offline')
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops reading files at the first failure', async () => {
    const files = Array.from({ length: 30 }, (_, i) => `commands/c${String(i).padStart(2, '0')}.md`)
    const routes: Record<string, Reply | string> = {
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson(files.map((path) => ({ path }))),
    }
    for (const f of files.slice(1)) routes[`${RAW}/${f}`] = cmd(f)
    routes[`${RAW}/${files[0]}`] = { status: 500 }
    const { calls } = fakeFetch(routes)
    expect((await failure(readGithubRepo(URL_))).kind).toBe('offline')
    await new Promise((r) => setTimeout(r, 20))
    expect(calls.filter((c) => c.url.startsWith(RAW)).length).toBeLessThan(files.length)
  })

  it('drops a file whose fetched text or content-length is over the cap, whatever the tree said', async () => {
    const { calls } = fakeFetch({
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson([
        { path: 'commands/liar.md', size: 5 },
        { path: 'commands/declared.md' },
        { path: 'commands/ok.md' },
      ]),
      [`${RAW}/commands/liar.md`]: 'x'.repeat(LIBRARY_MAX_FILE_BYTES + 1),
      [`${RAW}/commands/declared.md`]: { body: 'tiny', headers: { 'content-length': String(LIBRARY_MAX_FILE_BYTES + 1) } },
      [`${RAW}/commands/ok.md`]: cmd('ok'),
    })
    const out = await readGithubRepo(URL_)
    expect(out.invalid).toEqual([
      { name: 'declared.md', reason: 'File too large (max 100 KB)' },
      { name: 'liar.md', reason: 'File too large (max 100 KB)' },
    ])
    expect(out.plugins[0]?.files.map((f) => f.path)).toEqual(['commands/ok.md'])
    expect(calls.length).toBeGreaterThan(0)
  })

  it('cuts a marketplace label from third-party text to 128 characters', async () => {
    fakeFetch({
      [API]: repoJson(),
      [`${API}/git/trees/main?recursive=1`]: treeJson([{ path: '.claude-plugin/marketplace.json' }]),
      [`${RAW}/.claude-plugin/marketplace.json`]: JSON.stringify({ plugins: [{ name: 'n'.repeat(500), source: './nowhere' }] }),
    })
    const out = await readGithubRepo(URL_)
    expect(out.invalid).toHaveLength(1)
    expect(out.invalid[0]?.name).toHaveLength(128)
    expect(out.invalid[0]?.name.endsWith('…')).toBe(true)
  })

  it('a branch name with / is explained, not reported as a private repository', async () => {
    fakeFetch({})
    const e = await failure(readGithubRepo(`${URL_}/tree/feature/x/plugin`))
    expect(e.kind).toBe('not-found')
    expect(e.message).toBe('Branch names with / are not supported: use the default branch URL')
    fakeFetch({})
    expect((await failure(readGithubRepo(`${URL_}/tree/nope`))).message).toBe('Repository not found or it is private')
  })

  it('a 429 without reset headers still gives the limit message, and any other status is "Couldn\'t reach GitHub"', async () => {
    fakeFetch({ [API]: { status: 429 } })
    expect((await failure(readGithubRepo(URL_))).message).toBe('GitHub limit reached, try again later')
    fakeFetch({ [API]: { status: 500 } })
    expect((await failure(readGithubRepo(URL_))).message).toBe("Couldn't reach GitHub")
  })
})

describe('parseRepoUrl', () => {
  it('accepts a repo or tree URL on github.com only', () => {
    expect(parseRepoUrl('https://github.com/acme/team-plugins')).toEqual({
      owner: 'acme',
      repo: 'team-plugins',
      ref: null,
      path: '',
    })
    expect(parseRepoUrl('https://github.com/acme/team-plugins.git/')).toMatchObject({ repo: 'team-plugins' })
    expect(parseRepoUrl('https://github.com/acme/r/tree/main/a/b')).toEqual({
      owner: 'acme',
      repo: 'r',
      ref: 'main',
      path: 'a/b',
    })
    for (const bad of [
      '',
      'github.com/acme/r',
      'http://github.com/acme/r',
      'https://github.com.evil.io/acme/r',
      'https://x@github.com/acme/r',
      'https://github.com/acme',
      'https://github.com/acme/r/blob/main/a',
      'https://github.com/acme/r/tree/main/a%5Cb',
      'https://github.com/a cme/r',
      'https://github.com/acme/r/tree/main/a%2Fb',
      'https://github.com/acme/r/tree/feat%2Fx/a',
      'https://github.com/acme/r/tree/main/a%2F..%2Fb',
      'https://github.com/acme/r/tree/%2E%2E/a',
      'https://github.com/acme/r/tree/main/a..b',
    ]) {
      expect(parseRepoUrl(bad), bad).toBeNull()
    }
  })
})

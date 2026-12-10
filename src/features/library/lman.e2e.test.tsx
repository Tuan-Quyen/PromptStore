import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { createApp } from '../../../bridge/src/app'
import { scanLibrary } from '../../../bridge/src/library/scan'
import type { LibraryRow } from './model'

// LMAN feature E2E (story library-manual-list). REAL: the app routes + Providers + Layout, LibraryPage and its
// dialogs, hooks, model, `src/lib/bridge.ts`, and the bridge `createApp` (guard chain, /api/library/scan,
// /api/settings, scanner) reading a temp home on disk.
// PATCHED: (1) `@/features/library/api` (the whole module, so the real PostgREST calls, incl. the upsert with
// ignoreDuplicates, are NOT exercised) is an in-memory `library_items` table that enforces the identity key
// type+plugin+name and throws `{ code: '23505' }` like PostgREST; (2) `@/lib/supabase` is the `fakeSupabase`
// double (session + prompts + categories); (3) `fetch` to 127.0.0.1:8799 is routed into `createApp(...).request`
// (no socket); the Claude CLI health check is stubbed; (4) sonner is a spy. No real network, no hosted database.

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const lib = vi.hoisted(() => ({ rows: [] as LibraryRow[], writes: [] as unknown[], seq: 0 }))
vi.mock('@/features/library/api', () => {
  type Draft = Pick<LibraryRow, 'type' | 'plugin' | 'name' | 'description' | 'transport'>
  const key = (r: Pick<Draft, 'type' | 'plugin' | 'name'>) => `${r.type}|${r.plugin}|${r.name}`
  const insert = (d: Draft): LibraryRow => {
    const row: LibraryRow = {
      id: `row-${++lib.seq}`,
      type: d.type,
      plugin: d.plugin,
      name: d.name,
      description: d.description,
      transport: d.transport,
    }
    lib.rows = [...lib.rows, row]
    return row
  }
  return {
    list: vi.fn(async () => lib.rows.map((r) => ({ ...r }))),
    // Merge upsert on the identity (the real `saveItems`): a new row is inserted, an existing one keeps its id and takes the sent columns.
    saveItems: vi.fn(async (drafts: Draft[]) => {
      lib.writes.push(...drafts)
      return drafts.map((d) => {
        const old = lib.rows.find((r) => key(r) === key(d))
        if (!old) return insert(d)
        const next = { ...old, ...d }
        lib.rows = lib.rows.map((r) => (r.id === old.id ? next : r))
        return next
      })
    }),
    importItems: vi.fn(async (drafts: Draft[]) => {
      lib.writes.push(...drafts)
      const added: LibraryRow[] = []
      for (const d of drafts) if (!lib.rows.some((r) => key(r) === key(d))) added.push(insert(d))
      return added
    }),
    removeItems: vi.fn(async (ids: string[]) => {
      lib.rows = lib.rows.filter((r) => !ids.includes(r.id))
      return { deleted: ids, failed: [] }
    }),
  }
})

const TOKEN = 'e2e-bridge-token-0123456789abcdef0123456789'
const PORT = 8799
const BRIDGE = `http://127.0.0.1:${PORT}`
const SECRETS = ['ARGSECRET', 'ENVSECRET', 'URLSECRET', 'HDRSECRET', 'ARGSECRET2', 'ENVSECRET2']

let home = ''
let bridgeApp: ReturnType<typeof createApp>
let bridgeDown = false
/** Every bridge path requested and every response body, for the secret sweep. */
let traffic: string[] = []

const fm = (description: string, name?: string) => `---\n${name ? `name: ${name}\n` : ''}description: ${description}\n---\nbody`
const put = (file: string, content: string | object) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}

beforeAll(() => {
  home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lman-e2e-')))
  const claude = (...p: string[]) => path.join(home, '.claude', ...p)
  const cache = (rel: string) => claude('plugins', 'cache', rel)
  const acme = cache('mk/acme/1.0.0')
  put(path.join(acme, '.claude-plugin', 'plugin.json'), { name: 'acme' })
  put(path.join(acme, 'commands', 'ship.md'), fm('Ship it'))
  put(path.join(acme, 'skills', 'lint', 'SKILL.md'), fm('Lint things', 'lint'))
  put(path.join(acme, '.mcp.json'), { mcpServers: { 'acme-conn': { command: 'node', args: ['--token', 'ARGSECRET'], env: { K: 'ENVSECRET' } } } })
  const proj = cache('mk/projplug/1.0.0')
  put(path.join(proj, '.claude-plugin', 'plugin.json'), { name: 'projplug' })
  put(path.join(proj, 'commands', 'projcmd.md'), fm('Project only'))
  put(claude('plugins', 'installed_plugins.json'), {
    version: 2,
    plugins: {
      'acme@mk': [{ scope: 'user', installPath: acme }],
      'projplug@mk': [{ scope: 'project', projectPath: '/some/project', installPath: proj }],
    },
  })
  put(claude('skills', 'pdf', 'SKILL.md'), fm('Read PDFs', 'pdf'))
  put(path.join(home, '.claude.json'), {
    mcpServers: {
      github: { type: 'http', url: 'https://mcp.example.com/p?key=URLSECRET', headers: { Authorization: 'Bearer HDRSECRET' } },
      localsrv: { command: 'npx', args: ['ARGSECRET2'], env: { TOKEN: 'ENVSECRET2' } },
    },
    projects: { '/some/project': { mcpServers: { projsrv: { command: 'x', env: { P: 'ENVSECRET' } } } } },
  })
  bridgeApp = createApp({
    token: TOKEN,
    allowed: parseAllowedOrigin('http://localhost:5173'),
    port: PORT,
    checkClaude: async () => ({ available: true, version: '2.1.0' }),
    libraryScan: () => scanLibrary({ claudeHome: home }),
  })
})
afterAll(() => rmSync(home, { recursive: true, force: true }))

/** A fake GitHub: `repo.files` is the repository (path -> text); `repo.status` forces an answer on the first API call. */
const repo = { files: {} as Record<string, string>, status: 0, headers: {} as Record<string, string>, calls: [] as { url: string; init?: RequestInit }[] }
const ghJson = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
async function github(url: string, init?: RequestInit): Promise<Response> {
  repo.calls.push({ url, init })
  if (repo.status !== 0) return ghJson({ message: 'x' }, repo.status, repo.headers)
  const api = /^https:\/\/api\.github\.com\/repos\/acme\/team-plugins(\/.*)?$/.exec(url)
  if (api) {
    const rest = api[1] ?? ''
    if (rest === '') return ghJson({ default_branch: 'main' })
    if (rest.startsWith('/git/trees/')) {
      return ghJson({ truncated: false, tree: Object.entries(repo.files).map(([path, text]) => ({ type: 'blob', path, size: text.length })) })
    }
  }
  const raw = /^https:\/\/raw\.githubusercontent\.com\/acme\/team-plugins\/main\/(.+)$/.exec(url)
  const text = raw ? repo.files[decodeURIComponent(raw[1]!)] : undefined
  return text === undefined ? ghJson({ message: 'Not Found' }, 404) : new Response(text)
}

const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  if (url.startsWith('https://api.github.com/') || url.startsWith('https://raw.githubusercontent.com/')) return github(url, init)
  if (!url.startsWith(BRIDGE)) throw new Error(`unexpected fetch ${url}`)
  if (bridgeDown) throw new TypeError('Failed to fetch')
  const rest = url.slice(BRIDGE.length)
  const headers = { ...(init?.headers as Record<string, string> | undefined), host: `127.0.0.1:${PORT}` }
  traffic.push(`${init?.method ?? 'GET'} ${rest}`)
  const res = await bridgeApp.request(rest, { ...init, headers })
  traffic.push(await res.clone().text())
  return res
})

beforeEach(() => {
  lib.rows = []
  lib.writes = []
  lib.seq = 0
  bridgeDown = false
  traffic = []
  repo.files = {}
  repo.status = 0
  repo.headers = {}
  repo.calls = []
  fetchStub.mockClear()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  document.cookie = 'sidebar_state=; max-age=0; path=/'
  localStorage.setItem('promptstore.bridge', JSON.stringify({ url: BRIDGE, token: TOKEN }))
  vi.stubGlobal('fetch', fetchStub)
})
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem('promptstore.bridge')
})

/** The app exactly as `hosted.test.tsx` mounts it: fresh modules after the build-flag stub, real routes + Providers. */
async function load(bridge: boolean) {
  vi.stubGlobal('__BRIDGE_ENABLED__', bridge)
  vi.resetModules()
  // Re-register so the factory runs against the fresh module registry (same fakeSupabase as the prompts double).
  vi.doMock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
  const [{ routes }, { Providers }, auth, prompts] = await Promise.all([
    import('@/app/router'),
    import('@/app/providers'),
    import('@/features/auth/fakeSupabase'),
    import('@/features/prompts/fakePromptsDb'),
  ])
  auth.fakeSupabase.reset()
  const db = prompts.createFakePromptsDb()
  db.install()
  auth.fakeSupabase.initialSession = auth.makeSession(auth.ADMIN_EMAIL)
  return {
    db,
    render(url: string) {
      const router = createMemoryRouter(routes, { initialEntries: [url] })
      render(
        <Providers>
          <RouterProvider router={router} />
        </Providers>,
      )
      return router
    },
  }
}

/** Bridge requests other than the health badge's poll. */
const bridgeCalls = () => traffic.filter((t) => /^[A-Z]+ \/api\/(?!health)/.test(t))
const bodyText = () => document.body.textContent ?? ''
const confirmDelete = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete from Library' }))

async function openAdd(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Add item' }))
  return screen.findByRole('dialog', { name: 'Add item' })
}


// ---- drop helpers: fake `webkitGetAsEntry` entries (the browser API is not in jsdom) -------------------------------
type Tree = { [name: string]: string | Tree }
function entryOf(name: string, node: string | Tree, parent: string): FileSystemEntry {
  const fullPath = `${parent}/${name}`
  if (typeof node === 'string') {
    return {
      isFile: true,
      isDirectory: false,
      name,
      fullPath,
      file: (ok: (f: File) => void) => ok(new File([node], name)),
    } as unknown as FileSystemEntry
  }
  const children = Object.entries(node).map(([n, v]) => entryOf(n, v, fullPath))
  return {
    isFile: false,
    isDirectory: true,
    name,
    fullPath,
    createReader: () => {
      let done = false
      return {
        readEntries: (ok: (e: FileSystemEntry[]) => void) => {
          ok(done ? [] : children)
          done = true
        },
      }
    },
  } as unknown as FileSystemEntry
}
/** Drops `tree` (top-level names = what the user dragged) on the zone of the open Add dialog. */
function drop(dialog: HTMLElement, tree: Tree) {
  const items = Object.entries(tree).map(([n, v]) => {
    const entry = entryOf(n, v, '')
    return { kind: 'file', webkitGetAsEntry: () => entry, getAsFile: () => null }
  })
  fireEvent.drop(within(dialog).getByRole('group', { name: 'Drop zone' }), { dataTransfer: { items } })
}
const fmd = (name: string | null, description: string | null) =>
  `---\n${name ? `name: ${name}\n` : ''}${description ? `description: ${description}\n` : ''}---\nbody`
const SKILL_DIR = (name: string, description: string) => ({ [name]: { 'SKILL.md': fmd(name, description) } })

async function chooseType(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, type: 'Plugin' | 'Skill' | 'MCP') {
  await user.click(within(dialog).getByRole('radio', { name: type }))
}
const addButton = (dialog: HTMLElement, n: number) => within(dialog).getByRole('button', { name: `Add ${n} ${n === 1 ? 'item' : 'items'}` })
const closed = () => waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add item' })).not.toBeInTheDocument())

/** Collects everything the app logs, so a secret in a log line is caught. */
function spyConsole() {
  const seen: string[] = []
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void seen.push(args.map(String).join(' ')))
  }
  return seen
}
const MCP_SECRETS = ['DBARGSECRET', 'DBENVSECRET', 'DOCSURLSECRET', 'DOCSHDRSECRET', 'COMMANDSECRET']
const MCP_JSON = JSON.stringify({
  mcpServers: {
    db: { command: 'COMMANDSECRET', args: ['-y', 'DBARGSECRET'], env: { DB_URL: 'postgres://DBENVSECRET' } },
    docs: { type: 'http', url: 'https://docs.example.com/mcp?k=DOCSURLSECRET', headers: { Authorization: 'Bearer DOCSHDRSECRET' } },
  },
})
const noSecretAnywhere = (log: string[], extra: unknown[] = []) => {
  const all = [document.body.innerHTML, JSON.stringify([lib.rows, lib.writes]), log.join('\n'), traffic.join('\n'), JSON.stringify(extra)].join('\n')
  for (const secret of MCP_SECRETS) expect(all).not.toContain(secret)
}

describe('flow 1: Add item by dropping skill files (LMAN-AC19, AC24-AC31, AC42, AC44)', () => {
  it('drop a skill, preview, add; re-drop updates the description in place; unchanged is not tickable; delete', async () => {
    const user = userEvent.setup()
    const app = await load(true)
    app.render('/library')
    expect(await screen.findByRole('heading', { name: 'Add your first item' })).toBeInTheDocument()
    expect(bodyText()).not.toMatch(/Last synced|Never synced|Not found on last sync/)
    expect(screen.queryByRole('button', { name: /^sync/i })).not.toBeInTheDocument()

    let dialog = await openAdd(user)
    // No form: no name/description/plugin input; a type choice and a drop zone only.
    expect(within(dialog).queryByLabelText('Name')).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Description')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: 'Plugin' })).toBeChecked() // default
    await chooseType(user, dialog, 'Skill')
    expect(within(dialog).getByRole('button', { name: 'Choose files' })).toBeInTheDocument()

    drop(dialog, SKILL_DIR('sql-review', 'Review SQL'))
    const tick = await within(dialog).findByRole('checkbox', { name: 'Skill sql-review' })
    expect(tick).toBeChecked()
    expect(dialog).toHaveTextContent('New')
    expect(dialog).toHaveTextContent('Review SQL')
    expect(lib.rows).toEqual([]) // nothing saved before Add
    await user.click(addButton(dialog, 1))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 1, updated 0'))
    await closed()
    expect(lib.rows).toHaveLength(1)
    const id = lib.rows[0]!.id
    await user.click(await screen.findByRole('button', { name: /^sql-review/ }))
    expect(await screen.findAllByText('Use the "sql-review" skill.')).not.toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument() // AC42

    // Close without adding saves nothing (AC44).
    dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, SKILL_DIR('other', 'x'))
    await within(dialog).findByRole('checkbox', { name: 'Skill other' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await closed()
    expect(lib.rows).toHaveLength(1)

    // Re-drop with a new description: "Update", same id, only the description changes.
    dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, SKILL_DIR('sql-review', 'Review SQL files'))
    expect(await within(dialog).findByRole('checkbox', { name: 'Skill sql-review' })).toBeChecked()
    expect(dialog).toHaveTextContent('Update')
    await user.click(addButton(dialog, 1))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 0, updated 1'))
    await closed()
    expect(lib.rows).toHaveLength(1)
    expect(lib.rows[0]).toMatchObject({ id, name: 'sql-review', description: 'Review SQL files' })

    // Same text again: "Unchanged", not tickable, nothing to add.
    dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, SKILL_DIR('sql-review', 'Review SQL files'))
    const same = await within(dialog).findByRole('checkbox', { name: 'Skill sql-review' })
    expect(same).toBeDisabled()
    expect(dialog).toHaveTextContent('Unchanged')
    expect(within(dialog).getByRole('button', { name: 'Add 0 items' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await closed()

    // Delete stays.
    await user.click(screen.getByRole('button', { name: 'Delete "sql-review" from the Library' }))
    await confirmDelete(user)
    expect(await screen.findByRole('heading', { name: 'Add your first item' })).toBeInTheDocument()
  })

  it('names come from the file name or folder when the frontmatter has none; broken files are listed as Not added with a reason', async () => {
    const user = userEvent.setup()
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, {
      'pdf-tools.md': 'no frontmatter at all',
      pdf: { 'SKILL.md': fmd(null, 'Folder named') },
      'SKILL.md': fmd(null, 'Lone file with no name'),
      'bad.md': fmd('bad name!', 'x'),
      'long.md': fmd('long-one', 'y'.repeat(600)),
      'notes.txt': 'not markdown',
    })
    expect(await within(dialog).findByRole('checkbox', { name: 'Skill pdf-tools' })).toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: 'Skill pdf' })).toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: 'Skill long-one' })).toBeChecked()
    const notAdded = within(dialog).getByRole('region', { name: 'Not added' })
    expect(notAdded).toHaveTextContent(/Needs a name/)
    expect(notAdded).toHaveTextContent(/Name isn't valid/)
    expect(notAdded).toHaveTextContent('notes.txt')
    expect(notAdded).toHaveTextContent(/Only \.md files/)
    // The invalid rows have no tick; the others still add.
    expect(within(notAdded).queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(addButton(dialog, 3))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 3, updated 0'))
    expect(lib.rows.map((r) => r.name).sort()).toEqual(['long-one', 'pdf', 'pdf-tools'])
    expect(lib.rows.find((r) => r.name === 'pdf-tools')?.description).toBeNull()
    const long = lib.rows.find((r) => r.name === 'long-one')!.description!
    expect(long.length).toBeLessThanOrEqual(500)
    expect(long.endsWith('…')).toBe(true)
  })

  it('the "Choose files" picker reads a skill the same way as a drop', async () => {
    const user = userEvent.setup()
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    await user.upload(within(dialog).getByLabelText('Choose files', { selector: 'input' }), new File([fmd('picked', 'From the picker')], 'picked.md'))
    expect(await within(dialog).findByRole('checkbox', { name: 'Skill picked' })).toBeChecked()
    expect(dialog).toHaveTextContent('From the picker')
  })
})

describe('flow 1b: plugin folder, .mcp.json, no secret stored (LMAN-AC32-AC34, AC37, AC41, AC43)', () => {
  const PLUGIN = {
    'technical-team': {
      '.claude-plugin': { 'plugin.json': JSON.stringify({ name: 'technical-team' }) },
      commands: { 'feature.md': fmd(null, 'Run a feature') },
      skills: { review: { 'SKILL.md': fmd('review', 'Review code') } },
      '.mcp.json': MCP_JSON,
    },
  }

  it('a plugin folder lists its commands, skills and connectors under the plugin name; no plugin row; no secret anywhere', async () => {
    const user = userEvent.setup()
    const log = spyConsole()
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    expect(within(dialog).getByRole('radio', { name: 'Plugin' })).toBeChecked()
    drop(dialog, PLUGIN)
    const header = await within(dialog).findByRole('checkbox', { name: 'technical-team' })
    expect(dialog).toHaveTextContent('technical-team (4)')
    expect(header).toBeChecked()
    for (const name of ['Command feature', 'Skill review', 'Connector db', 'Connector docs']) expect(within(dialog).getByRole('checkbox', { name })).toBeChecked()
    expect(dialog).toHaveTextContent('stdio')
    noSecretAnywhere(log)
    await user.click(addButton(dialog, 4))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 4, updated 0'))
    expect(lib.rows.map((r) => `${r.type}|${r.plugin}|${r.name}|${r.transport ?? ''}`).sort()).toEqual([
      'command|technical-team|feature|',
      'mcp|technical-team|db|stdio',
      'mcp|technical-team|docs|http',
      'skill|technical-team|review|',
    ])
    expect(lib.rows.some((r) => (r.type as string) === 'plugin')).toBe(false)
    noSecretAnywhere(log)
    expect(bridgeCalls()).toEqual([]) // no bridge call (the health badge polls /api/health, that is not Add)

    // Re-drop with a new command and without the old skill: the new one is added, the old stays (no auto-delete).
    const again = await openAdd(user)
    drop(again, {
      'technical-team': {
        '.claude-plugin': { 'plugin.json': JSON.stringify({ name: 'technical-team' }) },
        commands: { 'feature.md': fmd(null, 'Run a feature'), 'ship.md': fmd(null, 'Ship') },
      },
    })
    await within(again).findByRole('checkbox', { name: 'Command ship' })
    expect(within(again).getByRole('checkbox', { name: 'Command feature' })).toBeDisabled() // unchanged
    await user.click(addButton(again, 1))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 1, updated 0'))
    expect(lib.rows).toHaveLength(5)
  })

  it('a plugin folder with nothing in it says so; a folder without plugin.json takes the folder name', async () => {
    const user = userEvent.setup()
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    drop(dialog, { empty: { 'README.md': 'x' } })
    expect(await within(dialog).findByText(/Nothing to add/)).toBeInTheDocument()
    drop(dialog, { 'my-plugin': { commands: { 'go.md': fmd(null, 'Go') } } })
    expect(await within(dialog).findByRole('checkbox', { name: 'my-plugin' })).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: 'Command go' })).toBeChecked()
  })

  it('an .mcp.json gives name + transport only; env, args, url, headers and command appear nowhere (DOM, rows, writes, console, network)', async () => {
    const user = userEvent.setup()
    const log = spyConsole()
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    await chooseType(user, dialog, 'MCP')
    drop(dialog, { '.mcp.json': MCP_JSON })
    expect(await within(dialog).findByRole('checkbox', { name: 'Connector db' })).toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: 'Connector docs' })).toBeChecked()
    expect(dialog).toHaveTextContent('stdio')
    expect(dialog).toHaveTextContent('http')
    noSecretAnywhere(log)
    await user.click(addButton(dialog, 2))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 2, updated 0'))
    expect(lib.rows.map((r) => `${r.name}|${r.transport}|${r.description ?? ''}`).sort()).toEqual(['db|stdio|', 'docs|http|'])
    for (const w of lib.writes) expect(Object.keys(w as object).sort()).toEqual(['description', 'name', 'plugin', 'transport', 'type'])
    noSecretAnywhere(log)
    expect(repo.calls).toEqual([])
    expect(bridgeCalls()).toEqual([])
    // A file that is not an .mcp.json is refused.
    const again = await openAdd(user)
    await chooseType(user, again, 'MCP')
    drop(again, { '.mcp.json': JSON.stringify({ hello: 1 }) })
    expect(await within(again).findByText('Not an .mcp.json file')).toBeInTheDocument()
  })
})

describe('flow 1c: plugin from a GitHub URL, mocked GitHub (LMAN-AC35, AC36, AC45, AC46)', () => {
  const REPO = 'https://github.com/acme/team-plugins'
  const MULTI = {
    'alpha/.claude-plugin/plugin.json': JSON.stringify({ name: 'alpha' }),
    'alpha/commands/a.md': fmd(null, 'Alpha command'),
    'beta/.claude-plugin/plugin.json': JSON.stringify({ name: 'beta' }),
    'beta/skills/b/SKILL.md': fmd('b', 'Beta skill'),
    'beta/commands/bc.md': fmd(null, 'Beta command'),
  }

  async function fetchUrl(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, url: string) {
    await user.type(within(dialog).getByLabelText('GitHub URL'), url)
    await user.click(within(dialog).getByRole('button', { name: 'Fetch' }))
  }

  it('a repo with two plugins lists both unticked; ticking beta adds only beta; no credential is sent', async () => {
    const user = userEvent.setup()
    repo.files = { ...MULTI }
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    await fetchUrl(user, dialog, REPO)
    const alpha = await within(dialog).findByRole('checkbox', { name: 'alpha' })
    const beta = within(dialog).getByRole('checkbox', { name: 'beta' })
    expect(alpha).not.toBeChecked()
    expect(beta).not.toBeChecked()
    expect(within(dialog).getByRole('button', { name: 'Add 0 items' })).toBeDisabled()
    expect(lib.rows).toEqual([])
    await user.click(beta)
    await user.click(addButton(dialog, 2))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 2, updated 0'))
    expect(lib.rows.map((r) => `${r.type}|${r.plugin}|${r.name}`).sort()).toEqual(['command|beta|bc', 'skill|beta|b'])
    // The browser asked GitHub directly, with no cookie, token or referrer, and never the bridge.
    expect(repo.calls.length).toBeGreaterThan(2)
    for (const c of repo.calls) {
      expect(c.init?.credentials).toBe('omit')
      expect(c.init?.referrerPolicy).toBe('no-referrer')
      expect(JSON.stringify(c.init?.headers ?? {})).not.toMatch(/authorization|cookie/i)
    }
    expect(bridgeCalls()).toEqual([])
  })

  it('a repo with one plugin starts ticked; a /tree/<ref>/<plugin> URL lists only that plugin, ticked; Enter fetches', async () => {
    const user = userEvent.setup()
    repo.files = { ...MULTI }
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    await user.type(within(dialog).getByLabelText('GitHub URL'), `${REPO}/tree/main/beta{Enter}`)
    expect(await within(dialog).findByRole('checkbox', { name: 'beta' })).toBeChecked()
    expect(within(dialog).queryByRole('checkbox', { name: 'alpha' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: 'Skill b' })).toBeChecked()
  })

  it.each([
    ['not-a-url', null, {}, 'Paste a github.com repository URL'],
    [REPO, 404, {}, 'Repository not found or it is private'],
    [REPO, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) }, /GitHub limit reached, try again at \d\d:\d\d/],
  ] as const)('%s -> one clear message and nothing saved', async (url, status, headers, message) => {
    const user = userEvent.setup()
    repo.files = { ...MULTI }
    repo.status = status ?? 0
    repo.headers = { ...headers }
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    await fetchUrl(user, dialog, url)
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent(message)
    expect(within(dialog).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument() // only "Couldn't reach GitHub" retries
    expect(lib.rows).toEqual([])
  })

  it('an offline GitHub says "Couldn\'t reach GitHub" with Retry, and Retry works once it is back', async () => {
    const user = userEvent.setup()
    repo.files = { ...MULTI }
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    repo.status = 500
    await fetchUrl(user, dialog, REPO)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Couldn't reach GitHub")
    repo.status = 0
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
    expect(await within(dialog).findByRole('checkbox', { name: 'alpha' })).toBeInTheDocument()
  })

  it('a repo with no plugin says "No plugin found at this address"', async () => {
    const user = userEvent.setup()
    repo.files = { 'README.md': 'hi' }
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    await fetchUrl(user, dialog, REPO)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No plugin found at this address')
  })
})

describe('flow 1d: the 500 cap (LMAN-AC7, AC17)', () => {
  const seed = (n: number) =>
    Array.from({ length: n }, (_, i): (typeof lib.rows)[number] => ({ id: `seed-${i}`, type: 'skill', plugin: '', name: `seed-${i}`, description: null, transport: null }))

  it('refuses the whole add when the new items do not fit (nothing partly saved), but an update takes no slot', async () => {
    const user = userEvent.setup()
    lib.rows = seed(499)
    const app = await load(true)
    app.render('/library')
    const dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, { ...SKILL_DIR('new-a', 'a'), ...SKILL_DIR('new-b', 'b') })
    await within(dialog).findByRole('checkbox', { name: 'Skill new-a' })
    await user.click(addButton(dialog, 2))
    expect(await within(dialog).findByText('Only 1 more item fits')).toBeInTheDocument()
    expect(lib.rows).toHaveLength(499)
    expect(lib.rows.some((r) => r.name.startsWith('new-'))).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await closed()
  }, 30_000)

  it('at 500 items an update still goes through, a new item is refused', async () => {
    const user = userEvent.setup()
    lib.rows = seed(500)
    const app = await load(true)
    app.render('/library')
    let dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, SKILL_DIR('seed-0', 'Now described'))
    await within(dialog).findByRole('checkbox', { name: 'Skill seed-0' })
    expect(dialog).toHaveTextContent('Update')
    await user.click(addButton(dialog, 1))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Added 0, updated 1'))
    expect(lib.rows).toHaveLength(500)
    expect(lib.rows.find((r) => r.id === 'seed-0')?.description).toBe('Now described')

    dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, SKILL_DIR('one-too-many', 'z'))
    await within(dialog).findByRole('checkbox', { name: 'Skill one-too-many' })
    await user.click(addButton(dialog, 1))
    expect(await within(dialog).findByText('The Library holds up to 500 items')).toBeInTheDocument()
    expect(lib.rows).toHaveLength(500)
  }, 30_000)
})

describe('flow 2: Import from Claude through the real bridge (LMAN-AC8-AC11, AC14, AC15, E3)', () => {
  it('lists user, local and project items with origin labels, leaks no secret, imports the ticked items once, then shows them as already in the list', async () => {
    const user = userEvent.setup()
    const app = await load(true)
    app.render('/library')
    await user.click(await screen.findByRole('button', { name: 'Import from Claude' }))
    const dialog = await screen.findByRole('dialog', { name: 'Import from Claude' })
    await within(dialog).findByText('Read PDFs')

    // ADR-0018 (LCOL-AC12, AC13, AC15): local and project items are listed too, each with an origin label.
    for (const name of ['Command ship', 'Skill lint', 'Connector acme-conn', 'Skill pdf', 'Connector github', 'Connector localsrv']) {
      expect(within(dialog).getByRole('checkbox', { name })).not.toBeChecked()
    }
    for (const name of ['Command projcmd', 'Connector projsrv']) expect(within(dialog).getByRole('checkbox', { name })).not.toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: 'projplug' })).not.toBeChecked()
    expect(dialog).toHaveTextContent('projplug (1)')
    // The fixture folder /some/project does not exist, so its labels carry "(folder not found)" (LCOL E3).
    // Origin labels: the project plugin's group and the project-scoped (local) server say where they came from; user items say "User".
    expect(within(dialog).getAllByText(/^Project: project/).length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText(/^Local: project/).length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText('User').length).toBeGreaterThan(0)
    expect(lib.rows).toEqual([]) // nothing saved before Import

    // No secret in the DOM, in the bridge traffic, or in anything written to the table.
    const wire = traffic.join('\n')
    expect(wire).toContain('/api/library/scan')
    for (const secret of SECRETS) {
      expect(document.body.innerHTML).not.toContain(secret)
      expect(wire).not.toContain(secret)
    }
    expect(wire).not.toMatch(/"(env|args|url|headers|command)":/)

    // AC10 (decided: one shared tick): ONE header per plugin, ticking it selects all three of its items.
    const header = within(dialog).getByRole('checkbox', { name: 'acme' })
    expect(within(dialog).getAllByRole('checkbox', { name: 'acme' })).toHaveLength(1)
    expect(dialog).toHaveTextContent('acme (3)')
    await user.click(header)
    for (const name of ['Command ship', 'Skill lint', 'Connector acme-conn']) expect(within(dialog).getByRole('checkbox', { name })).toBeChecked()
    expect(header).toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: 'Skill pdf' })).not.toBeChecked() // plugin-less items are not part of it
    await user.click(within(dialog).getByRole('checkbox', { name: 'Skill lint' }))
    expect(header).toHaveAttribute('aria-checked', 'mixed')
    await user.click(within(dialog).getByRole('checkbox', { name: 'Skill lint' }))
    expect(header).toBeChecked()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Connector github' }))
    await user.click(within(dialog).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Imported 4 items'))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Import from Claude' })).not.toBeInTheDocument())
    expect(lib.rows.map((r) => `${r.type}|${r.plugin}|${r.name}`).sort()).toEqual(['command|acme|ship', 'mcp|acme|acme-conn', 'mcp||github', 'skill|acme|lint'])
    expect(await screen.findByRole('button', { name: 'Delete "ship" from the Library' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Delete "github" from the Library' })).toBeInTheDocument()
    for (const secret of SECRETS) expect(JSON.stringify([lib.rows, lib.writes])).not.toContain(secret)
    expect(JSON.stringify([lib.rows, lib.writes])).not.toMatch(/origin|disabled|missing/i) // LCOL-AC19: origin is not stored

    // Second pass: those two are "Already in your list" and cannot be ticked; the rest can.
    await user.click(screen.getByRole('button', { name: 'Import from Claude' }))
    const again = await screen.findByRole('dialog', { name: 'Import from Claude' })
    await within(again).findByText('Read PDFs')
    expect(within(again).getAllByText('Already in your list')).toHaveLength(4)
    expect(within(again).getByRole('checkbox', { name: 'acme' })).toBeDisabled() // nothing of the plugin is left to tick
    for (const name of ['Command ship', 'Skill lint', 'Connector acme-conn', 'Connector github']) {
      expect(within(again).getByRole('checkbox', { name })).toBeDisabled()
    }
    expect(within(again).getByRole('checkbox', { name: 'Skill pdf' })).toBeEnabled()

    // Another tab adds `pdf` after the dialog was read: importing it adds nothing and says so.
    lib.rows = [...lib.rows, { id: 'other-tab', type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs', transport: null }]
    await user.click(within(again).getByRole('checkbox', { name: 'Skill pdf' }))
    await user.click(within(again).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Nothing new to import'))
    expect(lib.rows.filter((r) => r.name === 'pdf')).toHaveLength(1)
  })
})


describe('flow 3: bridge unreachable (LMAN-AC16)', () => {
  it('says "Bridge unreachable" with Retry and Cancel; Add item still works; Retry recovers', async () => {
    const user = userEvent.setup()
    bridgeDown = true
    const app = await load(true)
    app.render('/library')
    await user.click(await screen.findByRole('button', { name: 'Import from Claude' }))
    const dialog = await screen.findByRole('dialog', { name: 'Import from Claude' })
    expect(await within(dialog).findByText('Bridge unreachable')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
    expect(await within(dialog).findByText('Bridge unreachable')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Import' })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Import from Claude' })).not.toBeInTheDocument())
    expect(lib.rows).toEqual([])

    // Skill drop, plugin folder drop and GitHub URL need no bridge.
    const add = await openAdd(user)
    await chooseType(user, add, 'Skill')
    drop(add, SKILL_DIR('offline-ok', 'Works'))
    await within(add).findByRole('checkbox', { name: 'Skill offline-ok' })
    await user.click(addButton(add, 1))
    expect(await screen.findByRole('button', { name: /^offline-ok/ })).toBeInTheDocument()
    repo.files = { 'solo/.claude-plugin/plugin.json': JSON.stringify({ name: 'solo' }), 'solo/commands/x.md': fmd(null, 'X') }
    const gh = await openAdd(user)
    await user.type(within(gh).getByLabelText('GitHub URL'), 'https://github.com/acme/team-plugins{Enter}')
    expect(await within(gh).findByRole('checkbox', { name: 'solo' })).toBeChecked()
    await user.click(within(gh).getByRole('button', { name: 'Cancel' }))
    await closed()

    // Bridge comes back: Retry loads the list.
    await user.click(screen.getByRole('button', { name: 'Import from Claude' }))
    const retry = await screen.findByRole('dialog', { name: 'Import from Claude' })
    await within(retry).findByText('Bridge unreachable')
    bridgeDown = false
    await user.click(within(retry).getByRole('button', { name: 'Retry' }))
    expect(await within(retry).findByText('Read PDFs')).toBeInTheDocument()
  })
})

describe('flow 4: hosted build (LMAN-AC18, AC41)', () => {
  it('Add item works with a skill, a plugin folder and an .mcp.json; Import is hidden; no bridge call', async () => {
    const user = userEvent.setup()
    const log = spyConsole()
    const app = await load(false)
    app.render('/library')
    expect(await screen.findByRole('heading', { name: 'Add your first item' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /import/i })).not.toBeInTheDocument()

    let dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, SKILL_DIR('hosted-skill', 'On hosted'))
    await within(dialog).findByRole('checkbox', { name: 'Skill hosted-skill' })
    await user.click(addButton(dialog, 1))
    expect(await screen.findByRole('button', { name: /^hosted-skill/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /import/i })).not.toBeInTheDocument() // populated header too

    dialog = await openAdd(user)
    drop(dialog, { acme: { commands: { 'ship.md': fmd(null, 'Ship') } } })
    await within(dialog).findByRole('checkbox', { name: 'acme' })
    await user.click(addButton(dialog, 1))
    await waitFor(() => expect(lib.rows).toHaveLength(2))

    dialog = await openAdd(user)
    await chooseType(user, dialog, 'MCP')
    drop(dialog, { '.mcp.json': MCP_JSON })
    await within(dialog).findByRole('checkbox', { name: 'Connector db' })
    noSecretAnywhere(log)
    await user.click(addButton(dialog, 2))
    await waitFor(() => expect(lib.rows).toHaveLength(4))
    noSecretAnywhere(log)

    await user.click(screen.getByRole('button', { name: 'Delete "hosted-skill" from the Library' }))
    await confirmDelete(user)
    await waitFor(() => expect(lib.rows).toHaveLength(3))
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(fetchStub.mock.calls.filter(([url]) => String(url).includes('/api/'))).toEqual([])
    expect(bridgeCalls()).toEqual([])
  })
})

describe('flow 5: prompt references (LMAN-AC22)', () => {
  it('a ref to an item not in the list is missing; adding the same type + plugin + name by drop resolves it', async () => {
    const user = userEvent.setup()
    const app = await load(true)
    app.db.add({ id: 'p1', title: 'Ship prompt', content: 'Run /acme:ship now', refs: [{ type: 'command', plugin: 'acme', name: 'ship' }] })
    const router = app.render('/prompts')
    const heading = await screen.findByRole('heading', { level: 2, name: 'Ship prompt' })
    const card = within(heading.closest('[data-slot="card"]') as HTMLElement)
    expect(await card.findByText('1 missing')).toBeInTheDocument()

    await router.navigate('/library')
    const dialog = await openAdd(user)
    drop(dialog, { acme: { commands: { 'ship.md': fmd(null, 'Ship it') } } })
    await within(dialog).findByRole('checkbox', { name: 'Command ship' })
    await user.click(addButton(dialog, 1))
    await waitFor(() => expect(lib.rows).toHaveLength(1))

    await router.navigate('/prompts')
    const again = within(
      (await screen.findByRole('heading', { level: 2, name: 'Ship prompt' })).closest('[data-slot="card"]') as HTMLElement,
    )
    await waitFor(() => expect(again.queryByText(/missing/)).not.toBeInTheDocument())
    expect(app.db.row('p1')?.refs).toEqual([{ type: 'command', plugin: 'acme', name: 'ship' }]) // prompt not rewritten
  })

  it('a re-drop updates the description and keeps the row id, so a prompt ref keeps resolving', async () => {
    const user = userEvent.setup()
    lib.rows = [{ id: 'keep-me', type: 'skill', plugin: '', name: 'sql-review', description: 'Old', transport: null }]
    const app = await load(true)
    app.db.add({ id: 'p1', title: 'Uses sql', content: 'x', refs: [{ type: 'skill', plugin: '', name: 'sql-review' }] })
    const router = app.render('/library')
    const dialog = await openAdd(user)
    await chooseType(user, dialog, 'Skill')
    drop(dialog, SKILL_DIR('sql-review', 'New text'))
    await within(dialog).findByRole('checkbox', { name: 'Skill sql-review' })
    await user.click(addButton(dialog, 1))
    await waitFor(() => expect(lib.rows[0]?.description).toBe('New text'))
    expect(lib.rows.map((r) => r.id)).toEqual(['keep-me'])
    await router.navigate('/prompts')
    const card = within((await screen.findByRole('heading', { level: 2, name: 'Uses sql' })).closest('[data-slot="card"]') as HTMLElement)
    await waitFor(() => expect(lib.rows).toHaveLength(1))
    expect(card.queryByText(/missing/)).not.toBeInTheDocument()
  })
})

describe('flow 6: Settings > Bridge (LMAN-AC20)', () => {
  it('the Bridge dialog loads the real /api/settings and has no extra-folders field', async () => {
    const user = userEvent.setup()
    const app = await load(true)
    app.render('/prompts')
    await screen.findByRole('link', { name: 'Engineer' })
    await user.click(screen.getByRole('button', { name: /Settings/ }))
    const menu = await screen.findByRole('dialog', { name: 'Settings' })
    await user.click(within(menu).getByRole('button', { name: /Bridge/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Local bridge' })
    expect(await within(dialog).findByLabelText('Claude timeout (seconds)')).toBeInTheDocument()
    expect(traffic.join('\n')).toContain('GET /api/settings')
    expect(traffic.join('\n')).not.toContain('extraPluginDirs')
    expect(within(dialog).queryByLabelText(/folder/i)).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/extra plugin folders|choose folder|add path/i)).not.toBeInTheDocument()
  })
})

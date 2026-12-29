/*
 * What the "Prompt Store" desktop icon runs (created by `npm run app:install`).
 *
 *   launcher.ts start [--detach]   start `npm run dev` in the background (once) and open the app in the default browser
 *   launcher.ts stop               stop the server this launcher started, and nothing else
 *   launcher.ts serve <nonce> ...  internal: the background process that owns the server's process tree
 *
 * State and output are in .data/: launcher.json (pid + nonce), launcher.lock, launcher.cancel (last stop), launcher.log.
 * Run it with `node --import tsx`, never the tsx CLI: its extra child would open a console window on Windows.
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { BRIDGE_DEFAULT_PORT, DEV_SERVER_PORT } from '../shared/constants'

export type LauncherOptions = {
  root: string
  vitePort: number
  /** What runs in the background. */
  command: string[]
  timeoutMs: number
  pollMs: number
  open: (url: string) => void
  notify: (message: string) => void
  /** When this start was asked for; a `stop` from that moment on cancels it. Defaults to now. */
  launchedAt?: number
}

export type StartResult = 'opened' | 'busy' | 'stopped' | 'failed'

type State = { pid: number; nonce: string }
type Probe = 'ours' | 'other' | 'free'

const LAUNCHER = path.join(import.meta.dirname, 'launcher.ts')
export const TSX_LOADER = path.join('node_modules', 'tsx', 'dist', 'loader.mjs')

const dataFile = (root: string, name: string) => path.join(root, '.data', name)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    return undefined
  }
}

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function commandLine(pid: number): string {
  const [command, args] =
    process.platform === 'win32'
      ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`]]
      : ['ps', ['-ww', '-o', 'command=', '-p', String(pid)]]
  return spawnSync(command, args, { encoding: 'utf8', windowsHide: true }).stdout ?? ''
}

/** A pid in a stale state file may belong to anything by now; only our random nonce proves it is the server. */
const isOurServer = ({ pid, nonce }: State) =>
  Number.isInteger(pid) && pid > 1 && commandLine(pid).includes(`serve ${nonce}`)

/** Live pids of `pid`'s process group and descendants: `claude` runs have groups of their own. */
function processTree(pid: number): number[] {
  const out = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,pgid=,stat='], { encoding: 'utf8' }).stdout ?? ''
  const rows = out
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((row) => !row[3]?.startsWith('Z'))
    .map(([id, parent, group]) => ({ id: Number(id), parent: Number(parent), group: Number(group) }))
  const tree = new Set(rows.filter((row) => row.id === pid || row.group === pid).map((row) => row.id))
  for (let size = -1; size !== tree.size; ) {
    size = tree.size
    for (const row of rows) if (tree.has(row.parent)) tree.add(row.id)
  }
  return [...tree]
}

async function killTree(pid: number): Promise<void> {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true })
    return
  }
  // Collected before the first signal: once a parent dies its children are no longer found through it.
  let pids = processTree(pid)
  const signal = (name: NodeJS.Signals) => {
    for (const id of pids) {
      try {
        process.kill(id, name)
      } catch {
        // Already gone.
      }
    }
  }
  signal('SIGTERM')
  for (let waited = 0; waited < 5000 && pids.some(processExists); waited += 100) await sleep(100)
  pids = [...new Set([...pids.filter(processExists), ...processTree(pid)])]
  signal('SIGKILL')
}

async function probe(url: string, marker: string, status: number): Promise<Probe> {
  try {
    // Windows takes about 2 s to refuse a closed port.
    const res = await fetch(url, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(5000) })
    return res.status === status && (await res.text()).includes(marker) ? 'ours' : 'other'
  } catch (err) {
    // One error per address tried; the top code is the first one's, which on Windows is ETIMEDOUT.
    const cause = (err as { cause?: { code?: string; errors?: { code?: string }[] } }).cause
    const refused = [cause, ...(cause?.errors ?? [])].some((e) => e?.code === 'ECONNREFUSED')
    return refused ? 'free' : 'other'
  }
}

/** The bridge is asked without the token: its own refusal identifies it, and nothing secret reaches a stranger. */
async function probeBoth(options: LauncherOptions) {
  const bridgePort = readJson<{ port?: number }>(dataFile(options.root, 'bridge.json'))?.port ?? BRIDGE_DEFAULT_PORT
  const [vite, bridge] = await Promise.all([
    probe(`http://localhost:${options.vitePort}/`, '<title>Prompt Store</title>', 200),
    probe(`http://127.0.0.1:${bridgePort}/api/health`, 'Missing or invalid token', 401),
  ])
  return { vite, bridge, bridgePort, ready: vite === 'ours' && bridge === 'ours' }
}

/** One launcher starts at a time. A lock whose owner died, or far older than any start, is taken over. */
function takeLock(file: string, timeoutMs: number): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' })
      return true
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
    const owner = readJson<{ pid: number; at: number }>(file)
    if (owner && processExists(owner.pid) && Date.now() - owner.at < timeoutMs + 60_000) return false
    // Just created and not yet written: its owner is alive.
    if (!owner && attempt === 0 && readFileSync(file, 'utf8') === '') return false
    const stale = `${file}.${process.pid}`
    try {
      renameSync(file, stale)
      rmSync(stale)
    } catch {
      // Another launcher removed it first.
    }
  }
  return false
}

/** Starts `serve` detached, so the server outlives this process and has a group of its own. */
function spawnServer(options: LauncherOptions, log: string): State {
  const nonce = randomBytes(8).toString('hex')
  writeFileSync(log, '')
  const fd = openSync(log, 'a')
  try {
    const loader = pathToFileURL(path.join(import.meta.dirname, '..', TSX_LOADER)).href
    const child = spawn(process.execPath, ['--import', loader, LAUNCHER, 'serve', nonce, ...options.command], {
      cwd: options.root,
      detached: true,
      stdio: ['ignore', fd, fd],
      windowsHide: true,
    })
    child.unref()
    if (child.pid === undefined) throw new Error('the server process did not start')
    return { pid: child.pid, nonce }
  } finally {
    closeSync(fd)
  }
}

async function startLocked(options: LauncherOptions, launchedAt: number): Promise<{ result: StartResult; message?: string }> {
  const stateFile = dataFile(options.root, 'launcher.json')
  const log = dataFile(options.root, 'launcher.log')
  const url = `http://localhost:${options.vitePort}`
  const failed = (reason: string) => ({ result: 'failed' as const, message: `${reason}\nLog: ${log}` })
  // A time, not a flag: a mark left by an earlier stop is older than this start and needs no cleanup.
  const cancelled = () => (readJson<{ at: number }>(dataFile(options.root, 'launcher.cancel'))?.at ?? 0) >= launchedAt
  const opened = () => {
    if (cancelled()) return { result: 'stopped' as const }
    options.open(url)
    return { result: 'opened' as const }
  }

  let state = readJson<State>(stateFile)
  if (state && !isOurServer(state)) {
    rmSync(stateFile, { force: true })
    state = undefined
  }
  const before = await probeBoth(options)
  if (before.ready) return opened()
  for (const [who, port] of [[before.vite, options.vitePort], [before.bridge, before.bridgePort]] as const) {
    if (who === 'other') return failed(`Port ${port} is used by another program, not Prompt Store. Close it and try again.`)
  }

  // One half already up and no state of ours: a server started by hand is still coming up. Wait, do not add a second.
  const byHand = !state && (before.vite === 'ours' || before.bridge === 'ours')
  if (cancelled()) return { result: 'stopped' }
  if (!state && !byHand) {
    state = spawnServer(options, log)
    writeFileSync(stateFile, JSON.stringify(state))
  }

  const deadline = Date.now() + options.timeoutMs
  while (Date.now() < deadline) {
    await sleep(options.pollMs)
    // A stop that looked before the state file was written found nothing: end the server here.
    if (cancelled()) {
      await stopServer(options.root)
      return { result: 'stopped' }
    }
    if (state && readJson<State>(stateFile)?.nonce !== state.nonce) return { result: 'stopped' }
    if (state && !processExists(state.pid)) break
    if ((await probeBoth(options)).ready) return opened()
  }
  if (!state) return failed('Prompt Store is only half running. Stop it where you started it and try again.')
  if (readJson<State>(stateFile)?.nonce !== state.nonce) return { result: 'stopped' }
  rmSync(stateFile, { force: true })
  await killTree(state.pid)
  return failed('Prompt Store did not start.')
}

export async function start(options: LauncherOptions): Promise<StartResult> {
  const launchedAt = options.launchedAt ?? Date.now()
  mkdirSync(path.join(options.root, '.data'), { recursive: true })
  const lock = dataFile(options.root, 'launcher.lock')
  // The launcher holding the lock opens the tab when the server is ready.
  if (!takeLock(lock, options.timeoutMs)) return 'busy'
  let outcome: Awaited<ReturnType<typeof startLocked>>
  try {
    outcome = await startLocked(options, launchedAt)
  } catch (err) {
    outcome = { result: 'failed', message: `Prompt Store did not start: ${(err as Error).message}` }
  } finally {
    rmSync(lock, { force: true })
  }
  // After the lock is released: the message box stays until the user closes it.
  if (outcome.message) options.notify(outcome.message)
  return outcome.result
}

export async function stop({ root }: Pick<LauncherOptions, 'root'>): Promise<void> {
  mkdirSync(path.join(root, '.data'), { recursive: true })
  // Before looking for the state file, so a start that has not written it yet still sees the stop.
  writeFileSync(dataFile(root, 'launcher.cancel'), JSON.stringify({ at: Date.now() }))
  await stopServer(root)
}

async function stopServer(root: string): Promise<void> {
  const stateFile = dataFile(root, 'launcher.json')
  const state = readJson<State>(stateFile)
  if (!state) return
  const ours = isOurServer(state)
  // Removed first: a start still waiting reads this as "stopped", not as a failure.
  rmSync(stateFile, { force: true })
  if (ours) await killTree(state.pid)
}

export function browserCommand(platform: NodeJS.Platform, url: string): [string, string[]] {
  if (platform === 'darwin') return ['open', [url]]
  if (platform === 'win32') return ['cmd.exe', ['/d', '/s', '/c', 'start', '""', url]]
  return ['xdg-open', [url]]
}

/** Commands that show a native message, best first. The text travels as an argument or variable, never as script. */
export function messageCommand(platform: NodeJS.Platform, message: string): [string, string[], Record<string, string>?][] {
  if (platform === 'darwin') {
    const show = 'display alert "Prompt Store" message (item 1 of argv) as critical'
    return [['osascript', ['-e', 'on run argv', '-e', show, '-e', 'end run', message]]]
  }
  if (platform === 'win32') {
    const show = "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show($env:PROMPT_STORE_MESSAGE, 'Prompt Store') | Out-Null"
    return [['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', show], { PROMPT_STORE_MESSAGE: message }]]
  }
  return [
    ['zenity', ['--error', '--no-markup', '--title=Prompt Store', `--text=${message}`]],
    ['notify-send', ['Prompt Store', message]],
  ]
}

function notify(message: string): void {
  console.error(message)
  for (const [command, args, env] of messageCommand(process.platform, message)) {
    const run = spawnSync(command, args, { env: { ...process.env, ...env }, windowsHide: true })
    if (!run.error) return
  }
}

function open(url: string): void {
  const [command, args] = browserCommand(process.platform, url)
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
  child.on('error', () => notify(`Open ${url} in your browser.`))
  child.unref()
}

function serve([exe, ...args]: string[]): void {
  // npm is a .cmd file on Windows, which only cmd.exe can run.
  const [file, argv] = process.platform === 'win32' && exe === 'npm' ? ['cmd.exe', ['/d', '/s', '/c', exe, ...args]] : [exe!, args]
  const child = spawn(file, argv, { stdio: 'inherit', windowsHide: true })
  child.on('error', (err) => {
    console.error(err.message)
    process.exit(1)
  })
  child.on('exit', (code) => {
    // Take down anything the server left behind; this process leads the group and dies with it.
    if (process.platform !== 'win32') process.kill(-process.pid, 'SIGTERM')
    process.exit(code ?? 1)
  })
}

/** Shortcuts get no shell PATH: node's own folder, then what `app:install` saved (Windows), then what is there. */
function extendPath(root: string): void {
  const saved = readJson<{ path: string }>(dataFile(root, 'launcher-env.json'))?.path
  process.env.PATH = [path.dirname(process.execPath), saved, process.env.PATH].filter(Boolean).join(path.delimiter)
}

async function main(argv: string[]): Promise<void> {
  const [verb, ...rest] = argv
  if (verb === 'serve') return serve(rest.slice(1))
  const root = path.resolve(import.meta.dirname, '..')
  if (verb !== 'start' && verb !== 'stop') throw new Error('usage: launcher.ts start|stop')
  if (rest.includes('--detach')) {
    // Windows: hand over to a process without a console, so the shortcut's window closes at once.
    spawn(process.execPath, [...process.execArgv, LAUNCHER, verb], { detached: true, stdio: 'ignore' }).unref()
    return
  }
  extendPath(root)
  if (verb === 'stop') return stop({ root })
  const result = await start({
    root,
    vitePort: DEV_SERVER_PORT,
    command: ['npm', 'run', 'dev'],
    launchedAt: Date.now() - process.uptime() * 1000,
    timeoutMs: 90_000,
    pollMs: 500,
    open,
    notify,
  })
  if (result === 'failed') process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    notify((err as Error).message)
    process.exit(1)
  })
}

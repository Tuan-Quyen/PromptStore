// @vitest-environment node
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { browserCommand, messageCommand, start, stop, type LauncherOptions } from './launcher'

/*
 * Real processes and real ports, only the browser and the message box are faked. The fake server plays `npm run dev`:
 * it answers like vite and like the bridge, and has a detached grandchild, as the bridge's `claude` runs have.
 */
const FAKE_SERVER = `
const { spawn } = require('node:child_process')
const { appendFileSync } = require('node:fs')
const http = require('node:http')
const [vitePort, bridgePort, pidFile] = process.argv.slice(2)
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' })
child.unref()
appendFileSync(pidFile, process.pid + ' ' + child.pid + '\\n')
setTimeout(() => {
  http.createServer((q, r) => r.end('<title>Prompt Store</title>')).listen(Number(vitePort), 'localhost')
  setTimeout(() => {
    http.createServer((q, r) => {
      r.statusCode = 401
      r.end('{"error":{"code":"unauthorized","message":"Missing or invalid token"}}')
    }).listen(Number(bridgePort), '127.0.0.1')
  }, 300)
}, 300)
`

let root: string
let pidFile: string
let script: string
let opened: string[]
let messages: string[]
let options: LauncherOptions
const extras: ChildProcess[] = []
const servers: Server[] = []

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  await new Promise((resolve) => server.close(resolve))
  return port
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const startedPids = (file = pidFile): number[][] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((line) => line.split(' ').map(Number))
    : []

const gone = (pids: number[]) => expect.poll(() => pids.filter(alive), { timeout: 8000 }).toEqual([])
const stateFile = () => path.join(root, '.data', 'launcher.json')

async function hold(port: number, host: string): Promise<void> {
  const server = createServer((_q, r) => r.end('some other app'))
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(port, host, resolve))
}

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'launcher é "q" '))
  mkdirSync(path.join(root, '.data'))
  pidFile = path.join(root, 'pids')
  script = path.join(root, 'fake.cjs')
  writeFileSync(script, FAKE_SERVER)
  const vitePort = await freePort()
  const bridgePort = await freePort()
  writeFileSync(path.join(root, '.data', 'bridge.json'), JSON.stringify({ port: bridgePort, token: 'secret-token' }))
  opened = []
  messages = []
  options = {
    root,
    vitePort,
    command: [process.execPath, script, String(vitePort), String(bridgePort), pidFile],
    timeoutMs: 20_000,
    pollMs: 100,
    open: (url) => void opened.push(url),
    notify: (message) => void messages.push(message),
  }
})

afterEach(async () => {
  await stop(options)
  const handStarted = path.join(root, 'hand-pids')
  for (const pid of [...startedPids(), ...startedPids(handStarted)].flat()) if (alive(pid)) process.kill(pid, 'SIGKILL')
  for (const child of extras.splice(0)) child.kill('SIGKILL')
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve))
  rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

/** What Node on Windows throws for a closed localhost port: the first attempt's code, both attempts in `errors`. */
function refuseLikeWindows(): void {
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
    real(input, init).catch((err: { cause?: { code?: string } }) => {
      if (err.cause?.code !== 'ECONNREFUSED') throw err
      const errors = [{ code: 'ETIMEDOUT' }, { code: 'ECONNREFUSED' }]
      const cause = Object.assign(new AggregateError(errors), { code: 'ETIMEDOUT' })
      throw new TypeError('fetch failed', { cause })
    }),
  )
}

/** An `npm run dev` the user started in a terminal: not the launcher's. */
function startByHand(): void {
  const [exe, file, vite, bridge] = options.command
  extras.push(spawn(exe!, [file!, vite!, bridge!, path.join(root, 'hand-pids')], { stdio: 'ignore' }))
}

const url = () => `http://localhost:${options.vitePort}`

describe.skipIf(process.platform === 'win32')('launcher', { timeout: 40_000 }, () => {
  it('starts vite and bridge, waits until ready, then opens the default browser', async () => {
    expect(await start(options)).toBe('opened')
    expect(opened).toEqual([url()])
    expect(messages).toEqual([])
    const bridgePort = options.command[3]
    expect((await fetch(`http://127.0.0.1:${bridgePort}/api/health`)).status).toBe(401)
    expect(startedPids()).toHaveLength(1)
    expect(readFileSync(path.join(root, '.data', 'launcher.log'), 'utf8')).not.toContain('secret-token')
  })

  it('already running only opens the tab', async () => {
    await start(options)
    expect(await start(options)).toBe('opened')
    expect(opened).toEqual([url(), url()])
    expect(startedPids()).toHaveLength(1)
  })

  it('two quick clicks start one server', async () => {
    const results = await Promise.all([start(options), start(options)])
    expect(results.sort()).toEqual(['busy', 'opened'])
    expect(startedPids()).toHaveLength(1)
    expect(opened).toEqual([url()])
  })

  it('a server started by hand only gets a tab, and stop leaves it running', async () => {
    startByHand()
    // Vite up, bridge not yet: the launcher must wait, not add a second server.
    await expect.poll(async () => (await fetch(url()).catch(() => undefined))?.status, { timeout: 8000 }).toBe(200)
    expect(await start(options)).toBe('opened')
    await stop(options)
    expect(startedPids()).toEqual([])
    expect(startedPids(path.join(root, 'hand-pids'))[0]!.every(alive)).toBe(true)
  })

  it('stop ends only the server the launcher started', async () => {
    const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
    extras.push(bystander)
    await start(options)
    const tree = startedPids()[0]!
    const { pid } = JSON.parse(readFileSync(stateFile(), 'utf8')) as { pid: number }
    await stop(options)
    await gone([pid, ...tree])
    expect(alive(bystander.pid!)).toBe(true)
    expect(existsSync(stateFile())).toBe(false)
  })

  it('stop leaves a reused pid alone', async () => {
    const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true })
    extras.push(other)
    writeFileSync(stateFile(), JSON.stringify({ pid: other.pid, nonce: 'deadbeefdeadbeef' }))
    await stop(options)
    expect(alive(other.pid!)).toBe(true)
    expect(existsSync(stateFile())).toBe(false)
  })

  it('a failed start shows a message with the log path', async () => {
    options.command = [process.execPath, '-e', 'console.log("boom"); process.exit(1)']
    expect(await start(options)).toBe('failed')
    expect(opened).toEqual([])
    const log = path.join(root, '.data', 'launcher.log')
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain(log)
    expect(readFileSync(log, 'utf8')).toContain('boom')
    expect(existsSync(stateFile())).toBe(false)
  })

  it('a timed-out start leaves no processes behind', async () => {
    // Vite answers, the bridge never does.
    options.command = [options.command[0]!, script, String(options.vitePort), '0', pidFile]
    options.timeoutMs = 2000
    expect(await start(options)).toBe('failed')
    expect(messages[0]).toContain('launcher.log')
    expect(startedPids()).toHaveLength(1)
    await gone(startedPids()[0]!)
  })

  it('stop during a start ends it quietly', async () => {
    options.command = [process.execPath, '-e', 'setInterval(() => {}, 1000)']
    const starting = start(options)
    await expect.poll(() => existsSync(stateFile()), { timeout: 8000 }).toBe(true)
    await stop(options)
    expect(await starting).toBe('stopped')
    expect(messages).toEqual([])
    expect(opened).toEqual([])
  })

  it('treats a port refused the Windows way as free', async () => {
    refuseLikeWindows()
    expect(await start(options)).toBe('opened')
    expect(messages).toEqual([])
  })

  it('stop before the state file is written cancels the start', async () => {
    const starting = start(options)
    expect(existsSync(stateFile())).toBe(false)
    await stop(options)
    expect(await starting).toBe('stopped')
    expect(startedPids()).toEqual([])
    expect(existsSync(stateFile())).toBe(false)
    expect([...opened, ...messages]).toEqual([])
  })

  it('stop before a booting launcher reaches the start cancels it', async () => {
    const launchedAt = Date.now() - 1000
    await stop(options)
    expect(await start({ ...options, launchedAt })).toBe('stopped')
    expect(startedPids()).toEqual([])
    expect(opened).toEqual([])
  })

  it('an earlier stop does not block the next start', async () => {
    await stop(options)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(await start(options)).toBe('opened')
  })

  it.each([
    ['vite', () => hold(options.vitePort, '127.0.0.1')],
    ['bridge', () => hold(Number(options.command[3]), '127.0.0.1')],
  ])('reports a %s port held by another program and opens nothing', async (_name, occupy) => {
    await occupy()
    expect(await start(options)).toBe('failed')
    expect(messages[0]).toContain('used by another program')
    expect(opened).toEqual([])
    expect(startedPids()).toEqual([])
  })
})

describe('per-OS commands', () => {
  const url = 'http://localhost:4717'

  it('opens the default browser', () => {
    expect(browserCommand('darwin', url)).toEqual(['open', [url]])
    expect(browserCommand('linux', url)).toEqual(['xdg-open', [url]])
    expect(browserCommand('win32', url)).toEqual(['cmd.exe', ['/d', '/s', '/c', 'start', '""', url]])
  })

  it('passes the message text as data, never as script source', () => {
    const message = 'log: C:\\a "b"\' $(c)'
    for (const platform of ['darwin', 'linux'] as const) {
      const [first] = messageCommand(platform, message)
      expect(first![1].some((arg) => arg.includes(message))).toBe(true)
    }
    const [windows] = messageCommand('win32', message)
    expect(windows![2]).toEqual({ PROMPT_STORE_MESSAGE: message })
    expect(windows![1].join(' ')).not.toContain(message)
  })
})

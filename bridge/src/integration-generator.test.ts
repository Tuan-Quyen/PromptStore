import { spawn as realSpawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { request as httpRequest } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { clarifyJsonSchema, generationJsonSchema } from '@shared/generator'
import { createApp } from './app'
import { buildClaudeArgs, CLAUDE_MAX_TURNS } from './claude/args'
import { killTree } from './claude/killTree'
import { runClaude, type ClaudeRunInput } from './claude/run'
import { startServer } from './server'

/**
 * QA integration (PROM-T14/T16): app.request() through the real guard chain, route, registry and runClaude,
 * with only `spawn` and `killTree` faked. Proves the bridge against the recorded CLI contract
 * (spike/claude-cli-spike.md), never the real CLI. No real Claude process is ever started.
 */

type SpawnFn = typeof import('node:child_process').spawn

const TOKEN = 'qa-generator-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const auth = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }
const SID = '11111111-1111-4111-8111-111111111111'
const SID2 = '22222222-2222-4222-8222-222222222222'
const CSID = '6a9448bf-0000-4000-8000-000000000001'

class FakeChild extends EventEmitter {
  pid: number
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  stdinText = ''
  constructor(pid: number) {
    super()
    this.pid = pid
    this.stdin.on('data', (c: Buffer) => (this.stdinText += c.toString()))
  }
  finish(code: number | null, stdout: string | Buffer[] = '', stderr = '') {
    if (Array.isArray(stdout)) for (const b of stdout) this.stdout.write(b)
    else if (stdout) this.stdout.write(stdout)
    if (stderr) this.stderr.write(stderr)
    this.emit('close', code)
  }
}

const clarifyOut = {
  summary: 'Tóm tắt',
  assumptions: [],
  questions: [
    { id: 'q1', text: 'Which?', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], recommendedOptionId: 'a' },
  ],
}
const resultOut = { name: 'my-prompt', summary: 'S', files: [{ path: 'prompt.md', content: 'Hello' }] }
const envelope = (structured: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ stop_reason: 'tool_use', session_id: CSID, is_error: false, subtype: 'success', structured_output: structured, ...extra })

let tmpRoot: string
let children: FakeChild[]
let spawnMock: ReturnType<typeof vi.fn>
let killMock: ReturnType<typeof vi.fn<(pid: number) => void>>
let spawnBehavior: (child: FakeChild, args: string[]) => void
let nextPid: number

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'qa-gen-'))
  children = []
  nextPid = 4000
  spawnBehavior = () => {}
  spawnMock = vi.fn((_bin: string, args: string[]) => {
    const c = new FakeChild(nextPid++)
    children.push(c)
    queueMicrotask(() => spawnBehavior(c, args))
    return c
  })
  killMock = vi.fn()
})
afterEach(() => rmSync(tmpRoot, { recursive: true, force: true }))

const runnerFor =
  (graceMs = 50) =>
  (input: ClaudeRunInput) =>
    runClaude(input, { spawn: spawnMock as unknown as SpawnFn, killTree: killMock, tmpRoot, killGraceMs: graceMs })

function makeApp(extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    token: TOKEN,
    allowed,
    port: BRIDGE_PORT,
    claudeBin: 'fake-claude',
    runner: runnerFor(),
    checkClaude: async () => ({ available: true, version: '1' }),
    ...extra,
  })
}
const post = (app: ReturnType<typeof makeApp>, path: string, body: unknown, headers: Record<string, string> = auth) =>
  app.request(path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const turn = (over: Record<string, unknown> = {}) => ({
  sessionId: SID,
  claudeSessionId: null,
  step: 'clarify',
  libraryItems: [],
  intent: 'make a code reviewer',
  ...over,
})
const until = async (cond: () => boolean, ms = 2000) => {
  const t = Date.now()
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error('timeout waiting for condition')
    await new Promise((r) => setTimeout(r, 5))
  }
}

describe('QA generator e2e through createApp (AC29, AC35, AC44)', () => {
  it('clarify: argv is the locked-down list with the clarify schema, prompt on stdin, 200 envelope', async () => {
    spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
    const res = await post(makeApp(), '/api/generator/turn', turn())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ claudeSessionId: CSID, data: clarifyOut })
    const [bin, args, opts] = spawnMock.mock.calls[0]! as [string, string[], { shell: boolean; cwd: string; env: NodeJS.ProcessEnv }]
    expect(bin).toBe('fake-claude')
    expect(args).toEqual(buildClaudeArgs({ schema: clarifyJsonSchema, maxTurns: CLAUDE_MAX_TURNS }))
    expect(opts.shell).toBe(false)
    expect(opts.cwd.startsWith(tmpRoot)).toBe(true)
    expect(Object.keys(opts.env).some((k) => /^(BRIDGE_|VITE_)/.test(k))).toBe(false)
    expect(children[0]!.stdinText).toContain('make a code reviewer')
    for (const bad of ['--dangerously-skip-permissions', '--allowedTools', '--add-dir', 'bypassPermissions']) expect(args).not.toContain(bad)
  })

  it('generate and refine use the generation schema; resume id reaches argv only as a uuid', async () => {
    spawnBehavior = (c) => c.finish(0, envelope(resultOut))
    const app = makeApp()
    const g = await post(app, '/api/generator/turn', turn({ step: 'generate', claudeSessionId: CSID, answers: [] }))
    expect(g.status).toBe(200)
    const args = spawnMock.mock.calls[0]![1] as string[]
    expect(args).toEqual(buildClaudeArgs({ schema: generationJsonSchema, maxTurns: CLAUDE_MAX_TURNS, resumeId: CSID }))
    const r = await post(app, '/api/generator/turn', turn({ step: 'refine', claudeSessionId: CSID, message: 'shorter', files: resultOut.files }))
    expect(r.status).toBe(200)
    expect(children[1]!.stdinText).toContain('shorter')
  })

  it('AC22: selected library items reach claude stdin as data; a 2-file result is 422', async () => {
    const app = makeApp()
    spawnBehavior = (c) => c.finish(0, envelope(resultOut))
    const libraryItems = [{ type: 'command', plugin: 'tt', name: 'feature', description: 'DESC' }]
    const g = await post(app, '/api/generator/turn', turn({ step: 'generate', answers: [], libraryItems }))
    expect(g.status).toBe(200)
    expect(children[0]!.stdinText).toContain('name="library_items"')
    expect(children[0]!.stdinText).toContain('/tt:feature')
    const two = { ...resultOut, files: [...resultOut.files, { path: 'b.md', content: 'x' }] }
    spawnBehavior = (c) => c.finish(0, envelope(two))
    const r = await post(app, '/api/generator/turn', turn({ step: 'generate', answers: [], libraryItems }))
    expect(r.status).toBe(422)
  })

  it('N1: a non-uuid claudeSessionId is 400 before any spawn or registry entry', async () => {
    const app = makeApp()
    for (const claudeSessionId of ['--dangerously-skip-permissions', '', '--x', 'abc', 5]) {
      const res = await post(app, '/api/generator/turn', turn({ claudeSessionId }))
      expect(res.status).toBe(400)
      expect((await res.json()).error.code).toBe('invalid_request')
    }
    expect(spawnMock).not.toHaveBeenCalled()
    spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
    expect((await post(app, '/api/generator/turn', turn())).status).toBe(200)
  })

  it('guards are first: no token, wrong host, wrong origin never spawn', async () => {
    const app = makeApp()
    expect((await post(app, '/api/generator/turn', turn(), { ...auth, authorization: '' })).status).toBe(401)
    expect((await post(app, '/api/generator/turn', turn(), { ...auth, host: 'evil.test' })).status).toBe(403)
    expect((await post(app, '/api/generator/turn', turn(), { ...auth, origin: 'http://evil.test' })).status).toBe(403)
    expect((await post(app, '/api/generator/cancel', { sessionId: SID }, { ...auth, authorization: 'Bearer nope' })).status).toBe(401)
    expect(spawnMock).not.toHaveBeenCalled()
  })

  it('N2: exit 0 without structured_output is 502 claude_failed; with output failing Zod is 422', async () => {
    const app = makeApp()
    spawnBehavior = (c) => c.finish(0, JSON.stringify({ session_id: CSID, is_error: false }))
    const a = await post(app, '/api/generator/turn', turn())
    expect(a.status).toBe(502)
    expect((await a.json()).error.code).toBe('claude_failed')
    spawnBehavior = (c) => c.finish(0, envelope({ ...clarifyOut, questions: Array(5).fill(clarifyOut.questions[0]) }))
    const b = await post(app, '/api/generator/turn', turn())
    expect(b.status).toBe(422)
    expect(await b.json()).toEqual({ error: { code: 'schema_violation', message: 'Unexpected response from Claude' } })
    spawnBehavior = (c) => c.finish(0, envelope({ name: 'p', summary: 's', files: [{ path: 'p.md', content: '  ' }] }))
    const c = await post(app, '/api/generator/turn', turn({ step: 'generate', answers: [] }))
    expect(c.status).toBe(422)
  })

  it('E14: unknown --resume -> 410; restart with history and no id spawns without --resume', async () => {
    const app = makeApp()
    spawnBehavior = (c) => c.finish(1, '', `No conversation found with session ID: ${CSID}`)
    const a = await post(app, '/api/generator/turn', turn({ claudeSessionId: CSID }))
    expect(a.status).toBe(410)
    expect((await a.json()).error.code).toBe('session_expired')
    spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
    const history = [
      { role: 'user', step: 'clarify', payload: {}, at: '2026-12-02T00:00:00Z' },
      { role: 'assistant', step: 'clarify', payload: clarifyOut, at: '2026-12-02T00:00:01Z' },
    ]
    const b = await post(app, '/api/generator/turn', turn({ claudeSessionId: null, history }))
    expect(b.status).toBe(200)
    expect(spawnMock.mock.calls[1]![1]).not.toContain('--resume')
    expect(children[1]!.stdinText).toContain('Tóm tắt')
  })

  it('E13: failures map to fixed bodies that never carry stderr, stdout or env', async () => {
    const app = makeApp()
    const secret = 'SECRET-TOKEN-abc123'
    const cases: Array<[() => void, number, string]> = [
      [() => (spawnBehavior = (c) => c.finish(1, '', `boom ${secret}`)), 502, 'claude_failed'],
      [() => (spawnBehavior = (c) => c.finish(0, `not json ${secret}`)), 502, 'claude_failed'],
      [() => (spawnBehavior = (c) => c.finish(0, '')), 502, 'claude_failed'],
      [() => (spawnBehavior = (c) => c.finish(0, envelope(clarifyOut, { is_error: true, result: secret }))), 502, 'claude_failed'],
    ]
    for (const [setup, status, code] of cases) {
      setup()
      const res = await post(app, '/api/generator/turn', turn())
      const text = await res.text()
      expect(res.status).toBe(status)
      expect(JSON.parse(text).error.code).toBe(code)
      expect(text).not.toContain(secret)
    }
  })

  it('a synchronous spawn throw (ENOENT) is 503 claude_unavailable and frees the session', async () => {
    const app = makeApp()
    spawnMock.mockImplementationOnce(() => {
      throw Object.assign(new Error('spawn fake ENOENT'), { code: 'ENOENT' })
    })
    const a = await post(app, '/api/generator/turn', turn())
    expect(a.status).toBe(503)
    expect((await a.json()).error.code).toBe('claude_unavailable')
    spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
    expect((await post(app, '/api/generator/turn', turn())).status).toBe(200)
  })

  it('child stdin EPIPE does not crash; the exit decides the answer', async () => {
    const app = makeApp()
    spawnBehavior = (c) => {
      c.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))
      c.finish(1, '', 'died early')
    }
    const res = await post(app, '/api/generator/turn', turn())
    expect(res.status).toBe(502)
  })

  it('multi-byte characters split across stdout chunks stay intact; exit then late data then close', async () => {
    const out = { ...clarifyOut, summary: 'Đánh giá mã nguồn 😀 tiếng Việt' }
    const bytes = Buffer.from(envelope(out), 'utf8')
    const cut = bytes.indexOf(Buffer.from('Đ')) + 1 // inside the 2-byte "Đ"
    const cut2 = bytes.indexOf(Buffer.from('😀')) + 2 // inside the 4-byte emoji
    spawnBehavior = (c) => {
      c.emit('exit', 0, null)
      c.finish(0, [bytes.subarray(0, cut), bytes.subarray(cut, cut2), bytes.subarray(cut2)])
    }
    const res = await post(makeApp(), '/api/generator/turn', turn())
    expect(res.status).toBe(200)
    expect((await res.json()).data.summary).toBe(out.summary)
  })

  it('E15: two concurrent turns of one session -> one 409, one spawn; another session is independent', async () => {
    const app = makeApp()
    const first = post(app, '/api/generator/turn', turn())
    await until(() => children.length === 1)
    const second = await post(app, '/api/generator/turn', turn())
    expect(second.status).toBe(409)
    expect((await second.json()).error.code).toBe('session_busy')
    const other = post(app, '/api/generator/turn', turn({ sessionId: SID2 }))
    await until(() => children.length === 2)
    children[1]!.finish(0, envelope(clarifyOut))
    expect((await other).status).toBe(200)
    children[0]!.finish(0, envelope(clarifyOut))
    expect((await first).status).toBe(200)
    expect(spawnMock).toHaveBeenCalledTimes(2)
  })
})

describe('QA cancel and timeout end to end (AC40, AC45, D5, D6)', () => {
  it('cancel kills the child tree, the turn answers 499, cancel answers {canceled:true} after settle, resubmit is not 409', async () => {
    const app = makeApp()
    killMock.mockImplementation(() => queueMicrotask(() => children[0]!.emit('close', null)))
    const first = post(app, '/api/generator/turn', turn())
    await until(() => children.length === 1)
    const cancel = await post(app, '/api/generator/cancel', { sessionId: SID })
    expect(await cancel.json()).toEqual({ canceled: true })
    expect(killMock).toHaveBeenCalledTimes(1)
    expect(killMock).toHaveBeenCalledWith(children[0]!.pid)
    const t = await first
    expect(t.status).toBe(499)
    expect((await t.json()).error.code).toBe('canceled')
    spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
    expect((await post(app, '/api/generator/turn', turn())).status).toBe(200)
  })

  it('repeated and concurrent cancels are harmless and kill once', async () => {
    const app = makeApp()
    killMock.mockImplementation(() => queueMicrotask(() => children[0]!.emit('close', null)))
    const first = post(app, '/api/generator/turn', turn())
    await until(() => children.length === 1)
    const [a, b] = await Promise.all([post(app, '/api/generator/cancel', { sessionId: SID }), post(app, '/api/generator/cancel', { sessionId: SID })])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect((await first).status).toBe(499)
    expect(killMock).toHaveBeenCalledTimes(1)
    const c = await post(app, '/api/generator/cancel', { sessionId: SID })
    expect(await c.json()).toEqual({ canceled: false })
  })

  it('cancel when the child never closes: run gives up after the kill grace, entry is freed', async () => {
    const app = makeApp()
    const first = post(app, '/api/generator/turn', turn())
    await until(() => children.length === 1)
    const t = Date.now()
    const cancel = await post(app, '/api/generator/cancel', { sessionId: SID })
    expect(await cancel.json()).toEqual({ canceled: true })
    expect(Date.now() - t).toBeLessThan(2000)
    expect((await first).status).toBe(499)
    spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
    expect((await post(app, '/api/generator/turn', turn())).status).toBe(200)
  })

  it('D6: createApp({claudeTimeoutMs}) reaches runClaude: 504 after the timeout, tree killed once', async () => {
    const app = makeApp({ claudeTimeoutMs: 50 })
    killMock.mockImplementation(() => queueMicrotask(() => children[0]!.emit('close', null)))
    const t = Date.now()
    const res = await post(app, '/api/generator/turn', turn())
    expect(res.status).toBe(504)
    expect((await res.json()).error.code).toBe('timeout')
    expect(Date.now() - t).toBeLessThan(2000)
    expect(killMock).toHaveBeenCalledTimes(1)
    spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
    expect((await post(app, '/api/generator/turn', turn())).status).toBe(200)
  })

  it('the default timeout passed to the runner is 120000 and the configured one wins', async () => {
    const seen: number[] = []
    const probe = async (input: ClaudeRunInput) => {
      seen.push(input.timeoutMs)
      return { claudeSessionId: CSID, structuredOutput: clarifyOut }
    }
    await post(makeApp({ runner: probe }), '/api/generator/turn', turn())
    await post(makeApp({ runner: probe, claudeTimeoutMs: 777 }), '/api/generator/turn', turn())
    expect(seen).toEqual([120_000, 777])
  })

  it('timeout does not turn a later success into an error (timer cleared)', async () => {
    spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
    const app = makeApp({ claudeTimeoutMs: 30 })
    expect((await post(app, '/api/generator/turn', turn())).status).toBe(200)
    await new Promise((r) => setTimeout(r, 80))
    expect(killMock).not.toHaveBeenCalled()
  })
})

describe('QA real socket (AC40: client disconnect, AC41 loopback)', () => {
  it('a client that drops the connection kills the child and frees the session', async () => {
    const app = makeApp()
    killMock.mockImplementation(() => queueMicrotask(() => children[0]!.emit('close', null)))
    const server = startServer(app, 0)
    await new Promise<void>((r) => server.once('listening', () => r()))
    const { port, address } = server.address() as AddressInfo
    try {
      expect(address).toBe('127.0.0.1')
      const body = JSON.stringify(turn())
      const req = httpRequest({ host: '127.0.0.1', port, path: '/api/generator/turn', method: 'POST', headers: { ...auth, 'content-length': Buffer.byteLength(body) } })
      req.on('error', () => {})
      req.end(body)
      await until(() => children.length === 1)
      req.destroy()
      await until(() => killMock.mock.calls.length === 1)
      expect(killMock).toHaveBeenCalledWith(children[0]!.pid)
      // the run settles and the key is free again
      await new Promise((r) => setTimeout(r, 50))
      spawnBehavior = (c) => c.finish(0, envelope(clarifyOut))
      const res = await post(app, '/api/generator/turn', turn())
      expect(res.status).toBe(200)
    } finally {
      server.close()
    }
  })
})

describe('QA argv through a real process (AC29, AC44)', () => {
  const run = (args: string[]): Promise<string[]> =>
    new Promise((resolve, reject) => {
      const c = realSpawn(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', '--', ...args], {
        shell: false,
        windowsHide: true,
      })
      let out = ''
      c.stdout.on('data', (d) => (out += d))
      c.on('error', reject)
      c.on('close', () => resolve(JSON.parse(out) as string[]))
    })

  it('both real JSON schemas and the empty --tools value arrive byte-exact (no shell quoting loss)', async () => {
    for (const schema of [clarifyJsonSchema, generationJsonSchema]) {
      const args = buildClaudeArgs({ schema, maxTurns: CLAUDE_MAX_TURNS, resumeId: CSID })
      expect(await run(args)).toEqual(args)
      const tools = args.indexOf('--tools')
      expect(args[tools + 1]).toBe('')
    }
  })
})

describe('QA killTree on a real process tree (AC40, AC45)', () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const sleeper = 'setInterval(()=>{},1000)'

  it('kills a parent and its grandchild; a second kill of the dead pid does not throw', async () => {
    const parentSrc =
      "const {spawn}=require('node:child_process');" +
      `const g=spawn(process.execPath,['-e',${JSON.stringify(sleeper)}],{stdio:'ignore'});` +
      "process.stdout.write(String(g.pid)+'\\n');" +
      sleeper
    const parent: ChildProcess = realSpawn(process.execPath, ['-e', parentSrc], {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    })
    let grandPid = 0
    try {
      grandPid = await new Promise<number>((resolve, reject) => {
        let buf = ''
        parent.stdout!.on('data', (d) => {
          buf += d
          if (buf.includes('\n')) resolve(Number(buf.trim()))
        })
        parent.on('error', reject)
        setTimeout(() => reject(new Error('no grandchild pid')), 10_000)
      })
      expect(alive(parent.pid!)).toBe(true)
      expect(alive(grandPid)).toBe(true)
      killTree(parent.pid!)
      await until(() => !alive(parent.pid!) && !alive(grandPid), 10_000)
      expect(() => killTree(parent.pid!)).not.toThrow()
    } finally {
      for (const pid of [parent.pid, grandPid]) {
        if (pid)
          try {
            process.kill(pid, 'SIGKILL')
          } catch {
            /* already gone */
          }
      }
    }
  }, 30_000)

  it('an undefined-like or unused pid never throws', () => {
    expect(() => killTree(2_147_483_000)).not.toThrow()
  })
})

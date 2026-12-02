import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildClaudeArgs } from './args'
import { ClaudeError, runClaude, type ClaudeRunInput } from './run'

type SpawnFn = typeof import('node:child_process').spawn

class FakeChild extends EventEmitter {
  pid = 999
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  stdinText = ''
  constructor() {
    super()
    this.stdin.on('data', (c: Buffer) => (this.stdinText += c.toString()))
  }
  /** Emits output then `close`. */
  finish(code: number | null, stdout = '', stderr = '') {
    if (stdout) this.stdout.write(stdout)
    if (stderr) this.stderr.write(stderr)
    this.emit('close', code)
  }
}

const schema = { type: 'object' }
const SID = '6a9448bf-0000-4000-8000-000000000001'
const ok = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    stop_reason: 'tool_use',
    session_id: SID,
    is_error: false,
    subtype: 'success',
    structured_output: { answer: 'pong' },
    ...extra,
  })

let tmpRoot: string
let child: FakeChild
let spawn: ReturnType<typeof vi.fn>
let killTree: ReturnType<typeof vi.fn<(pid: number) => void>>
let cwdAtSpawn: { exists: boolean; entries: string[] } | null

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'run-test-'))
  child = new FakeChild()
  cwdAtSpawn = null
  spawn = vi.fn((_bin: string, _args: string[], opts: { cwd: string }) => {
    cwdAtSpawn = { exists: existsSync(opts.cwd), entries: readdirSync(opts.cwd) }
    return child
  })
  killTree = vi.fn()
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(tmpRoot, { recursive: true, force: true })
})

function start(over: Partial<ClaudeRunInput> = {}, graceMs?: number) {
  return runClaude(
    { bin: 'claude', prompt: 'hello prompt', schema, maxTurns: 3, timeoutMs: 60_000, ...over },
    { spawn: spawn as unknown as SpawnFn, killTree, tmpRoot, killGraceMs: graceMs },
  )
}

/** Lets the async mkdtemp finish so the child is spawned. */
const spawned = () => vi.waitFor(() => expect(spawn).toHaveBeenCalled())

async function code(p: Promise<unknown>) {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  )
  expect(e).toBeInstanceOf(ClaudeError)
  return e as ClaudeError
}

describe('runClaude success', () => {
  it('spawns with shell:false, args from buildClaudeArgs, prompt on stdin, and returns structured output', async () => {
    const p = start({ resumeId: SID })
    await spawned()
    child.finish(0, ok())
    await expect(p).resolves.toEqual({ claudeSessionId: SID, structuredOutput: { answer: 'pong' } })

    const [bin, args, opts] = spawn.mock.calls[0]!
    expect(bin).toBe('claude')
    expect(args).toEqual(buildClaudeArgs({ schema, maxTurns: 3, resumeId: SID }))
    expect(opts.shell).toBe(false)
    expect(child.stdinText).toBe('hello prompt')
    expect(child.stdin.writableEnded).toBe(true)
  })

  it('treats stop_reason tool_use as success (AC44 spike)', async () => {
    const p = start()
    await spawned()
    child.finish(0, ok({ stop_reason: 'tool_use' }))
    await expect(p).resolves.toMatchObject({ claudeSessionId: SID })
  })
})

describe('runClaude isolation (ADR-0003 §4, §7)', () => {
  it('passes a filtered env: no BRIDGE_*, VITE_*, LIVE_TEST_*; PATH kept', async () => {
    vi.stubEnv('BRIDGE_TOKEN', 'secret-token')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'anon')
    vi.stubEnv('LIVE_TEST_USER_A_PASSWORD', 'pw')
    vi.stubEnv('PATH', '/some/bin')
    const p = start()
    await spawned()
    child.finish(0, ok())
    await p

    const env = spawn.mock.calls[0]![2].env as NodeJS.ProcessEnv
    expect(Object.keys(env).filter((k) => /^(BRIDGE_|VITE_|LIVE_TEST_)/.test(k))).toEqual([])
    expect(env.PATH).toBe('/some/bin')
  })

  it('runs in a fresh empty temp dir under the given root and removes it afterwards', async () => {
    const p = start()
    await spawned()
    const cwd = spawn.mock.calls[0]![2].cwd as string
    expect(cwd.startsWith(tmpRoot)).toBe(true)
    expect(cwdAtSpawn).toEqual({ exists: true, entries: [] })
    child.finish(0, ok())
    await p
    expect(existsSync(cwd)).toBe(false)
  })

  it('removes the temp dir after a failure too', async () => {
    const p = start()
    await spawned()
    const cwd = spawn.mock.calls[0]![2].cwd as string
    child.finish(1, '', 'boom')
    await code(p)
    expect(existsSync(cwd)).toBe(false)
  })

  it('uses a different temp dir per run', async () => {
    const p1 = start()
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1))
    const first = child
    child = new FakeChild()
    const p2 = start()
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2))
    first.finish(0, ok())
    child.finish(0, ok())
    await Promise.all([p1, p2])
    expect(spawn.mock.calls[0]![2].cwd).not.toBe(spawn.mock.calls[1]![2].cwd)
  })
})

describe('runClaude failure mapping', () => {
  it('unknown --resume (exit 1, empty stdout, stderr text) -> session_expired 410', async () => {
    const p = start({ resumeId: SID })
    await spawned()
    child.finish(1, '', `No conversation found with session ID: ${SID}`)
    const e = await code(p)
    expect([e.code, e.status]).toEqual(['session_expired', 410])
  })

  it('exit 1 with empty stdout but another stderr -> claude_failed', async () => {
    const p = start()
    await spawned()
    child.finish(1, '', 'something else')
    expect((await code(p)).code).toBe('claude_failed')
  })

  it('ENOENT on the error event -> claude_unavailable 503', async () => {
    const p = start()
    await spawned()
    child.emit('error', Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' }))
    const e = await code(p)
    expect([e.code, e.status]).toEqual(['claude_unavailable', 503])
  })

  it('ENOENT thrown by spawn -> claude_unavailable', async () => {
    spawn.mockImplementation(() => {
      throw Object.assign(new Error('x'), { code: 'ENOENT' })
    })
    expect((await code(start())).code).toBe('claude_unavailable')
  })

  it('another spawn error -> claude_failed 502', async () => {
    const p = start()
    await spawned()
    child.emit('error', Object.assign(new Error('EACCES'), { code: 'EACCES' }))
    const e = await code(p)
    expect([e.code, e.status]).toEqual(['claude_failed', 502])
  })

  it.each([
    ['non-zero exit with JSON', 2, ok()],
    ['killed by signal', null, ''],
    ['empty stdout', 0, ''],
    ['non-JSON stdout', 0, 'not json'],
    ['JSON that is not an object', 0, '42'],
    ['is_error true', 0, ok({ is_error: true })],
    ['no structured_output (N2)', 0, JSON.stringify({ is_error: false, session_id: SID, result: 'text' })],
    ['null structured_output', 0, ok({ structured_output: null })],
  ])('%s -> claude_failed 502', async (_name, exit, stdout) => {
    const p = start()
    await spawned()
    child.finish(exit, stdout)
    const e = await code(p)
    expect([e.code, e.status]).toEqual(['claude_failed', 502])
  })

  it('error messages never contain stderr, stdout or env values (E13)', async () => {
    vi.stubEnv('BRIDGE_TOKEN', 'secret-token')
    const p = start()
    await spawned()
    child.finish(1, '', 'leaked secret-token in stderr')
    const e = await code(p)
    expect(JSON.stringify([e.message, e.code, e.status, e.cause])).not.toMatch(/secret-token|leaked|stderr/)
  })
})

describe('runClaude timeout and cancel', () => {
  it('kills the tree on timeout and rejects with timeout 504 once the child closes', async () => {
    const p = start({ timeoutMs: 30 })
    await spawned()
    await vi.waitFor(() => expect(killTree).toHaveBeenCalledWith(999))
    child.finish(1, ok()) // output after a kill is ignored
    const e = await code(p)
    expect([e.code, e.status]).toEqual(['timeout', 504])
  })

  it('caller abort kills the tree and rejects with canceled 499', async () => {
    const ac = new AbortController()
    const p = start({ signal: ac.signal })
    await spawned()
    ac.abort()
    expect(killTree).toHaveBeenCalledTimes(1)
    expect(killTree).toHaveBeenCalledWith(999)
    child.finish(null)
    const e = await code(p)
    expect([e.code, e.status]).toEqual(['canceled', 499])
  })

  it('an already aborted signal rejects canceled without spawning or creating a temp dir', async () => {
    const ac = new AbortController()
    ac.abort()
    expect((await code(start({ signal: ac.signal }))).code).toBe('canceled')
    expect(spawn).not.toHaveBeenCalled()
    expect(readdirSync(tmpRoot)).toEqual([])
  })

  it('an abort while the temp dir is being created cancels without spawning and cleans up (F1, F2)', async () => {
    const ac = new AbortController()
    const p = start({ signal: ac.signal, timeoutMs: 1_500 })
    ac.abort() // synchronously, before mkdtemp resolves
    const e = await code(p)
    expect([e.code, e.status]).toEqual(['canceled', 499])
    expect(spawn).not.toHaveBeenCalled()
    expect(readdirSync(tmpRoot)).toEqual([])
  })

  it('gives up after the kill grace if close never comes, and still cleans up', async () => {
    const ac = new AbortController()
    const p = start({ signal: ac.signal }, 20)
    await spawned()
    const cwd = spawn.mock.calls[0]![2].cwd as string
    ac.abort()
    expect((await code(p)).code).toBe('canceled')
    expect(existsSync(cwd)).toBe(false)
  })

  it('a timeout and a later abort kill only once', async () => {
    const ac = new AbortController()
    const p = start({ timeoutMs: 30, signal: ac.signal })
    await spawned()
    await vi.waitFor(() => expect(killTree).toHaveBeenCalledTimes(1))
    ac.abort()
    expect(killTree).toHaveBeenCalledTimes(1)
    child.finish(null)
    expect((await code(p)).code).toBe('timeout')
  })

  it('does not kill after a normal finish when the signal aborts later', async () => {
    const ac = new AbortController()
    const p = start({ signal: ac.signal })
    await spawned()
    child.finish(0, ok())
    await p
    ac.abort()
    expect(killTree).not.toHaveBeenCalled()
  })
})

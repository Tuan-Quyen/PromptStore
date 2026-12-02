import { spawn as nodeSpawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildClaudeArgs } from './args'
import { childEnv } from './childEnv'
import { killTree as defaultKillTree } from './killTree'

/** Bridge API error codes a run can end with (ARCHITECTURE § Bridge API). */
export type ClaudeErrorCode = 'session_expired' | 'claude_unavailable' | 'timeout' | 'canceled' | 'claude_failed'

const STATUS: Record<ClaudeErrorCode, 410 | 502 | 503 | 504 | 499> = {
  session_expired: 410,
  claude_unavailable: 503,
  timeout: 504,
  canceled: 499,
  claude_failed: 502,
}

// Fixed texts: never raw stderr, stdout or env values (PROM-E13).
const MESSAGE: Record<ClaudeErrorCode, string> = {
  session_expired: 'The Claude session has expired',
  claude_unavailable: 'Claude CLI is not available',
  timeout: 'Claude took too long to answer',
  canceled: 'The request was canceled',
  claude_failed: 'Claude failed to produce a result',
}

export class ClaudeError extends Error {
  readonly code: ClaudeErrorCode
  readonly status: number
  constructor(code: ClaudeErrorCode) {
    super(MESSAGE[code])
    this.name = 'ClaudeError'
    this.code = code
    this.status = STATUS[code]
  }
}

export type ClaudeRunInput = {
  bin: string
  prompt: string
  schema: Record<string, unknown>
  maxTurns: number
  resumeId?: string | undefined
  timeoutMs: number
  signal?: AbortSignal | undefined
}

export type ClaudeRunResult = {
  claudeSessionId: string
  /** Raw `structured_output`; the caller re-validates it with Zod (schema_violation 422, PROM-T16). */
  structuredOutput: unknown
}

export type ClaudeRunDeps = {
  spawn?: typeof nodeSpawn
  killTree?: (pid: number) => void
  /** Parent of the per-run temp dir; defaults to os.tmpdir(). */
  tmpRoot?: string
  /** After an abort, how long to wait for the child's `close` before giving up on it. */
  killGraceMs?: number
}

const STDERR_CAP = 8 * 1024
const KILL_GRACE_MS = 5_000
const RESUME_MISSING = /No conversation found with session ID/

/**
 * Runs one `claude -p` call (ADR-0003 §3-5): args only from buildClaudeArgs, `shell: false`,
 * filtered env, empty temp cwd removed afterwards, prompt on stdin. One AbortController joins the
 * caller's signal and the timeout; either kills the process tree. Throws ClaudeError.
 */
export async function runClaude(input: ClaudeRunInput, deps: ClaudeRunDeps = {}): Promise<ClaudeRunResult> {
  const { spawn = nodeSpawn, killTree = defaultKillTree, tmpRoot = tmpdir(), killGraceMs = KILL_GRACE_MS } = deps
  const { bin, prompt, schema, maxTurns, resumeId, timeoutMs, signal } = input

  if (signal?.aborted) throw new ClaudeError('canceled')
  const cwd = await mkdtemp(join(tmpRoot, 'promptstore-claude-'))
  try {
    // An abort that fired while mkdtemp ran never reaches the listeners added in execute(): re-check here.
    if (signal?.aborted) throw new ClaudeError('canceled')
    return await execute()
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {})
  }

  function execute(): Promise<ClaudeRunResult> {
    return new Promise<ClaudeRunResult>((resolve, reject) => {
      const controller = new AbortController()
      let reason: 'timeout' | 'canceled' | null = null
      let settled = false
      let graceTimer: NodeJS.Timeout | undefined
      const proc: { pid?: number | undefined } = {}

      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        clearTimeout(graceTimer)
        controller.signal.removeEventListener('abort', onAbort)
        signal?.removeEventListener('abort', onCallerAbort)
        fn()
      }
      const fail = (code: ClaudeErrorCode) => finish(() => reject(new ClaudeError(code)))

      // One controller: the caller's signal and the timeout both abort it; its listener kills the tree.
      const onAbort = () => {
        if (proc.pid !== undefined) killTree(proc.pid)
        // Do not hang if `close` never comes after the kill.
        graceTimer = setTimeout(() => fail(reason ?? 'canceled'), killGraceMs)
      }
      controller.signal.addEventListener('abort', onAbort, { once: true })
      const abort = (why: 'timeout' | 'canceled') => {
        if (reason) return
        reason = why
        controller.abort()
      }
      const onCallerAbort = () => abort('canceled')
      const timer = setTimeout(() => abort('timeout'), timeoutMs)
      signal?.addEventListener('abort', onCallerAbort, { once: true })

      let child: ReturnType<typeof nodeSpawn>
      try {
        child = spawn(bin, buildClaudeArgs({ schema, maxTurns, resumeId }), {
          shell: false,
          cwd,
          env: childEnv(process.env),
          windowsHide: true,
          detached: process.platform !== 'win32',
          stdio: ['pipe', 'pipe', 'pipe'],
        })
      } catch (e) {
        fail((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'claude_unavailable' : 'claude_failed')
        return
      }
      proc.pid = child.pid

      const out: Buffer[] = []
      let err = ''
      child.stdout?.on('data', (chunk: Buffer | string) => out.push(Buffer.from(chunk)))
      child.stderr?.on('data', (chunk: Buffer | string) => {
        if (err.length < STDERR_CAP) err += chunk.toString()
      })
      child.stdin?.on('error', () => {}) // EPIPE when the child dies early; close/error decides
      child.stdin?.end(prompt)

      child.on('error', (e: NodeJS.ErrnoException) => fail(e.code === 'ENOENT' ? 'claude_unavailable' : 'claude_failed'))
      child.on('close', (code: number | null) => {
        if (reason) return fail(reason)
        const stdout = Buffer.concat(out).toString('utf8').trim()
        finish(() => {
          try {
            resolve(interpret(code, stdout, err, resumeId))
          } catch (e) {
            reject(e)
          }
        })
      })

      // The caller may already have aborted between the entry check and here: kill at once.
      if (reason && proc.pid !== undefined) killTree(proc.pid)
    })
  }
}

function interpret(code: number | null, stdout: string, stderr: string, resumeId: string | undefined): ClaudeRunResult {
  if (code === 1 && stdout === '' && RESUME_MISSING.test(stderr)) throw new ClaudeError('session_expired')
  if (code !== 0 || stdout === '') throw new ClaudeError('claude_failed')

  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    throw new ClaudeError('claude_failed')
  }
  if (typeof parsed !== 'object' || parsed === null) throw new ClaudeError('claude_failed')
  const body = parsed as Record<string, unknown>
  // `stop_reason: "tool_use"` is normal on success (spike); only is_error and a missing output fail.
  if (body.is_error === true) throw new ClaudeError('claude_failed')
  if (body.structured_output === undefined || body.structured_output === null) throw new ClaudeError('claude_failed')
  const claudeSessionId = typeof body.session_id === 'string' && body.session_id ? body.session_id : resumeId
  if (!claudeSessionId) throw new ClaudeError('claude_failed')
  return { claudeSessionId, structuredOutput: body.structured_output }
}

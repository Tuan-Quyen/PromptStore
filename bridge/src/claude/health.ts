import { execFile } from 'node:child_process'
import { childEnv } from './childEnv'

export type ClaudeHealth = { available: boolean; version: string | null }

/** Runs `<bin> --version`; resolves stdout or rejects (ENOENT, non-zero exit, timeout). */
export type VersionRunner = (bin: string, timeoutMs: number) => Promise<string>

export const VERSION_TIMEOUT_MS = 5_000
export const HEALTH_CACHE_MS = 30_000

export const runVersion: VersionRunner = (bin, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(
      bin,
      ['--version'],
      { shell: false, timeout: timeoutMs, windowsHide: true, killSignal: 'SIGKILL', env: childEnv(process.env) },
      (err, stdout) => (err ? reject(err) : resolve(String(stdout))),
    )
  })

/** Only `available: true` is cached; a failure re-runs on the next call so a fresh install is seen at once. */
export function createHealthChecker(opts: {
  bin: string
  run?: VersionRunner
  now?: () => number
  timeoutMs?: number
  cacheMs?: number
}): () => Promise<ClaudeHealth> {
  const { bin, run = runVersion, now = Date.now, timeoutMs = VERSION_TIMEOUT_MS, cacheMs = HEALTH_CACHE_MS } = opts
  let cached: { value: ClaudeHealth; at: number } | null = null

  return async () => {
    if (cached && now() - cached.at < cacheMs) return cached.value
    try {
      const out = await run(bin, timeoutMs)
      const version = /\d+\.\d+\.\d+\S*/.exec(out)?.[0] ?? null
      if (!version) return { available: false, version: null }
      const value = { available: true, version }
      cached = { value, at: now() }
      return value
    } catch {
      return { available: false, version: null }
    }
  }
}

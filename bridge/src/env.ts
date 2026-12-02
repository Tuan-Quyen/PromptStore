import path from 'node:path'
import { BRIDGE_TOKEN_MIN_LENGTH } from '@shared/constants'
import { parseAllowedOrigin, type AllowedOrigin } from '@shared/allowedOrigin'

export type BridgeEnv = {
  token: string
  port: number
  allowed: AllowedOrigin
  claudeTimeoutMs: number
  /** Absolute dirs from LIBRARY_EXTRA_PLUGIN_DIRS; empty when unset or blank (LIB-E17). */
  extraPluginDirs: string[]
}

/** Thrown for any bad variable; the message always names it (PROM-E19). */
export class EnvError extends Error {}

const DEFAULT_CLAUDE_TIMEOUT_MS = 120_000

function required(source: NodeJS.ProcessEnv, name: string): string {
  const value = source[name]?.trim()
  if (!value) throw new EnvError(`${name} is not set (add it to .env)`)
  return value
}

function parsePositiveInt(name: string, raw: string, max: number): number {
  if (!/^[1-9]\d*$/.test(raw) || Number(raw) > max) {
    throw new EnvError(`${name} must be an integer from 1 to ${max}`)
  }
  return Number(raw)
}

/** Splits by the OS path-list separator; empty segments are dropped, a relative one throws (LIB-E17). */
function parseExtraPluginDirs(raw: string | undefined): string[] {
  const dirs = (raw ?? '')
    .split(path.delimiter)
    .map((segment) => segment.trim())
    .filter(Boolean)
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) {
      throw new EnvError(`LIBRARY_EXTRA_PLUGIN_DIRS must list absolute folders only (not absolute: ${dir})`)
    }
  }
  return dirs
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): BridgeEnv {
  const token = required(source, 'BRIDGE_TOKEN')
  if (token.length < BRIDGE_TOKEN_MIN_LENGTH) {
    throw new EnvError(`BRIDGE_TOKEN must be at least ${BRIDGE_TOKEN_MIN_LENGTH} characters`)
  }
  const port = parsePositiveInt('BRIDGE_PORT', required(source, 'BRIDGE_PORT'), 65535)

  let allowed: AllowedOrigin
  try {
    allowed = parseAllowedOrigin(required(source, 'BRIDGE_ALLOWED_ORIGIN'))
  } catch (err) {
    throw err instanceof EnvError ? err : new EnvError((err as Error).message)
  }

  // Same port would make the dev proxy loop to itself or the bridge fail with EADDRINUSE.
  if (port === allowed.port) {
    throw new EnvError('BRIDGE_PORT must differ from the port in BRIDGE_ALLOWED_ORIGIN')
  }

  const rawTimeout = source.BRIDGE_CLAUDE_TIMEOUT_MS?.trim()
  const claudeTimeoutMs = rawTimeout
    ? parsePositiveInt('BRIDGE_CLAUDE_TIMEOUT_MS', rawTimeout, 3_600_000)
    : DEFAULT_CLAUDE_TIMEOUT_MS

  const extraPluginDirs = parseExtraPluginDirs(source.LIBRARY_EXTRA_PLUGIN_DIRS)

  return { token, port, allowed, claudeTimeoutMs, extraPluginDirs }
}

/** Loads .env into process.env (entries only; tests pass a plain object to loadEnv). */
export function loadEnvLocalFile(): void {
  try {
    process.loadEnvFile('.env')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
}

/** Entry helper: load the file, validate, exit 1 naming the variable on failure. */
export function loadEnvOrExit(): BridgeEnv {
  try {
    loadEnvLocalFile()
    return loadEnv()
  } catch (err) {
    console.error(`Bridge configuration error: ${(err as Error).message}`)
    process.exit(1)
  }
}

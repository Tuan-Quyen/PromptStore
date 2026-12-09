import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { BRIDGE_DEFAULT_PORT, BRIDGE_TOKEN_MIN_LENGTH, DEV_SERVER_PORT, LEGACY_DEV_SERVER_PORT } from '@shared/constants'
import { parseAllowedOrigin, type AllowedOrigin } from '@shared/allowedOrigin'

/** Thrown for a bad config file; the message names the field and the file, never the token. */
export class ConfigError extends Error {}

export type BridgeConfig = {
  port: number
  token: string
  /** Normalised origin string, as stored in the file. */
  allowedOrigin: string
  allowed: AllowedOrigin
  claudeTimeoutMs: number
  /** Absolute dirs, at most 20. */
  extraPluginDirs: string[]
}

export const CONFIG_FILE_NAME = 'bridge.json'
const DEFAULT_CLAUDE_TIMEOUT_MS = 120_000
const MAX_EXTRA_DIRS = 20
const MAX_DIR_LENGTH = 1024

/** `<project>/.data/bridge.json`; BRIDGE_CONFIG_PATH only lets tests and tools point elsewhere. */
export function defaultConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  return env.BRIDGE_CONFIG_PATH?.trim() || path.resolve(import.meta.dirname, '..', '..', '.data', CONFIG_FILE_NAME)
}

const fileSchema = z
  .strictObject({
    version: z.literal(1),
    port: z.number().int().min(1).max(65535),
    token: z.string().min(BRIDGE_TOKEN_MIN_LENGTH),
    allowedOrigin: z.string(),
    claudeTimeoutMs: z.number().int().min(1000).max(3_600_000),
    extraPluginDirs: z
      .array(
        z
          .string()
          .max(MAX_DIR_LENGTH)
          .refine((dir) => !dir.includes('\0'), 'must not contain NUL')
          .refine((dir) => path.isAbsolute(dir), 'must be an absolute folder'),
      )
      .max(MAX_EXTRA_DIRS),
  })
  .superRefine((value, ctx) => {
    try {
      const allowed = parseAllowedOrigin(value.allowedOrigin)
      if (allowed.port === value.port) {
        ctx.addIssue({ code: 'custom', path: ['port'], message: 'must differ from the port in allowedOrigin' })
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['allowedOrigin'],
        message: 'must be http://localhost:<port> or http://127.0.0.1:<port>',
      })
    }
  })

type ConfigFile = z.infer<typeof fileSchema>

function describeIssue(issue: z.core.$ZodIssue): string {
  const keys = issue.code === 'unrecognized_keys' ? issue.keys : [issue.path.join('.') || 'file']
  // Never echo a value (the token may be in it): the issue message is about the rule, not the input.
  const message = issue.code === 'unrecognized_keys' ? 'unknown field' : issue.message
  return `${keys.join(', ')}: ${message}`
}

function parseFile(raw: string, file: string): ConfigFile {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw new ConfigError(`${file} is not valid JSON`)
  }
  const result = fileSchema.safeParse(json)
  if (!result.success) {
    throw new ConfigError(`${file}: ${result.error.issues.map(describeIssue).join('; ')}`)
  }
  return result.data
}

function defaults(): ConfigFile {
  return {
    version: 1,
    port: BRIDGE_DEFAULT_PORT,
    token: randomBytes(32).toString('hex'),
    allowedOrigin: `http://localhost:${DEV_SERVER_PORT}`,
    claudeTimeoutMs: DEFAULT_CLAUDE_TIMEOUT_MS,
    extraPluginDirs: [],
  }
}

/** Temp file + rename; mode 0600 (ignored on Windows). */
function writeAtomic(file: string, value: ConfigFile): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  try {
    writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    renameSync(tmp, file)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
}

function toConfig(value: ConfigFile): BridgeConfig {
  return {
    port: value.port,
    token: value.token,
    allowedOrigin: value.allowedOrigin,
    allowed: parseAllowedOrigin(value.allowedOrigin),
    claudeTimeoutMs: value.claudeTimeoutMs,
    extraPluginDirs: value.extraPluginDirs,
  }
}

/** Reads and validates the file; a missing file is created with defaults and a random token. */
export function loadBridgeConfig(file: string = defaultConfigPath()): BridgeConfig {
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new ConfigError(`${file} cannot be read`)
    const created = defaults()
    writeAtomic(file, created)
    return toConfig(created)
  }
  const value = parseFile(raw, file)
  // Migrate only the old default origin; any other value is the user's choice. Restart-needed field, written before use.
  if (value.allowedOrigin.replace(/\/$/, '') === `http://localhost:${LEGACY_DEV_SERVER_PORT}`) {
    value.allowedOrigin = `http://localhost:${DEV_SERVER_PORT}`
    writeAtomic(file, value)
  }
  tightenMode(file)
  return toConfig(value)
}

/** An existing file may have been created or copied with a wider mode; it holds the bearer token (ignored on Windows). */
function tightenMode(file: string): void {
  try {
    chmodSync(file, 0o600)
  } catch {
    // Best effort: a read-only mount or unsupported OS must not stop the bridge.
  }
}

/**
 * Writes the two live settings into the existing file (read, merge, validate, temp file + rename) and leaves
 * every other field as the file has it, so a hand edit of port, token or origin waiting for a restart survives.
 * Throws when the file is missing or invalid or cannot be written; it never creates a file (that would mint a token).
 */
export function saveBridgeSettings(
  patch: { claudeTimeoutMs?: number; extraPluginDirs?: string[] },
  file: string = defaultConfigPath(),
): void {
  const current = parseFile(readFileSync(file, 'utf8'), file)
  const next = fileSchema.parse({
    ...current,
    ...(patch.claudeTimeoutMs !== undefined && { claudeTimeoutMs: patch.claudeTimeoutMs }),
    ...(patch.extraPluginDirs !== undefined && { extraPluginDirs: patch.extraPluginDirs }),
  })
  writeAtomic(file, next)
}

/** Entry helper: exit 1 naming the field on a bad file. */
export function loadBridgeConfigOrExit(file?: string): BridgeConfig {
  try {
    return loadBridgeConfig(file)
  } catch (err) {
    console.error(`Bridge configuration error: ${(err as Error).message}`)
    process.exit(1)
  }
}

const LEGACY_ENV_NAMES = [
  'BRIDGE_TOKEN',
  'BRIDGE_PORT',
  'BRIDGE_ALLOWED_ORIGIN',
  'BRIDGE_CLAUDE_TIMEOUT_MS',
  'LIBRARY_EXTRA_PLUGIN_DIRS',
] as const

/** Names (never values) of settings that moved from .env to .data/bridge.json and are still set. */
export function findLegacyEnvNames(env: NodeJS.ProcessEnv = process.env): string[] {
  return LEGACY_ENV_NAMES.filter((name) => env[name]?.trim())
}

import { z } from 'zod'

const SHA256_HEX = /^[0-9a-f]{64}$/

/**
 * Variables the SPA needs, in the order the first bad one is reported (PROM-E19). `name` is what the
 * config-error screen shows (what the user edits in .env); `key` is what the SPA actually reads.
 * The admin email never reaches the bundle: vite.config.ts injects only its SHA-256 as
 * `VITE_ADMIN_EMAIL_SHA256`, computed from the server-side `ADMIN_EMAIL`.
 */
const ENV_VARS = [
  { name: 'VITE_SUPABASE_URL', key: 'VITE_SUPABASE_URL', schema: z.url() },
  { name: 'VITE_SUPABASE_PUBLISHABLE_KEY', key: 'VITE_SUPABASE_PUBLISHABLE_KEY', schema: z.string().min(1) },
  { name: 'ADMIN_EMAIL', key: 'VITE_ADMIN_EMAIL_SHA256', schema: z.string().regex(SHA256_HEX) },
] as const

export type Env = {
  supabaseUrl: string
  supabasePublishableKey: string
  /** SHA-256 hex of the trimmed, lower-cased admin email; compare with `isAdminEmail`. */
  adminEmailSha256: string
}

/** Names the variable at fault; `message` is the text for the config-error screen. */
export class ConfigError extends Error {
  readonly variable: string

  constructor(variable: string, message: string) {
    super(message)
    this.name = 'ConfigError'
    this.variable = variable
  }
}

export type EnvResult = { ok: true; env: Env } | { ok: false; error: ConfigError }

/** Blank and whitespace-only values count as not set, so the gate can never open by accident. */
export function readEnv(source: Record<string, unknown>): EnvResult {
  const values: Record<string, string> = {}
  for (const { name, key, schema } of ENV_VARS) {
    const raw = source[key]
    const value = typeof raw === 'string' ? raw.trim() : ''
    if (value === '') {
      return { ok: false, error: new ConfigError(name, `${name} is not set in .env`) }
    }
    if (!schema.safeParse(value).success) {
      return { ok: false, error: new ConfigError(name, `${name} in .env is not valid`) }
    }
    values[key] = value
  }
  return {
    ok: true,
    env: {
      supabaseUrl: values.VITE_SUPABASE_URL,
      supabasePublishableKey: values.VITE_SUPABASE_PUBLISHABLE_KEY,
      adminEmailSha256: values.VITE_ADMIN_EMAIL_SHA256,
    },
  }
}

/**
 * Parsed once at load. The app entry checks `envResult.ok` and shows the config-error screen
 * BEFORE importing anything that calls `getEnv()` (supabase.ts does, at import time).
 * Keys are read by name so a build inlines only these three values. Vite itself serves every VITE_* variable
 * (dev) or inlines what the code references (build); vite.config.ts therefore refuses to start while a
 * VITE_* variable outside the allowlist is set (a leftover VITE_ADMIN_EMAIL or VITE_ADMIN_PASSWORD).
 */
export const envResult: EnvResult = readEnv({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  VITE_ADMIN_EMAIL_SHA256: import.meta.env.VITE_ADMIN_EMAIL_SHA256,
})

/** Returns the validated env or throws the `ConfigError` naming the first bad variable. */
export function getEnv(): Env {
  if (!envResult.ok) throw envResult.error
  return envResult.env
}

import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type ServerOptions, type UserConfig } from 'vite'
// Relative on purpose: this file is loaded by Vite before its own `@shared` alias exists.
import { DEV_SERVER_PORT } from './shared/constants'

/**
 * Dev server host and port (ADR-0010). The browser calls the bridge directly, so there is no `/api` proxy and no
 * `BRIDGE_*` here: the bridge's own allowed origin defaults to this same host and port (`bridge/src/config.ts`).
 */
export function buildServerConfig(): ServerOptions {
  return {
    host: 'localhost',
    port: DEV_SERVER_PORT,
    // Exit instead of drifting to another port, which the bridge's allowed origin would reject.
    strictPort: true,
  }
}

/** `VITE_*` names the SPA may receive: the two public Supabase values. The admin gate is an account role (ADR-0011). */
const ALLOWED_VITE_VARS: ReadonlySet<string> = new Set([
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
])

/** Old name -> new name, so the guard error says what to rename instead of just "remove". Names only. */
const RENAMED_VITE_VARS: Readonly<Record<string, string>> = {
  VITE_ADMIN_EMAIL: 'ADMIN_EMAIL',
  VITE_ADMIN_PASSWORD: 'ADMIN_PASSWORD',
  VITE_SUPABASE_ANON_KEY: 'VITE_SUPABASE_PUBLISHABLE_KEY',
}

/**
 * Names Vite itself reads or writes in `process.env`; they carry no app data and must not fail a legit setup.
 * Source: node_modules/vite/dist/node/chunks/node.js (8.4.0): `process.env.VITE_USER_NODE_ENV` (l.8376, 38511; written
 * when `.env` sets NODE_ENV), `VITE_DEBUG_FILTER` (l.3638), `VITE_DEPRECATION_TRACE` (l.4480),
 * `VITE_CONFIG_NATIVE_IGNORE_WARNING` (l.38858). `VITE_CJS_TRACE` and `VITE_CJS_IGNORE_WARNING` are read by other Vite
 * versions (not present in 8.4.0), kept so a shell that sets them still starts.
 */
const VITE_INTERNAL_VARS: ReadonlySet<string> = new Set([
  'VITE_USER_NODE_ENV',
  'VITE_CJS_TRACE',
  'VITE_CJS_IGNORE_WARNING',
  'VITE_CONFIG_NATIVE_IGNORE_WARNING',
  'VITE_DEBUG_FILTER',
  'VITE_DEPRECATION_TRACE',
])

/** Names (never values) of `VITE_*` variables outside both allowlists; sorted for stable output. */
export function findForbiddenViteVars(env: Record<string, string | undefined>): string[] {
  return Object.keys(env)
    .filter((name) => name.startsWith('VITE_') && !ALLOWED_VITE_VARS.has(name) && !VITE_INTERNAL_VARS.has(name))
    .sort()
}

/**
 * Vite serves every `VITE_*` variable to the browser (`import.meta.env`), so a leftover such as
 * VITE_ADMIN_PASSWORD would be exposed. Throws naming only the variables, never their values.
 */
export function assertNoForbiddenViteVars(env: Record<string, string | undefined>): void {
  const names = findForbiddenViteVars(env)
  if (names.length === 0) return
  const renames = names.filter((name) => name in RENAMED_VITE_VARS).map((name) => `${name} to ${RENAMED_VITE_VARS[name]}`)
  throw new Error(
    `Remove or rename these variables in .env (the VITE_ prefix sends them to the browser): ${names.join(', ')}.` +
      (renames.length > 0 ? ` Rename ${renames.join('; ')}.` : ''),
  )
}

/**
 * The bridge exists only behind the dev server (ADR-0009): `vite build` and `vite preview` produce the hosted SPA,
 * so the `server` block is built only here and `__BRIDGE_ENABLED__` lets the bundler drop
 * every bridge-only branch. Pure: takes the env as an argument so tests never touch `.env`.
 */
export function buildViteConfig(
  { command, isPreview = false }: { command: 'build' | 'serve'; mode: string; isPreview?: boolean },
  env: Record<string, string | undefined>,
): UserConfig {
  assertNoForbiddenViteVars(env)
  const bridge = command === 'serve' && !isPreview
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, 'src'),
        '@shared': path.resolve(import.meta.dirname, 'shared'),
      },
    },
    define: {
      __BRIDGE_ENABLED__: JSON.stringify(bridge),
    },
    ...(bridge ? { server: buildServerConfig() } : {}),
  }
}

export default defineConfig((configEnv) => buildViteConfig(configEnv, loadEnv(configEnv.mode, process.cwd(), '')))

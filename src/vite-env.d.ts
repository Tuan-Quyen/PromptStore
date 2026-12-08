/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string
  /** Injected by vite.config.ts (`define`) from the server-side ADMIN_EMAIL; never the email itself. */
  readonly VITE_ADMIN_EMAIL_SHA256: string
}

/**
 * Compile-time constant from vite.config.ts (`define`): true only for the dev server, where the local bridge runs.
 * False in `vite build` / `vite preview` (hosted, ADR-0009). Reference it directly in conditionals so dead branches drop.
 * Tests set it with `vi.stubGlobal`; src/test/setup.ts defaults it to true.
 */
declare const __BRIDGE_ENABLED__: boolean

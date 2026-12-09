/**
 * Build-time defaults for the Supabase connection (ADR-0011). Both are optional: the connection is
 * normally chosen at runtime (`@/lib/connection/supabaseConfig`), these only fill in when nothing is saved
 * in the browser. No admin value is a build input: the admin gate reads `app_metadata.role` from the account.
 */
export type BuildDefaults = {
  supabaseUrl: string
  supabasePublishableKey: string
}

/** Blank and whitespace-only values count as not set; either one missing means no default at all. */
export function readBuildDefaults(source: Record<string, unknown>): BuildDefaults | null {
  const read = (key: string) => (typeof source[key] === 'string' ? (source[key] as string).trim() : '')
  const supabaseUrl = read('VITE_SUPABASE_URL')
  const supabasePublishableKey = read('VITE_SUPABASE_PUBLISHABLE_KEY')
  if (supabaseUrl === '' || supabasePublishableKey === '') return null
  return { supabaseUrl, supabasePublishableKey }
}

/**
 * Read at call time. Keys are read by name so a build inlines only these two values. Vite itself serves every
 * VITE_* variable (dev) or inlines what the code references (build); vite.config.ts therefore refuses to start
 * while a VITE_* variable outside the allowlist is set (a leftover VITE_ADMIN_EMAIL or VITE_ADMIN_PASSWORD).
 */
export function getBuildDefaults(): BuildDefaults | null {
  return readBuildDefaults({
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  })
}

import { createClient } from '@supabase/supabase-js'
import { resolveSupabaseConfig } from '@/lib/connection/supabaseConfig'

const config = resolveSupabaseConfig()
// The entry (main.tsx) shows the connect screen before importing anything that reaches this module.
if (!config) throw new Error('Supabase is not configured')

/** Browser client; the session is kept in localStorage and refreshed automatically (PROM-AC2). */
export const supabase = createClient(config.url, config.publishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})

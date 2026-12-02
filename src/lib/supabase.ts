import { createClient } from '@supabase/supabase-js'
import { getEnv } from '@/lib/env'

const { supabaseUrl, supabasePublishableKey } = getEnv()

/** Browser client; the session is kept in localStorage and refreshed automatically (PROM-AC2). */
export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})

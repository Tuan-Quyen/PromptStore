/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string
  /** Injected by vite.config.ts (`define`) from the server-side ADMIN_EMAIL; never the email itself. */
  readonly VITE_ADMIN_EMAIL_SHA256: string
}

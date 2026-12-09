import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import { ConnectSupabaseScreen } from '@/app/ConnectSupabaseScreen'
import { resolveSupabaseConfig } from '@/lib/connection/supabaseConfig'

/**
 * The connection is resolved before the app is imported: `@/lib/supabase` builds its client at import time and
 * would throw a blank page instead of the connect screen (UISET-AC8).
 */
async function main() {
  const container = document.getElementById('root')
  if (!container) throw new Error('#root not found')
  const root = createRoot(container)
  if (!resolveSupabaseConfig()) {
    root.render(
      <StrictMode>
        <ConnectSupabaseScreen />
      </StrictMode>,
    )
    return
  }
  const { App } = await import('@/app/App')
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void main()

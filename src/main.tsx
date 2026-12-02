import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import { ConfigErrorScreen } from '@/app/ConfigErrorScreen'
import { envResult } from '@/lib/env'

/**
 * The env is checked before the app is imported: `@/lib/supabase` reads it at import time and would
 * throw a blank page instead of the config-error screen (PROM-E19).
 */
async function main() {
  const container = document.getElementById('root')
  if (!container) throw new Error('#root not found')
  const root = createRoot(container)
  if (!envResult.ok) {
    root.render(
      <StrictMode>
        <ConfigErrorScreen error={envResult.error} />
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

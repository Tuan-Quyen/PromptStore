import path from 'node:path'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

// Live tests write to the real Supabase project, so they are not a project of vitest.config.ts: only
// `npm run test:live` loads this file, and a bare `npx vitest run` can neither run them nor read .env.
const root = import.meta.dirname

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(root, 'src'),
      '@shared': path.resolve(root, 'shared'),
    },
  },
  // Only the two prefixes below reach the tests; Vite's own .env loading stays off.
  envDir: false,
  test: {
    name: 'live',
    environment: 'node',
    include: ['supabase/tests/**/*.live.test.ts'],
    // Mode `live-test`: .env, .env.local, .env.live-test[.local].
    env: loadEnv('live-test', root, ['VITE_SUPABASE_', 'LIVE_TEST_']),
  },
})

import path from 'node:path'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

// Standalone on purpose: never import vite.config.ts (it loads the real .env).
const root = import.meta.dirname
const alias = {
  '@': path.resolve(root, 'src'),
  '@shared': path.resolve(root, 'shared'),
}

const fakeEnv = {
  VITE_SUPABASE_URL: 'http://127.0.0.1:9',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
}

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  // `false` disables .env file loading (Vite docs), so mode `test` never reads .env.
  envDir: false,
  test: {
    env: fakeEnv,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}', 'shared/**/*.test.ts'],
          setupFiles: ['src/test/setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'bridge',
          environment: 'node',
          include: ['bridge/**/*.test.ts', 'scripts/**/*.test.ts'],
          env: fakeEnv,
        },
      },
      {
        // Own config: reads .env (mode `live-test`), only these prefixes.
        extends: false,
        resolve: { alias },
        test: {
          name: 'live',
          environment: 'node',
          include: ['supabase/tests/**/*.live.test.ts'],
          env: loadEnv('live-test', root, ['VITE_SUPABASE_', 'LIVE_TEST_']),
        },
      },
    ],
  },
})

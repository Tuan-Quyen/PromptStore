import { createHash } from 'node:crypto'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

// Standalone on purpose: never import vite.config.ts (it reads BRIDGE_TOKEN and the real .env).
const root = import.meta.dirname
const alias = {
  '@': path.resolve(root, 'src'),
  '@shared': path.resolve(root, 'shared'),
}

const fakeEnv = {
  VITE_SUPABASE_URL: 'http://127.0.0.1:9',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
  // SHA-256 of the fake admin email 'admin@example.test' (what vite.config.ts injects from ADMIN_EMAIL).
  VITE_ADMIN_EMAIL_SHA256: createHash('sha256').update('admin@example.test').digest('hex'),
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
          env: {
            ...fakeEnv,
            // Deliberately shorter than BRIDGE_TOKEN_MIN_LENGTH: never usable as a real token.
            BRIDGE_TOKEN: 'test-bridge-token',
            BRIDGE_PORT: '8799',
            BRIDGE_ALLOWED_ORIGIN: 'http://localhost:5199',
          },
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

import { describe, expect, it, vi } from 'vitest'
import * as fsp from 'node:fs/promises'
import path from 'node:path'
import type { ScanResponse } from '@shared/library'
import { setupFixture } from './testFixture'

// Wrap lstat so a test can see which paths the scanner touches; behaviour is unchanged.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, lstat: vi.fn(actual.lstat) }
})

const get = setupFixture()
const plugins = (r: ScanResponse) => r.items.filter((i) => i.type === 'plugin').map((i) => i.name).sort()

describe('project paths that leave the local drive (F5)', () => {
  it.skipIf(process.platform !== 'win32')(
    'UNC, device and rootless paths are not enabled and never reach lstat',
    async () => {
      const f = get()
      const bad = [
        String.raw`\\127.0.0.1\x\p`,
        String.raw`\\?\UNC\127.0.0.1\x\p`,
        String.raw`\\.\pipe\x`,
        String.raw`\\?\C:\x`,
        String.raw`\foo`,
      ]
      const dir = f.claude('plugins', 'cache', 'd')
      await f.write(path.join(dir, '.claude-plugin', 'plugin.json'), { name: 'd' })
      await f.write(f.claude('plugins', 'installed_plugins.json'), {
        version: 2,
        plugins: { 'd@m': bad.map((projectPath) => ({ scope: 'project', projectPath, installPath: dir })) },
      })
      await f.write(f.claude('settings.json'), {})
      vi.mocked(fsp.lstat).mockClear()
      const r = await f.scanRaw()
      expect(plugins(r)).toEqual([])
      const touched = vi.mocked(fsp.lstat).mock.calls.map((c) => String(c[0]))
      for (const p of bad) expect(touched.some((t) => t.startsWith(p))).toBe(false)
    },
  )
})

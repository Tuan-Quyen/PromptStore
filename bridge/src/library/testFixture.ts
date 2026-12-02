import { access, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import { ScanResponse } from '@shared/library'
import { scanLibrary, type ScanOptions } from './scan'

/** A throw-away home folder for scanner tests; the real ~/.claude is never read. */
export type Fixture = {
  /** Fake home: holds `.claude/` and `.claude.json`. */
  home: string
  /** A sibling folder outside the home, for extra dirs and link targets. */
  outside: string
  claude: (...parts: string[]) => string
  write: (file: string, content: string | object) => Promise<string>
  /** Directory junction (no admin rights needed on Windows; a plain dir symlink elsewhere). */
  junction: (target: string, link: string) => Promise<void>
  touch: (file: string, mtime: Date) => Promise<void>
  /**
   * Scans like production, except that when the test wrote no `~/.claude/settings.json` every installed plugin
   * is enabled first (the older scanner tests predate LACT and only care about what a plugin contains).
   */
  scan: (extra?: readonly string[]) => Promise<ScanResponse>
  /** Scans exactly what is on disk: no settings file means no plugin is enabled (LACT). */
  scanRaw: (extra?: readonly string[]) => Promise<ScanResponse>
}

/** Registers hooks that create a fixture before each test and remove it after. */
export function setupFixture(): () => Fixture {
  let current: Fixture | undefined
  let base = ''

  beforeEach(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), 'lib-scan-'))
    const home = path.join(base, 'home')
    const outside = path.join(base, 'outside')
    await mkdir(path.join(home, '.claude'), { recursive: true })
    await mkdir(outside, { recursive: true })
    const write = async (file: string, content: string | object) => {
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content))
      return file
    }
    const scanRaw = async (extra: readonly string[] = []) => {
      const opts: ScanOptions = { claudeHome: home, extraPluginDirs: extra }
      const out = await scanLibrary(opts)
      if (!out.found) throw new Error('claude dir not found')
      return ScanResponse.parse(out.response)
    }
    current = {
      home,
      outside,
      claude: (...parts) => path.join(home, '.claude', ...parts),
      write,
      junction: async (target, link) => {
        await mkdir(path.dirname(link), { recursive: true })
        await symlink(target, link, 'junction')
      },
      touch: (file, mtime) => utimes(file, mtime, mtime),
      scan: async (extra = []) => {
        const settings = path.join(home, '.claude', 'settings.json')
        const exists = await access(settings).then(() => true, () => false)
        if (!exists) {
          let keys: string[] = []
          try {
            const raw = JSON.parse(await readFile(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), 'utf8')) as {
              plugins?: Record<string, unknown>
            }
            keys = Object.keys(raw.plugins ?? {})
          } catch {
            // No readable installed_plugins.json: nothing to enable.
          }
          await write(settings, { enabledPlugins: Object.fromEntries(keys.map((k) => [k, true])) })
        }
        return scanRaw(extra)
      },
      scanRaw,
    }
  })

  afterEach(async () => {
    await rm(base, { recursive: true, force: true })
  })

  return () => {
    if (!current) throw new Error('fixture not ready')
    return current
  }
}

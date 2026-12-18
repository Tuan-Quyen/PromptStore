import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import { LibraryScan } from '@shared/libraryScan'
import { scanLibrary } from './scan'

/** A throw-away home folder for scanner tests; the real ~/.claude is never read. */
export type Fixture = {
  /** Fake home: holds `.claude/` and `.claude.json`. */
  home: string
  /** A sibling folder outside the home, for link targets. */
  outside: string
  claude: (...parts: string[]) => string
  write: (file: string, content: string | object) => Promise<string>
  /** Directory junction (no admin rights needed on Windows; a plain dir symlink elsewhere). */
  junction: (target: string, link: string) => Promise<void>
  /** Scans the fake home exactly as production does. */
  scan: () => Promise<LibraryScan>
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
    current = {
      home,
      outside,
      claude: (...parts) => path.join(home, '.claude', ...parts),
      write: async (file, content) => {
        await mkdir(path.dirname(file), { recursive: true })
        await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content))
        return file
      },
      junction: async (target, link) => {
        await mkdir(path.dirname(link), { recursive: true })
        await symlink(target, link, 'junction')
      },
      scan: async () => {
        const out = await scanLibrary({ claudeHome: home })
        if (!out.found) throw new Error('claude dir not found')
        return LibraryScan.parse(out.response)
      },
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

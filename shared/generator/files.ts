import { isSafePath } from './safePath'

export type CheckResult = { ok: true } | { ok: false; reason: string }

/** Build a path -> content record without the `__proto__` setter trap. */
export function filesToRecord(files: ReadonlyArray<{ path: string; content: string }>): Record<string, string> {
  return Object.fromEntries(files.map((f) => [f.path, f.content]))
}

/**
 * Validates the file bundle of a generated prompt: exactly 1 file, safe path, non-blank body, `.json` parses.
 * First failure wins; `reason` is user-facing. Path uniqueness is inherent to a Record; the array form is
 * checked in `PromptResult`.
 */
export function checkFiles(files: Record<string, string>): CheckResult {
  const paths = Object.keys(files)
  if (paths.length !== 1) return { ok: false, reason: 'a prompt needs exactly 1 file' }
  const [path] = paths
  if (!isSafePath(path)) return { ok: false, reason: `unsafe path: ${path}` }
  if (files[path].trim() === '') return { ok: false, reason: 'main file is empty' }
  if (path.endsWith('.json')) {
    try {
      JSON.parse(files[path])
    } catch {
      return { ok: false, reason: `invalid JSON in ${path}` }
    }
  }
  return { ok: true }
}

/** `content` for a saved row: the only file, null unless there is exactly 1. */
export function mainContent(files: Record<string, string>): string | null {
  const paths = Object.keys(files)
  return paths.length === 1 ? files[paths[0]] : null
}

import { z } from 'zod'

export const MAX_PATH_LENGTH = 200

// ASCII segments only; rules out "\", ":" (drive letter), leading "/", empty segments and a trailing "/".
const SAFE_PATH_PATTERN = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/

/** Relative POSIX path with ASCII `[A-Za-z0-9._-]` segments; no `.`/`..` segment (PROM-E16, N3). */
export function isSafePath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > MAX_PATH_LENGTH) return false
  if (!SAFE_PATH_PATTERN.test(path)) return false
  return path.split('/').every((segment) => segment !== '.' && segment !== '..')
}

export const SafePath = z
  .string()
  .max(MAX_PATH_LENGTH)
  .regex(SAFE_PATH_PATTERN, 'unsafe path')
  .refine(isSafePath, 'unsafe path')

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// UIMF fix round 1: F4 (DESIGN.md: never animate box-shadow) and F6 (native scrollbars follow the theme).
// Text-level checks of the source: jsdom computes neither transitions nor color-scheme.
const src = path.join(import.meta.dirname, '..')
const read = (...parts: string[]) => readFileSync(path.join(src, ...parts), 'utf8')

describe('F4: no box-shadow in a transition list', () => {
  it.each([
    ['components/ui/button.tsx'],
    ['components/ui/toggle.tsx'],
    ['components/ui/badge.tsx'],
    ['features/prompts/TagInput.tsx'],
  ])('%s', (file) => {
    const transitions = read(...file.split('/')).match(/transition-\[[^\]]*\]/g) ?? []
    for (const t of transitions) expect(t).not.toMatch(/box-shadow/)
  })
})

describe('F6: color-scheme follows the theme', () => {
  const css = read('index.css')
  it('light on :root, dark on .dark', () => {
    expect(/:root\s*\{[^}]*color-scheme:\s*light/.test(css)).toBe(true)
    expect(/\.dark\s*\{[^}]*color-scheme:\s*dark/.test(css)).toBe(true)
  })
})

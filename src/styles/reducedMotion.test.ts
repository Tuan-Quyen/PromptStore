import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// VIVID F2: icons ignore the system reduced-motion setting (user decision 2026-12-11), while every
// other element keeps the global 0.01ms backstop. Text-level check (jsdom has no media queries).
const indexCss = readFileSync(path.join(import.meta.dirname, '..', 'index.css'), 'utf8')

function block(css: string, header: RegExp): string {
  const match = header.exec(css)
  if (!match) throw new Error(`block not found: ${header}`)
  let depth = 0
  for (let i = match.index + match[0].length - 1; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(match.index + match[0].length, i)
  }
  throw new Error(`unbalanced block: ${header}`)
}

const reduced = block(indexCss, /@media \(prefers-reduced-motion:\s*reduce\)\s*\{/)
const rule = /([^{}]+)\{([^{}]*)\}/.exec(reduced)
const selector = (rule?.[1] ?? '').replace(/\s+/g, ' ').trim()
const body = rule?.[2] ?? ''
const parts = selector.split(/,(?![^(]*\))/).map((s) => s.trim())

describe('index.css global reduced-motion backstop', () => {
  it('still collapses animation and transition on other elements and pseudo-elements', () => {
    expect(body).toMatch(/animation-duration:\s*0\.01ms\s*!important/)
    expect(body).toMatch(/animation-iteration-count:\s*1\s*!important/)
    expect(body).toMatch(/transition-duration:\s*0\.01ms\s*!important/)
    expect(parts.length).toBe(3)
    expect(parts.some((p) => p.includes('::before'))).toBe(true)
    expect(parts.some((p) => p.includes('::after'))).toBe(true)
  })

  it('excludes .lucide and all its descendants from every selector', () => {
    for (const part of parts) {
      expect(part, part).toContain(':not(.lucide, .lucide *)')
    }
  })
})

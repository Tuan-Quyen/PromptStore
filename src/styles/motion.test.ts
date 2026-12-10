import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Contract UIMF-AC3: every motion token is zero or none under prefers-reduced-motion.
// Text-level check of the CSS source (jsdom has no media queries): tokens come from `:root`,
// the reduced values from the `@media (prefers-reduced-motion: reduce)` block of the same file.
const dir = import.meta.dirname
const motionCss = readFileSync(path.join(dir, 'motion.css'), 'utf8')
const indexCss = readFileSync(path.join(dir, '..', 'index.css'), 'utf8')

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

function tokens(body: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(--motion-[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}

const root = tokens(block(motionCss, /(?:^|\n):root\s*\{/))
const reducedBlock = block(motionCss, /@media \(prefers-reduced-motion:\s*reduce\)\s*\{/)
const reduced = tokens(reducedBlock)

// Neutral value per kind: time and distance are zero, easing is linear, scale is identity.
function neutral(name: string): string[] {
  if (/-duration-|-stagger$/.test(name)) return ['0ms', '0s']
  if (/-ease-/.test(name)) return ['linear']
  if (/-scale$/.test(name)) return ['1']
  return ['0px', '0'] // -shift, -shift-route, -lift
}

describe('motion tokens', () => {
  it('defines the documented token set', () => {
    expect(Object.keys(root).sort()).toEqual(
      [
        '--motion-duration-base',
        '--motion-duration-fast',
        '--motion-duration-instant',
        '--motion-duration-slow',
        '--motion-ease-in',
        '--motion-ease-in-out',
        '--motion-ease-out',
        '--motion-lift',
        '--motion-pop-scale',
        '--motion-press-scale',
        '--motion-shift',
        '--motion-shift-route',
        '--motion-stagger',
      ].sort(),
    )
  })

  it('has real (non-neutral) values outside reduced motion', () => {
    for (const [name, value] of Object.entries(root)) expect(neutral(name), name).not.toContain(value)
  })

  it('every motion token is zero or none under prefers-reduced-motion', () => {
    for (const name of Object.keys(root)) {
      expect(reduced[name], `${name} has no reduced-motion value`).toBeDefined()
      expect(neutral(name), `${name} = ${reduced[name]}`).toContain(reduced[name])
    }
    expect(Object.keys(reduced).filter((n) => !(n in root))).toEqual([])
  })

  it('view transition animations are none under reduced motion', () => {
    for (const pseudo of ['::view-transition-old(*)', '::view-transition-new(*)', '::view-transition-group(*)']) {
      expect(reducedBlock).toContain(pseudo)
    }
    expect(reducedBlock).toMatch(/::view-transition-[\s\S]*animation:\s*none/)
  })

  it('declares motion-pop from tokens (scale 1, pop scale, 1) and disables it under reduced motion', () => {
    const keyframes = block(motionCss, /@keyframes motion-pop\s*\{/)
    expect(keyframes).toContain('scale(var(--motion-pop-scale))')
    expect(keyframes).not.toMatch(/\d+ms|cubic-bezier/)
    const rule = block(motionCss, /(?:^|\n)\.motion-pop\s*\{/)
    expect(rule).toMatch(/animation:\s*motion-pop var\(--motion-duration-base\) var\(--motion-ease-out\)/)
    expect(reducedBlock).toMatch(/\.motion-pop\s*\{[^}]*animation:\s*none/)
  })

  it('declares the route view transition and is imported by index.css', () => {
    expect(motionCss).toContain('::view-transition-old(main-view)')
    expect(motionCss).toContain('::view-transition-new(main-view)')
    expect(indexCss).toMatch(/@import\s+["']\.\/styles\/motion\.css["']/)
  })
})

describe('theme tokens', () => {
  it('are warm (hue 60) with an ink-teal primary, no cool-gray 264 or blue 258 neutrals/primary', () => {
    expect(indexCss).not.toMatch(/\b264\b/)
    expect(indexCss).not.toMatch(/--(?:sidebar-)?(?:primary|ring):[^;]*\b258\b/)
    expect(indexCss).toMatch(/--primary: oklch\(0\.48 0\.11 215\)/)
    expect(indexCss).toMatch(/--primary: oklch\(0\.78 0\.09 210\)/)
  })

  it('define the elevation scale for both themes and expose it to Tailwind', () => {
    for (const level of ['xs', 'sm', 'md', 'lg']) {
      expect(indexCss.match(new RegExp(`--elev-shadow-${level}:`, 'g'))?.length, level).toBe(2)
      expect(indexCss).toContain(`--shadow-${level}:`)
    }
  })

  it('keeps the opaque fallback identical in both conditions', () => {
    const a = block(indexCss, /@supports not \(\(backdrop-filter[^{]*\{/)
    const b = block(indexCss, /@media \(prefers-reduced-transparency: reduce\)\s*\{/)
    expect(a.replace(/\s+/g, ' ').trim()).toBe(b.replace(/\s+/g, ' ').trim())
  })
})

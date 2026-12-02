import { describe, expect, it } from 'vitest'
import { toSegments } from './preview'
import { renderTemplate } from './template'

// QA repro tests for open findings of prompt-store-builder (qa r1). They assert the CORRECT behaviour, so they fail
// today. By default they run under `it.fails` (suite stays green; the entry flips red once a fix lands, then drop
// `.fails`). Run `QA_KNOWN=1 npx vitest run --project unit src/features/prompts/template/known.qa.test.ts` to see the red repro.
const known = process.env.QA_KNOWN === '1' ? it : it.fails
const joined = (segments: Array<{ text: string }>) => segments.map((s) => s.text).join('')

describe('known: F1 __proto__ variable (AC24, AC26)', () => {
  known('F1 preview shows the typed value of {{__proto__}} as Copy does', () => {
    const values = Object.fromEntries([['__proto__', 'x']])
    expect(renderTemplate('A {{__proto__}}', values)).toBe('A x')
    expect(joined(toSegments('A {{__proto__}}', values))).toBe('A x')
  })

  known('F1b an unfilled {{__proto__}} stays visible and marked in the preview', () => {
    const segments = toSegments('A {{__proto__}}', {})
    expect(segments).toContainEqual({ text: '{{__proto__}}', unfilled: true })
  })
})

describe('new: N1 preview equals Copy for private-use characters (AC24, AC26, E4)', () => {
  known('N1 a value holding U+E000 appears in the preview as Copy sends it', () => {
    const values = { x: 'b' }
    expect(joined(toSegments('A {{x}}', values))).toBe(renderTemplate('A {{x}}', values))
  })
})

describe('new: N1b spaced placeholder (AC26)', () => {
  known('N1b preview of an unfilled {{ a }} matches the text Copy sends', () => {
    expect(joined(toSegments('A {{ a }}', {}))).toBe(renderTemplate('A {{ a }}', {}))
  })
})

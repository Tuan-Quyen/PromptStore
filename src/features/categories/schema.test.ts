import { describe, expect, it } from 'vitest'
import { categoryFormSchema } from './schema'

const parse = (name: string) => categoryFormSchema.safeParse({ name })

describe('categoryFormSchema (PROM-AC20, AC21)', () => {
  it('trims the name (M1 dba F5: the DB keeps names as sent)', () => {
    const result = parse('  Design  ')
    expect(result.success && result.data.name).toBe('Design')
  })

  it.each(['', '   ', '\t\n'])('rejects empty or blank %j as "Name is required"', (name) => {
    const result = parse(name)
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('Name is required')
  })

  it('accepts 1 and exactly 40 characters, rejects 41 as "Use 40 characters or fewer"', () => {
    expect(parse('a').success).toBe(true)
    expect(parse('a'.repeat(40)).success).toBe(true)
    const result = parse('a'.repeat(41))
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('Use 40 characters or fewer')
  })

  it('counts the trimmed length: 40 chars plus spaces is fine', () => {
    expect(parse(`  ${'a'.repeat(40)}  `).success).toBe(true)
  })
})

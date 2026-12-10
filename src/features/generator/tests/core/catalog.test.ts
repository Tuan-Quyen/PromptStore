import { describe, expect, it } from 'vitest'
import { toCategoryNames } from '../../catalog'

const c = (name: string, is_system = false) => ({ id: name, name, is_system })

describe('toCategoryNames (GCAT)', () => {
  it('keeps user names, drops the system Other, dedupes case-insensitively and caps at 100', () => {
    expect(toCategoryNames([c('Writing'), c('Other', true), c('writing'), c('Coding')])).toEqual(['Writing', 'Coding'])
    expect(toCategoryNames(undefined)).toEqual([])
    expect(toCategoryNames(Array.from({ length: 150 }, (_, i) => c(`c${i}`)))).toHaveLength(100)
  })
})

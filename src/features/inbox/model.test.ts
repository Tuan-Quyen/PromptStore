import { describe, expect, it } from 'vitest'
import type { InboxDraft } from '@shared/inbox'
import { categoryIdFor, toPromptInput } from './model'

const categories = [
  { id: 'c-eng', name: 'Engineer', is_system: false },
  { id: 'c-other', name: 'Other', is_system: true },
]

describe('categoryIdFor', () => {
  it('matches case-insensitively after trim', () => {
    expect(categoryIdFor('  engineer ', categories)).toBe('c-eng')
  })
  it('falls back to Other, then to none', () => {
    expect(categoryIdFor('Unknown', categories)).toBe('c-other')
    expect(categoryIdFor(undefined, categories)).toBe('c-other')
    expect(categoryIdFor('Engineer', [])).toBeNull()
  })
})

describe('toPromptInput', () => {
  it('maps a draft to a prompt row with no kind and no refs (LIB-AC25)', () => {
    const draft: InboxDraft = {
      id: '11111111-1111-4111-8111-111111111111',
      createdAt: '2026-12-02T00:00:00.000Z',
      source: 'import',
      title: ' Fix bug ',
      description: 'd',
      content: 'c {{x}}',
      category: 'Engineer',
      isTemplate: true,
    }
    expect(toPromptInput(draft, categories)).toEqual({
      title: 'Fix bug',
      description: 'd',
      category_id: 'c-eng',
      is_template: true,
      content: 'c {{x}}',
    })
  })
})

import { describe, expect, it } from 'vitest'
import { parseFrontmatter } from './frontmatter'

describe('parseFrontmatter', () => {
  it('reads plain name and description', () => {
    expect(parseFrontmatter('---\nname: sql-review\ndescription: Review SQL\n---\nbody')).toEqual({
      name: 'sql-review',
      description: 'Review SQL',
    })
  })

  it('handles CRLF and a BOM', () => {
    expect(parseFrontmatter('﻿---\r\ndescription: Run a feature\r\n---\r\nx')).toEqual({
      description: 'Run a feature',
    })
  })

  it('returns nothing without frontmatter or with an unterminated block', () => {
    expect(parseFrontmatter('# title\nname: x')).toEqual({})
    expect(parseFrontmatter('---\nname: x\nno end')).toEqual({})
    expect(parseFrontmatter('')).toEqual({})
  })

  it('unquotes quoted values and keeps a colon inside them', () => {
    const fm = parseFrontmatter("---\nname: \"a:b\"\ndescription: 'it''s fine'\n---\n")
    expect(fm).toEqual({ name: 'a:b', description: "it's fine" })
  })

  it('reads folded and literal block scalars and plain continuation lines', () => {
    const folded = parseFrontmatter('---\ndescription: >-\n  Line one\n  line two\n\n  para two\nname: x\n---\n')
    expect(folded.description).toBe('Line one line two\npara two')
    expect(folded.name).toBe('x')
    const literal = parseFrontmatter('---\ndescription: |\n  a\n  b\n---\n')
    expect(literal.description).toBe('a\nb')
    const plain = parseFrontmatter('---\ndescription: first\n  second\n---\n')
    expect(plain.description).toBe('first second')
  })

  it('ignores other keys, nested keys, comments and empty values', () => {
    const fm = parseFrontmatter(
      '---\nmetadata:\n  name: nested\nallowed-tools: Read\ndescription: Real # comment\nname:\n---\n',
    )
    expect(fm).toEqual({ description: 'Real' })
  })

  it('does not interpret YAML tags or anchors (kept as text)', () => {
    expect(parseFrontmatter('---\nname: !!js/function x\n---\n').name).toBe('!!js/function x')
  })

  it('keeps the first of a duplicated key', () => {
    expect(parseFrontmatter('---\nname: a\nname: b\n---\n').name).toBe('a')
  })
})

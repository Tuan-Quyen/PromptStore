import { describe, expect, it } from 'vitest'
import { validateAnimCss, validateElement } from './genIcons'

describe('genIcons source validation (ICON-T1 F5)', () => {
  it('accepts the allowlisted tags, attributes and values', () => {
    expect(() => validateElement('<path d="M4 6h16" fill="none"/>')).not.toThrow()
    expect(() => validateElement('<circle cx="12" cy="12" r="3"/>')).not.toThrow()
    expect(() => validateElement('<polyline points="4 6, 8 10"/>')).not.toThrow()
    expect(() => validateAnimCss('x', '@{transform:rotate(90deg)}@keyframes %a{0%{opacity:0}}')).not.toThrow()
  })

  it('rejects a tag outside the allowlist', () => {
    expect(() => validateElement('<script d="M0 0"/>')).toThrow(/tag/)
    expect(() => validateElement('<g d="M0 0"/>')).toThrow(/tag/)
  })

  it('rejects an attribute outside the allowlist', () => {
    expect(() => validateElement('<path d="M0 0" onload="x"/>')).toThrow(/attribute/)
    expect(() => validateElement('<path d="M0 0" style="x"/>')).toThrow(/attribute/)
  })

  it('rejects an attribute value with characters outside [0-9a-zA-Z .,#-]', () => {
    expect(() => validateElement('<path d="M0 0&quot;><script"/>')).toThrow(/value/)
    expect(() => validateElement('<path d="url(x)"/>')).toThrow(/value/)
  })

  it('rejects CSS with url(, @import, < or a backslash', () => {
    for (const bad of ['a{background:url(x)}', '@import "x";', 'a{content:"<"}', 'a{content:"\\41"}']) {
      expect(() => validateAnimCss('x', bad), bad).toThrow(/css/i)
    }
  })
})

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PageHeader } from './PageHeader'

describe('PageHeader', () => {
  it('wraps its actions under the title on narrow screens instead of overlapping it', () => {
    render(<PageHeader title="Edit prompt" actions={<button type="button">Save prompt</button>} />)
    const header = screen.getByRole('banner')
    expect(header.className).toContain('flex-wrap')
    const actions = screen.getByRole('button', { name: 'Save prompt' }).parentElement as HTMLElement
    expect(actions.className).toContain('flex-wrap')
    expect(actions.className).not.toContain('shrink-0')
  })
})

describe('PageHeader enter motion (UIMF-T3)', () => {
  it('fades in with a motion token duration', () => {
    render(<PageHeader title="Prompts" />)
    const header = screen.getByRole('banner')
    expect(header.className).toContain('animate-in')
    expect(header.className).toContain('duration-(--motion-duration-base)')
  })
})

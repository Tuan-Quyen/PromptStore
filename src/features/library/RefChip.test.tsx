import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { RefChip } from './RefChip'

describe('RefChip (LIB-AC13-AC15 labels, LIB-AC17 missing)', () => {
  it('command: mono /plugin:name', () => {
    render(<RefChip reference={{ type: 'command', plugin: 'technical-team', name: 'feature' }} />)
    expect(screen.getByText('/technical-team:feature')).toHaveClass('font-mono')
    expect(screen.getByText('command')).toHaveClass('sr-only')
  })

  it('plugin skill: name with muted plugin; standalone skill: name only; connector: name and MCP', () => {
    const { container, rerender } = render(<RefChip reference={{ type: 'skill', plugin: 'technical-team', name: 'review' }} />)
    expect(container).toHaveTextContent('review · technical-team')
    rerender(<RefChip reference={{ type: 'skill', plugin: '', name: 'sql-review' }} />)
    expect(container).toHaveTextContent(/^skill sql-review$/)
    rerender(<RefChip reference={{ type: 'mcp', plugin: '', name: 'github' }} />)
    expect(container).toHaveTextContent('github · MCP')
    expect(screen.getByText('MCP server')).toBeInTheDocument()
  })

  it('renders disk text as plain text, not markup (LIB-E12)', () => {
    const { container } = render(<RefChip reference={{ type: 'skill', plugin: '', name: 'a<b>x</b>' }} />)
    expect(container.querySelector('b')).toBeNull()
    expect(container).toHaveTextContent('a<b>x</b>')
  })

  it('missing: visible "missing" text and warning style; present: neither', () => {
    const ref = { type: 'mcp', plugin: '', name: 'github' } as const
    const { rerender } = render(<RefChip reference={ref} />)
    expect(screen.queryByText('missing')).not.toBeInTheDocument()
    rerender(<RefChip reference={ref} missing />)
    expect(screen.getByText('missing')).toBeVisible()
    expect(document.querySelector('[data-slot="badge"]')).toHaveClass('text-warning')
  })

  it('remove button only with onRemove, named with the item, activated by keyboard', async () => {
    const onRemove = vi.fn()
    const ref = { type: 'skill', plugin: 'technical-team', name: 'review' } as const
    const { rerender } = render(<RefChip reference={ref} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    rerender(<RefChip reference={ref} onRemove={onRemove} />)
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Remove reference "review" (technical-team)' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onRemove).toHaveBeenCalledOnce()
  })

  it('remove name without a plugin has no parentheses', () => {
    render(<RefChip reference={{ type: 'mcp', plugin: '', name: 'github' }} onRemove={() => {}} />)
    expect(screen.getByRole('button', { name: 'Remove reference "github"' })).toBeInTheDocument()
  })
})

describe('RefChip icons play on hover (VIVID-T2)', () => {
  it('the type icon, the missing mark and the remove × carry icon-play-hover', () => {
    const { container } = render(
      <RefChip reference={{ type: 'skill', plugin: '', name: 'review' }} missing onRemove={() => {}} />,
    )
    const icons = container.querySelectorAll('svg.lucide')
    expect(icons).toHaveLength(3)
    for (const svg of icons) expect(svg).toHaveClass('icon-play-hover')
  })
})

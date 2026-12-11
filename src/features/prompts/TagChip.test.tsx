import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TagChip } from './TagChip'

describe('TagChip (UIMF-AC1)', () => {
  it('shows the tag as text, lowercase as stored', () => {
    render(<TagChip tag="debug" />)
    expect(screen.getByText('debug')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('with onSelect it is a button named "Filter by tag <tag>" that calls back with the tag', () => {
    const onSelect = vi.fn()
    render(<TagChip tag="debug" onSelect={onSelect} />)
    fireEvent.click(screen.getByRole('button', { name: 'Filter by tag debug' }))
    expect(onSelect).toHaveBeenCalledWith('debug')
  })

  it('pressed reflects aria-pressed and a count shows after the name', () => {
    render(<TagChip tag="debug" onSelect={() => {}} pressed count={4} />)
    const chip = screen.getByRole('button', { name: 'Filter by tag debug' })
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    expect(chip).toHaveTextContent('debug')
    expect(chip).toHaveTextContent('4')
  })

  it('with onRemove it has a separate × named "Remove tag <tag>"', () => {
    const onRemove = vi.fn()
    render(<TagChip tag="gỡ lỗi" onRemove={onRemove} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag gỡ lỗi' }))
    expect(onRemove).toHaveBeenCalledWith('gỡ lỗi')
  })

  it('a long tag truncates visually but keeps its full text in the title', () => {
    const long = 'a'.repeat(32)
    render(<TagChip tag={long} />)
    expect(screen.getByText(long)).toHaveAttribute('title', long)
    expect(screen.getByText(long).className).toMatch(/truncate/)
  })

  it('F7: a filter chip is a 32px / 14px chip with the shared pressed tokens and a muted tabular count', () => {
    render(<TagChip tag="debug" onSelect={() => {}} pressed count={4} />)
    const chip = document.querySelector('[data-slot="tag-chip"]')!
    expect(chip).toHaveClass('h-8', 'text-sm', 'border-primary', 'bg-primary/10', 'font-semibold')
    expect(chip).not.toHaveClass('bg-accent')
    expect(screen.getByText('4')).toHaveClass('tabular-nums', 'text-muted-foreground')
  })

  it('F7: a display chip stays compact but a pressed one uses the same tokens', () => {
    render(<TagChip tag="debug" pressed />)
    const chip = document.querySelector('[data-slot="tag-chip"]')!
    expect(chip).toHaveClass('text-xs', 'border-primary', 'bg-primary/10', 'font-semibold')
    expect(chip).not.toHaveClass('h-8')
  })

  it('F9: unpressed chips use the shared --input border, like facet and Library chips', () => {
    render(<TagChip tag="debug" onSelect={() => {}} />)
    render(<TagChip tag="other" />)
    for (const chip of document.querySelectorAll('[data-slot="tag-chip"]')) expect(chip).toHaveClass('border-input', 'bg-control')
  })

  it('F10: size="compact" with onSelect stays clickable (24px) and keeps the small text; the default with onSelect is the 32px filter chip', () => {
    render(<TagChip tag="small" size="compact" onSelect={() => {}} />)
    render(<TagChip tag="big" onSelect={() => {}} />)
    const [small, big] = document.querySelectorAll('[data-slot="tag-chip"]')
    expect(small).toHaveClass('min-h-6', 'text-xs', 'border-input')
    expect(small).not.toHaveClass('h-8', 'text-sm')
    expect(big).toHaveClass('h-8', 'text-sm')
  })

  it('F11: with onSelect the button fills the whole chip (the Badge has no padding, the button carries it)', () => {
    render(<TagChip tag="big" onSelect={() => {}} />)
    render(<TagChip tag="small" size="compact" onSelect={() => {}} />)
    const [big, small] = document.querySelectorAll('[data-slot="tag-chip"]')
    for (const chip of [big, small]) {
      expect(chip).toHaveClass('p-0')
      expect(chip).not.toHaveClass('px-2.5', 'px-2')
    }
    expect(within(big as HTMLElement).getByRole('button')).toHaveClass('h-full', 'px-2.5', 'flex-1', 'rounded-[inherit]')
    expect(within(small as HTMLElement).getByRole('button')).toHaveClass('h-full', 'min-h-6', 'px-2', 'flex-1', 'rounded-[inherit]')
  })

  it('F11: a display chip (no onSelect) keeps the Badge padding', () => {
    render(<TagChip tag="plain" />)
    expect(document.querySelector('[data-slot="tag-chip"]')).not.toHaveClass('p-0')
  })
})

describe('TagChip icons play on hover (VIVID-T2)', () => {
  it('the remove × carries icon-play-hover', () => {
    render(<TagChip tag="debug" onRemove={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Remove tag debug' }).querySelector('svg')).toHaveClass('icon-play-hover')
  })

  it('remove icon is 12px (size-3)', () => {
    render(<TagChip tag="debug" onRemove={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Remove tag debug' }).querySelector('svg')).toHaveClass('size-3')
  })
})

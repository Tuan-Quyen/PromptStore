import { render, screen } from '@testing-library/react'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { FavoriteToggle } from './FavoriteToggle'

describe('FavoriteToggle (PROM-AC15)', () => {
  it('unstarred: "Add" name, aria-pressed=false, requests true', async () => {
    const onToggle = vi.fn()
    render(<FavoriteToggle pressed={false} title="SEO brief" onToggle={onToggle} />)
    const button = screen.getByRole('button', { name: 'Add "SEO brief" to favorites' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(button)
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('starred: "Remove" name, aria-pressed=true, filled pink heart, requests false', async () => {
    const onToggle = vi.fn()
    const { container } = render(<FavoriteToggle pressed title="SEO brief" onToggle={onToggle} />)
    const button = screen.getByRole('button', { name: 'Remove "SEO brief" from favorites' })
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(container.querySelector('svg')).toHaveClass('lucide-heart', 'text-icon-pink')
    await userEvent.click(button)
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('unpressed: outline heart in muted colour, pink on hover (never a star)', () => {
    const { container } = render(<FavoriteToggle pressed={false} title="t" onToggle={() => {}} />)
    const icon = container.querySelector('svg')!
    // Button sets `[&_svg]:pointer-events-none`, so svg:hover never matches: the colour follows the button (I94).
    expect(screen.getByRole('button')).toHaveClass('group/fav')
    expect(icon).toHaveClass(
      'lucide-heart',
      'text-muted-foreground',
      'group-hover/fav:text-icon-pink',
      'group-focus-visible/fav:text-icon-pink'
    )
    expect(icon).not.toHaveClass('hover:text-icon-pink')
    expect(icon).not.toHaveClass('fill-current')
    expect(container.querySelector('.lucide-star')).toBeNull()
  })

  it('heart is outline when not pressed and filled when pressed', () => {
    const { container, rerender } = render(<FavoriteToggle pressed={false} title="t" onToggle={() => {}} />)
    const shape = () => container.querySelector('svg.lucide-heart path')!
    expect(shape()).not.toHaveAttribute('fill', 'currentColor')
    rerender(<FavoriteToggle pressed title="t" onToggle={() => {}} />)
    expect(shape()).toHaveAttribute('fill', 'currentColor')
  })

  it('is controlled: it follows `pressed` (the caller reverts a failed star)', () => {
    const { rerender } = render(<FavoriteToggle pressed title="t" onToggle={() => {}} />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
    rerender(<FavoriteToggle pressed={false} title="t" onToggle={() => {}} />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'false')
  })

  it('toggles with Enter and Space and keeps focus', async () => {
    const onToggle = vi.fn()
    render(<FavoriteToggle pressed={false} title="t" onToggle={onToggle} />)
    await userEvent.tab()
    expect(screen.getByRole('button')).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    expect(onToggle).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button')).toHaveFocus()
  })

  it('disabled: no toggle', async () => {
    const onToggle = vi.fn()
    render(<FavoriteToggle pressed={false} title="t" onToggle={onToggle} disabled />)
    await userEvent.click(screen.getByRole('button'))
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('heart plays on hover with sparks in both states (icon-play-hover), apart from the press pop', () => {
    const { container, rerender } = render(<FavoriteToggle pressed={false} title="t" onToggle={() => {}} />)
    expect(container.querySelector('svg')).toHaveClass('icon-play-hover')
    expect(container.querySelector('svg .px')).not.toBeNull()
    rerender(<FavoriteToggle pressed title="t" onToggle={() => {}} />)
    expect(container.querySelector('svg')).toHaveClass('icon-play-hover')
    expect(container.querySelector('svg .px')).not.toBeNull()
  })

  it('pops the heart only after the user presses it on, never on mount or a parent flip', async () => {
    const { container, rerender, unmount } = render(<FavoriteToggle pressed title="t" onToggle={() => {}} />)
    expect(container.querySelector('svg')).not.toHaveClass('motion-pop')
    rerender(<FavoriteToggle pressed={false} title="t" onToggle={() => {}} />)
    rerender(<FavoriteToggle pressed title="t" onToggle={() => {}} />)
    expect(container.querySelector('svg')).not.toHaveClass('motion-pop')

    function Harness() {
      const [on, setOn] = useState(false)
      return <FavoriteToggle pressed={on} title="t" onToggle={(next) => setOn(Boolean(next))} />
    }
    unmount()
    const user = render(<Harness />)
    await userEvent.click(user.getByRole('button'))
    expect(user.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
    expect(user.container.querySelector('svg')).toHaveClass('motion-pop')
  })
})

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Checkbox } from './checkbox'

const icon = (el: HTMLElement) => el.querySelector('svg.lucide')

describe('Checkbox (VIVID F13: the box is an icon)', () => {
  it('unchecked draws square, checked square-check, indeterminate square-minus', () => {
    const { rerender } = render(<Checkbox aria-label="pick" checked={false} />)
    const box = screen.getByRole('checkbox', { name: 'pick' })
    expect(icon(box)).toHaveClass('lucide-square')
    rerender(<Checkbox aria-label="pick" checked />)
    expect(icon(box)).toHaveClass('lucide-square-check')
    rerender(<Checkbox aria-label="pick" checked="indeterminate" />)
    expect(icon(box)).toHaveClass('lucide-square-minus')
  })

  it('keeps the Radix button: role, aria-checked, disabled', () => {
    const { rerender } = render(<Checkbox aria-label="pick" checked={false} />)
    const box = screen.getByRole('checkbox', { name: 'pick' })
    expect(box).toHaveAttribute('aria-checked', 'false')
    rerender(<Checkbox aria-label="pick" checked />)
    expect(box).toHaveAttribute('aria-checked', 'true')
    rerender(<Checkbox aria-label="pick" checked="indeterminate" />)
    expect(box).toHaveAttribute('aria-checked', 'mixed')
    rerender(<Checkbox aria-label="pick" disabled />)
    expect(box).toBeDisabled()
  })

  it('has no CSS box of its own (no border, no fill) so there is no double box', () => {
    render(<Checkbox aria-label="pick" checked />)
    const box = screen.getByRole('checkbox', { name: 'pick' })
    expect(box.className).not.toMatch(/(^|\s)border(\s|$)/)
    expect(box.className).not.toMatch(/bg-primary/)
  })

  it('does not play on first render, checked or not', () => {
    render(
      <>
        <Checkbox aria-label="a" checked />
        <Checkbox aria-label="b" defaultChecked />
        <Checkbox aria-label="c" checked="indeterminate" />
        <Checkbox aria-label="d" />
      </>,
    )
    for (const name of ['a', 'b', 'c', 'd']) {
      expect(icon(screen.getByRole('checkbox', { name }))?.getAttribute('class')).not.toMatch(/icon-play-/)
    }
  })

  it('plays once after the user toggles it (uncontrolled)', async () => {
    const onCheckedChange = vi.fn()
    render(<Checkbox aria-label="pick" onCheckedChange={onCheckedChange} />)
    const box = screen.getByRole('checkbox', { name: 'pick' })
    await userEvent.click(box)
    expect(onCheckedChange).toHaveBeenCalledWith(true)
    expect(box).toHaveAttribute('aria-checked', 'true')
    expect(icon(box)).toHaveClass('lucide-square-check', 'icon-play-once')
  })

  it('plays once when a controlled value changes, not before', () => {
    const Host = () => {
      const [on, setOn] = useState(false)
      return (
        <>
          <Checkbox aria-label="pick" checked={on} onCheckedChange={(v) => setOn(v === true)} />
          <button onClick={() => setOn(true)}>all</button>
        </>
      )
    }
    render(<Host />)
    const box = screen.getByRole('checkbox', { name: 'pick' })
    expect(icon(box)?.getAttribute('class')).not.toMatch(/icon-play-/)
    userEvent.click(screen.getByRole('button', { name: 'all' }))
    return vi.waitFor(() => expect(icon(box)).toHaveClass('lucide-square-check', 'icon-play-once'))
  })
})

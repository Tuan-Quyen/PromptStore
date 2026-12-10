import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SelectionBar } from './SelectionBar'

function renderBar(over: Partial<React.ComponentProps<typeof SelectionBar>> = {}) {
  const props = { count: 2, total: 5, onToggleAll: vi.fn(), onClear: vi.fn(), onDelete: vi.fn(), ...over }
  render(<SelectionBar {...props} />)
  return props
}

describe('SelectionBar (UISET-AC1, UISET-AC2)', () => {
  it('shows the count, select-all as mixed when partial, Clear selection and Delete selected', async () => {
    const user = userEvent.setup()
    const props = renderBar()
    expect(screen.getByRole('status')).toHaveTextContent('2 selected')
    expect(screen.getByRole('checkbox', { name: 'Select all 5' })).toHaveAttribute('aria-checked', 'mixed')
    await user.click(screen.getByRole('checkbox', { name: 'Select all 5' }))
    expect(props.onToggleAll).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(props.onClear).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Delete selected' }))
    expect(props.onDelete).toHaveBeenCalledWith(screen.getByRole('button', { name: 'Delete selected' }))
  })

  it('select-all is checked when everything is selected', () => {
    renderBar({ count: 5 })
    expect(screen.getByRole('checkbox', { name: 'Select all 5' })).toBeChecked()
  })

  it('shows a visible Select all button when partial and it calls onToggleAll', async () => {
    const user = userEvent.setup()
    const props = renderBar()
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(props.onToggleAll).toHaveBeenCalledTimes(1)
  })

  it('hides the Select all button when everything is selected', () => {
    renderBar({ count: 5 })
    expect(screen.queryByRole('button', { name: 'Select all' })).not.toBeInTheDocument()
  })

  it('a disabled reason disables Delete selected and says why', async () => {
    const user = userEvent.setup()
    const props = renderBar({ disabledReason: 'Wait for Sync to finish.' })
    expect(screen.getByText('Wait for Sync to finish.')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Delete selected' })
    expect(button).toBeDisabled()
    await user.click(button)
    expect(props.onDelete).not.toHaveBeenCalled()
  })

  it('is a level 3 float with enter motion from tokens', () => {
    const { container } = render(
      <SelectionBar count={1} total={5} onToggleAll={() => {}} onClear={() => {}} onDelete={() => {}} />
    )
    expect(container.firstElementChild).toHaveClass('shadow-md', 'inset-shadow-glass', 'animate-in', 'duration-(--motion-duration-base)')
  })
})

describe('SelectionBar tag actions (PTAG)', () => {
  it('shows Add tags and Remove tags before Delete selected only when given, passing the button as opener', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<SelectionBar count={1} total={2} onToggleAll={vi.fn()} onClear={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Add tags' })).not.toBeInTheDocument()
    unmount()
    const onAddTags = vi.fn()
    const onRemoveTags = vi.fn()
    render(<SelectionBar count={1} total={2} onToggleAll={vi.fn()} onClear={vi.fn()} onDelete={vi.fn()} onAddTags={onAddTags} onRemoveTags={onRemoveTags} />)
    const names = screen.getAllByRole('button').map((b) => b.textContent)
    expect(names.slice(-3)).toEqual(['Add tags', 'Remove tags', 'Delete selected'])
    await user.click(screen.getByRole('button', { name: 'Add tags' }))
    expect(onAddTags).toHaveBeenCalledWith(screen.getByRole('button', { name: 'Add tags' }))
    await user.click(screen.getByRole('button', { name: 'Remove tags' }))
    expect(onRemoveTags).toHaveBeenCalledWith(screen.getByRole('button', { name: 'Remove tags' }))
  })
})

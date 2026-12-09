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
})

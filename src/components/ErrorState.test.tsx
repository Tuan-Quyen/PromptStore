import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ErrorState } from './ErrorState'

describe('ErrorState (PROM-AC48)', () => {
  it('is an alert with what failed, what to do and Retry', async () => {
    const onRetry = vi.fn()
    render(<ErrorState title="Couldn't load prompts" description="Check your connection, then retry." onRetry={onRetry} />)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent("Couldn't load prompts")
    expect(alert).toHaveTextContent('Check your connection, then retry.')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('Retry is reachable and activated by keyboard', async () => {
    const onRetry = vi.fn()
    render(<ErrorState title="Failed" onRetry={onRetry} />)
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('retrying disables the button and marks it busy', async () => {
    const onRetry = vi.fn()
    render(<ErrorState title="Failed" onRetry={onRetry} retrying />)
    const button = screen.getByRole('button', { name: 'Retry' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(button)
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('no onRetry: no button (e.g. a 403); a custom label works', () => {
    const { rerender } = render(<ErrorState title="Wrong address" />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    rerender(<ErrorState title="Failed" onRetry={() => {}} retryLabel="Try again" />)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

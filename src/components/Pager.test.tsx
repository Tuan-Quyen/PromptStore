import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Pager } from './Pager'

describe('Pager (PAGE)', () => {
  it('renders nothing when there is one page or none', () => {
    const { container, rerender } = render(<Pager page={1} pageCount={1} onPageChange={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<Pager page={1} pageCount={0} onPageChange={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('is a labelled nav with the page text; Previous is disabled on the first page', async () => {
    const user = userEvent.setup()
    const onPageChange = vi.fn()
    render(<Pager page={1} pageCount={3} onPageChange={onPageChange} />)
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 3')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(onPageChange).toHaveBeenCalledWith(2)
  })

  it('Next is disabled on the last page and Previous moves back', async () => {
    const user = userEvent.setup()
    const onPageChange = vi.fn()
    render(<Pager page={3} pageCount={3} onPageChange={onPageChange} />)
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Previous page' }))
    expect(onPageChange).toHaveBeenCalledWith(2)
  })

  it('focus stays on the pressed button', async () => {
    const user = userEvent.setup()
    render(<Pager page={2} pageCount={4} onPageChange={vi.fn()} />)
    const next = screen.getByRole('button', { name: 'Next page' })
    await user.click(next)
    expect(next).toHaveFocus()
  })
})

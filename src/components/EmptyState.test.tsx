import { render, screen } from '@testing-library/react'
import { Star } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { EmptyState } from './EmptyState'

describe('EmptyState (PROM-AC48)', () => {
  it('shows title, hint and the action; icon is decorative', () => {
    const { container } = render(
      <EmptyState
        icon={Star}
        title="No favorites yet"
        hint="Star a prompt to pin it here."
        action={<button>New prompt</button>}
      />,
    )
    expect(screen.getByRole('heading', { name: 'No favorites yet' })).toBeInTheDocument()
    expect(screen.getByText('Star a prompt to pin it here.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New prompt' })).toBeInTheDocument()
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('hint and action are optional', () => {
    render(<EmptyState icon={Star} title="Nothing here" />)
    expect(screen.getByRole('heading', { name: 'Nothing here' })).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

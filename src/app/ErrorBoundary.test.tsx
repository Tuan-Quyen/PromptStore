import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfigError } from '@/lib/env'
import { ConfigErrorScreen } from './ConfigErrorScreen'
import { ErrorBoundary } from './ErrorBoundary'

afterEach(() => vi.restoreAllMocks())

function Boom(): never {
  throw new Error('secret stack detail')
}

describe('ErrorBoundary', () => {
  it('passes children through when nothing throws', () => {
    render(
      <ErrorBoundary>
        <p>fine</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('fine')).toBeInTheDocument()
  })

  it('shows a plain message and a reload button, never the error text', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument()
    expect(screen.queryByText(/secret stack detail/)).not.toBeInTheDocument()
  })
})

describe('ConfigErrorScreen', () => {
  it('names the variable and offers no form', () => {
    render(<ConfigErrorScreen error={new ConfigError('ADMIN_EMAIL', 'ADMIN_EMAIL is not set in .env')} />)
    expect(
      screen.getByRole('heading', { name: 'Configuration error: ADMIN_EMAIL is not set in .env' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ConnectionStatus } from './ConnectionStatus'

describe('ConnectionStatus', () => {
  it.each(['busy', 'success', 'error'] as const)('announces the %s message in one status region', (tone) => {
    render(<ConnectionStatus tone={tone}>Hello there</ConnectionStatus>)
    expect(screen.getByRole('status')).toHaveTextContent('Hello there')
  })

  it('renders nothing visible but keeps the live region when idle', () => {
    render(<ConnectionStatus tone="idle" />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

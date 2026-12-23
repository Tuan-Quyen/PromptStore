import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeProgress, TurnErrorAlert, turnErrorMessage } from '../../BridgeProgress'
import type { TurnErrorCode } from '../../machine'

// jsdom does not turn keys into clicks, so these model the browser: Enter clicks from an unprevented keydown;
// Space clicks on keyup, and only preventing the keyup stops it everywhere (Firefox ignores the keydown's).
function enter(button: HTMLElement, repeat = false) {
  if (fireEvent.keyDown(button, { key: 'Enter', repeat })) fireEvent.click(button)
}
function spaceDown(button: HTMLElement, repeat = false) {
  fireEvent.keyDown(button, { key: ' ', repeat })
}
function spaceUp(button: HTMLElement) {
  if (fireEvent.keyUp(button, { key: ' ' })) fireEvent.click(button)
}

describe('BridgeProgress (PROM-AC40)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('shows the label as a polite status, counts seconds from mount and calls onCancel', () => {
    const onCancel = vi.fn()
    render(<BridgeProgress label="Generating files…" onCancel={onCancel} canceling={false} />)
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(status).toHaveTextContent('Generating files…')
    expect(status).toHaveTextContent('0 s')

    act(() => void vi.advanceTimersByTime(3000))
    expect(status).toHaveTextContent('3 s')
    act(() => void vi.advanceTimersByTime(7000))
    expect(status).toHaveTextContent('10 s')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('Cancel has focus when the progress appears', () => {
    const { rerender } = render(<BridgeProgress label="Generating files…" onCancel={() => {}} canceling={false} />)
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel).toHaveFocus()

    cancel.blur()
    rerender(<BridgeProgress label="Applying your changes…" onCancel={() => {}} canceling={false} />)
    act(() => void vi.advanceTimersByTime(2000))
    expect(cancel).not.toHaveFocus()
  })

  it('a key pressed again or held right after the run appears does not cancel; a later press and a mouse click do', () => {
    const onCancel = vi.fn()
    render(<BridgeProgress label="Generating files…" onCancel={onCancel} canceling={false} />)
    const cancel = screen.getByRole('button', { name: 'Cancel' })

    // A key that went down on Generate, released on Cancel.
    spaceUp(cancel)
    // A second press of a double press.
    act(() => void vi.advanceTimersByTime(260))
    enter(cancel)
    spaceDown(cancel)
    spaceUp(cancel)
    // A Space pressed within the grace and released after it.
    spaceDown(cancel)
    act(() => void vi.advanceTimersByTime(300))
    spaceUp(cancel)
    // A key still held long after the grace.
    act(() => void vi.advanceTimersByTime(5000))
    enter(cancel, true)
    spaceDown(cancel, true)
    spaceUp(cancel)
    expect(onCancel).not.toHaveBeenCalled()

    // Fresh presses cancel at once; so does a Space held after a fresh keydown, on release.
    enter(cancel)
    expect(onCancel).toHaveBeenCalledTimes(1)
    spaceDown(cancel)
    spaceDown(cancel, true)
    spaceUp(cancel)
    expect(onCancel).toHaveBeenCalledTimes(2)
    // Other keys are left alone.
    expect(fireEvent.keyDown(cancel, { key: 'Tab' })).toBe(true)
    expect(fireEvent.keyDown(cancel, { key: 'Escape' })).toBe(true)
  })

  it('a mouse or assistive-tech click cancels at once, also within the grace', () => {
    const onCancel = vi.fn()
    render(<BridgeProgress label="Generating files…" onCancel={onCancel} canceling={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('canceling disables Cancel and says Canceling…', () => {
    const onCancel = vi.fn()
    render(<BridgeProgress label="Generating files…" onCancel={onCancel} canceling />)
    const cancel = screen.getByRole('button', { name: 'Canceling…' })
    expect(cancel).toBeDisabled()
    fireEvent.click(cancel)
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('Canceling…')
  })

  it('crossfades the status text when the label changes, not the seconds counter (UIMF-T3)', () => {
    const { rerender } = render(<BridgeProgress label="Generating files…" onCancel={() => {}} canceling={false} />)
    const first = screen.getByText('Generating files…')
    expect(first.className).toContain('animate-in')
    rerender(<BridgeProgress label="Applying your changes…" onCancel={() => {}} canceling={false} />)
    const next = screen.getByText('Applying your changes…')
    expect(next).not.toBe(first)
    expect(next.className).toContain('duration-(--motion-duration-fast)')
    expect(screen.getByText('0 s').className).not.toContain('animate-in')
  })

  it('stops its timer on unmount', () => {
    const { unmount } = render(<BridgeProgress label="x" onCancel={() => {}} canceling={false} />)
    unmount()
    vi.advanceTimersByTime(0) // jsdom's own `selectionchange` timer from focusing Cancel; the 1 s interval would stay
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('turnErrorMessage (copy table)', () => {
  it.each<[TurnErrorCode, string | RegExp]>([
    ['timeout', 'Claude took longer than 120 s and was stopped.'],
    ['schema_violation', 'Unexpected response from Claude.'],
    ['session_busy', 'A request is already running for this session.'],
    ['session_expired', 'This Claude session has expired.'],
    ['unreachable', 'Start the bridge, then check again.'],
    ['unauthorized', 'The bridge rejected the token. Reconnect it in Settings.'],
    ['not_configured', 'Connect the bridge to use the Library, the Generator and the Inbox.'],
    ['forbidden', /doesn't accept this page's address/],
    ['interrupted', 'The last request did not finish.'],
    ['claude_failed', 'Claude returned an error. Try again.'],
    ['something_else', 'Claude returned an error. Try again.'],
  ])('%s', (code, expected) => {
    const message = turnErrorMessage(code)
    if (typeof expected === 'string') expect(message).toBe(expected)
    else expect(message).toMatch(expected)
  })
})

describe('TurnErrorAlert (PROM-AC35, E14)', () => {
  it('schema violation: message and Retry', () => {
    const onRetry = vi.fn()
    const onRestart = vi.fn()
    render(<TurnErrorAlert code="schema_violation" onRetry={onRetry} onRestart={onRestart} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Unexpected response from Claude.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('timeout: Retry', () => {
    render(<TurnErrorAlert code="timeout" onRetry={() => {}} onRestart={() => {}} />)
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('expired session: only the restart-with-history action', () => {
    const onRetry = vi.fn()
    const onRestart = vi.fn()
    render(<TurnErrorAlert code="session_expired" onRetry={onRetry} onRestart={onRestart} />)
    expect(screen.getByRole('alert')).toHaveTextContent('This Claude session has expired.')
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start new session with the saved conversation as context' }))
    expect(onRestart).toHaveBeenCalledTimes(1)
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('forbidden: message without Retry', () => {
    render(<TurnErrorAlert code="forbidden" onRetry={() => {}} onRestart={() => {}} />)
    expect(screen.getByRole('alert')).toHaveTextContent(/doesn't accept this page's address/)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

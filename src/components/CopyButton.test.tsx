import { act, fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CopyButton, copyText } from './CopyButton'

// Patched at the boundaries: the sonner `toast` calls and `navigator.clipboard`.
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const DENIED = "Couldn't copy. Allow clipboard access and try again."
let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>
const click = () => act(async () => void fireEvent.click(screen.getByRole('button')))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('CopyButton (PROM-AC14)', () => {
  it('is named after the object and writes the text to the clipboard', async () => {
    render(<CopyButton text="Hello {{name}}" label={'Copy "SEO brief"'} />)
    expect(screen.getByRole('button', { name: 'Copy "SEO brief"' })).toBeInTheDocument()
    await click()
    expect(writeText).toHaveBeenCalledWith('Hello {{name}}')
    expect(toast.success).toHaveBeenCalledWith('Copied')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('toasts the given message and still copies the full text (LIB-AC17)', async () => {
    render(<CopyButton text="Run /p:feature now" label="Copy" message="Copied. 1 referenced item is missing" />)
    await click()
    expect(writeText).toHaveBeenCalledWith('Run /p:feature now')
    expect(toast.success).toHaveBeenCalledWith('Copied. 1 referenced item is missing')
  })

  it('the message does not change the clipboard-denied error toast', async () => {
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    render(<CopyButton text="x" label="Copy" message="Copied. 2 referenced items are missing" />)
    await click()
    expect(toast.error).toHaveBeenCalledWith(DENIED)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('swaps Copy for Check for 2 s, then restores it', async () => {
    const { container } = render(<CopyButton text="x" label="Copy" />)
    expect(container.querySelector('.lucide-copy')).toBeInTheDocument()
    await click()
    expect(container.querySelector('.lucide-check')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(1999))
    expect(container.querySelector('.lucide-check')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(container.querySelector('.lucide-copy')).toBeInTheDocument()
  })

  it('clipboard denied: error toast, no success toast, no Check', async () => {
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    const { container } = render(<CopyButton text="x" label="Copy" />)
    await click()
    expect(toast.error).toHaveBeenCalledWith(DENIED)
    expect(toast.success).not.toHaveBeenCalled()
    expect(container.querySelector('.lucide-check')).not.toBeInTheDocument()
  })

  it('no Clipboard API at all: same error toast', async () => {
    Reflect.deleteProperty(navigator, 'clipboard')
    render(<CopyButton text="x" label="Copy" />)
    await click()
    expect(toast.error).toHaveBeenCalledWith(DENIED)
  })

  it('disabled: no copy', async () => {
    render(<CopyButton text="x" label="Copy" disabled />)
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled()
    await click()
    expect(writeText).not.toHaveBeenCalled()
  })

  it('shows visible text when given children, keeping the accessible label', () => {
    render(
      <CopyButton text="x" label={'Copy "SEO brief"'}>
        Copy
      </CopyButton>,
    )
    expect(screen.getByRole('button', { name: 'Copy "SEO brief"' })).toHaveTextContent('Copy')
  })

  it('a second click inside the window restarts the 2 s timer', async () => {
    const { container } = render(<CopyButton text="x" label="Copy" />)
    await click()
    await act(() => vi.advanceTimersByTimeAsync(1500))
    await click()
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(container.querySelector('.lucide-check')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(container.querySelector('.lucide-copy')).toBeInTheDocument()
  })

  it('calls onCopied once after a successful write, not when the clipboard is denied (PQU-E1)', async () => {
    const onCopied = vi.fn()
    render(<CopyButton text="x" label="Copy" onCopied={onCopied} />)
    await click()
    expect(onCopied).toHaveBeenCalledTimes(1)
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    await click()
    expect(onCopied).toHaveBeenCalledTimes(1)
  })

  it('copyText resolves true on success and false with the error toast when denied or missing', async () => {
    expect(await copyText('a', 'Done')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('a')
    expect(toast.success).toHaveBeenCalledWith('Done')
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    expect(await copyText('b')).toBe(false)
    Reflect.deleteProperty(navigator, 'clipboard')
    expect(await copyText('c')).toBe(false)
    expect(toast.error).toHaveBeenCalledTimes(2)
    expect(toast.error).toHaveBeenCalledWith(DENIED)
  })

  it('is a focusable button (keyboard reachable)', () => {
    render(<CopyButton text="x" label="Copy" />)
    act(() => screen.getByRole('button').focus())
    expect(screen.getByRole('button')).toHaveFocus()
  })
})

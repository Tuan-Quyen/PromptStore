import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RippleLayer } from './RippleLayer'

function reduceMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

function renderHost(onClick = vi.fn()) {
  const view = render(
    <button type="button" data-testid="host" onClick={onClick}>
      Open
      <RippleLayer fillClassName="text-accent" />
    </button>,
  )
  const host = screen.getByTestId('host')
  host.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 40, right: 210, bottom: 60, x: 10, y: 20 }) as DOMRect
  return { ...view, host, onClick }
}

const enter = (host: HTMLElement, init: Record<string, unknown> = {}) =>
  fireEvent.pointerEnter(host, { clientX: 30, clientY: 30, pointerType: 'mouse', ...init })
const circles = (host: HTMLElement) => host.querySelectorAll<HTMLElement>('[data-ripple-circle]')

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('RippleLayer (UISET-AC6)', () => {
  it('is an inert aria-hidden layer that sits under the content and takes no pointer events', () => {
    const { host } = renderHost()
    const layer = host.querySelector<HTMLElement>('[data-ripple-layer]')!
    expect(layer).toHaveAttribute('aria-hidden', 'true')
    expect(layer).toHaveClass('pointer-events-none', 'absolute', 'inset-0', '-z-10', 'overflow-hidden', 'rounded-[inherit]', 'text-accent')
    expect(host).toHaveTextContent('Open')
  })

  it('mouse enter spreads one circle from the entry point: 380 ms cubic-bezier(0.2,0,0,1), farthest corner', () => {
    const { host } = renderHost()
    enter(host)
    const [circle, ...rest] = circles(host)
    expect(rest).toHaveLength(0)
    // Entry point (20, 10) inside the host; farthest corner is (200, 40) away.
    const radius = Math.hypot(180, 30)
    expect(circle.style.width).toBe(`${radius * 2}px`)
    expect(circle.style.left).toBe(`${20 - radius}px`)
    expect(circle.style.top).toBe(`${10 - radius}px`)
    expect(circle.style.transition).toContain('transform 380ms cubic-bezier(0.2, 0, 0, 1)')
    expect(circle.style.transform).toBe('scale(1)')
  })

  it('pointer leave fades it in 200 ms and removes it afterwards; entering again keeps one circle', () => {
    vi.useFakeTimers()
    const { host } = renderHost()
    enter(host)
    fireEvent.pointerLeave(host, { pointerType: 'mouse' })
    const circle = circles(host)[0]
    expect(circle.style.opacity).toBe('0')
    expect(circle.style.transition).toContain('opacity 200ms ease-out')
    act(() => void vi.advanceTimersByTime(200))
    expect(circles(host)).toHaveLength(0)

    enter(host)
    enter(host, { clientX: 100 })
    expect(circles(host)).toHaveLength(1)
  })

  it('draws nothing under prefers-reduced-motion (static hover fill only)', () => {
    reduceMotion(true)
    const { host } = renderHost()
    enter(host)
    expect(circles(host)).toHaveLength(0)
  })

  it('draws nothing for touch', () => {
    const { host } = renderHost()
    enter(host, { pointerType: 'touch' })
    expect(circles(host)).toHaveLength(0)
  })

  it('does not swallow clicks on the host', async () => {
    const { host, onClick } = renderHost()
    await userEvent.hover(host)
    await userEvent.click(host)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('marks its host and cleans up on unmount: marker, circle, timer and listeners are gone', () => {
    vi.useFakeTimers()
    const { host, unmount } = renderHost()
    expect(host).toHaveAttribute('data-ripple-host')
    enter(host)
    fireEvent.pointerLeave(host, { pointerType: 'mouse' })
    const clear = vi.spyOn(globalThis, 'clearTimeout')
    unmount()
    expect(clear).toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(host).not.toHaveAttribute('data-ripple-host')
    enter(host)
    expect(circles(host)).toHaveLength(0)
  })
})

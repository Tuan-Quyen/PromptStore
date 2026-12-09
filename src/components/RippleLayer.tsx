import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

const GROW_MS = 380
const FADE_MS = 200
const GROW_EASE = 'cubic-bezier(0.2, 0, 0, 1)'

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

type Props = {
  /** Text colour class whose colour is the ripple fill: the host's existing hover token, e.g. `text-accent`. */
  fillClassName: string
}

/**
 * Hover ripple (DESIGN.md Patterns): a circle spreads from where a mouse or pen enters the host, in 380 ms, and
 * fades in 200 ms on leave. Put it as the first child of the host (`relative isolate`, never `overflow-hidden`);
 * it listens on its parent, sits under the content and takes no pointer events. Touch, focus and
 * `prefers-reduced-motion` draw nothing, and index.css gives the host its static hover fill back there.
 */
export function RippleLayer({ fillClassName }: Props) {
  const layerRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const layer = layerRef.current
    const host = layer?.parentElement
    if (!layer || !host) return
    let circle: HTMLSpanElement | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    const clear = () => {
      clearTimeout(timer)
      circle?.remove()
      circle = null
    }

    const enter = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || reducedMotion()) return
      clear()
      const rect = host.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      const radius = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y))
      const next = document.createElement('span')
      next.setAttribute('data-ripple-circle', '')
      next.className = 'absolute rounded-full bg-current'
      Object.assign(next.style, {
        left: `${x - radius}px`,
        top: `${y - radius}px`,
        width: `${radius * 2}px`,
        height: `${radius * 2}px`,
        transform: 'scale(0)',
        opacity: '1',
        transition: `transform ${GROW_MS}ms ${GROW_EASE}, opacity ${FADE_MS}ms ease-out`,
      })
      layer.appendChild(next)
      circle = next
      next.getBoundingClientRect() // commit scale(0) so the next style change animates
      next.style.transform = 'scale(1)'
    }

    const leave = () => {
      if (!circle) return
      circle.style.opacity = '0'
      clearTimeout(timer)
      timer = setTimeout(clear, FADE_MS)
    }

    host.setAttribute('data-ripple-host', '')
    host.addEventListener('pointerenter', enter)
    host.addEventListener('pointerleave', leave)
    return () => {
      host.removeEventListener('pointerenter', enter)
      host.removeEventListener('pointerleave', leave)
      host.removeAttribute('data-ripple-host')
      clear()
    }
  }, [])

  return (
    <span
      ref={layerRef}
      aria-hidden="true"
      data-ripple-layer=""
      className={cn('pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]', fillClassName)}
    />
  )
}

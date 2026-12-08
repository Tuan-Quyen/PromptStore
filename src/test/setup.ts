import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// Tests run the dev (bridge) build by default; hosted tests stub it to false (vite.config.ts defines it in real builds).
// Assigned, not stubbed, so `vi.unstubAllGlobals()` restores it to true.
;(globalThis as { __BRIDGE_ENABLED__?: boolean }).__BRIDGE_ENABLED__ = true

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

// jsdom lacks these browser APIs; Radix, sonner and the theme code call them.
if (!window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}
Element.prototype.scrollIntoView ??= () => {}
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.releasePointerCapture ??= () => {}

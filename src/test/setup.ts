import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { saveBridgeConfig } from '@/lib/connection/bridgeConfig'

// `findBy*` and `waitFor` give up after 1 s by default; the first render of the whole app takes close to that in a full run.
// Kept under Vitest's 5 s test timeout, so a real failure still says what was missing.
configure({ asyncUtilTimeout: 4000 })

// Tests run the dev (bridge) build by default; hosted tests stub it to false (vite.config.ts defines it in real builds).
// Assigned, not stubbed, so `vi.unstubAllGlobals()` restores it to true.
;(globalThis as { __BRIDGE_ENABLED__?: boolean }).__BRIDGE_ENABLED__ = true

// The browser calls the bridge at the stored pairing (ADR-0010): tests start paired, `fetch` is always stubbed.
// A test of the unpaired state clears it with `clearBridgeConfig()`.
beforeEach(() => saveBridgeConfig({ url: 'http://127.0.0.1:8787', token: 'a1b2c3d4'.repeat(8) }))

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

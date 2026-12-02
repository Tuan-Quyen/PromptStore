import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@/app/ThemeProvider'
import { THEME_STORAGE_KEY, parseTheme } from '@/app/theme'
import { ThemeToggle } from './ThemeToggle'

type Listener = (event: MediaQueryListEvent) => void

/** Controllable `prefers-color-scheme` so tests can flip the OS preference. */
function stubMatchMedia(initialDark: boolean) {
  let dark = initialDark
  const listeners = new Set<Listener>()
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return dark
    },
    media: query,
    addEventListener: (_: string, l: Listener) => listeners.add(l),
    removeEventListener: (_: string, l: Listener) => listeners.delete(l),
  }))
  return {
    setDark(next: boolean) {
      dark = next
      for (const l of [...listeners]) l({ matches: next } as MediaQueryListEvent)
    },
    listenerCount: () => listeners.size,
  }
}

function renderToggle() {
  return render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>,
  )
}

async function choose(name: 'Light' | 'Dark' | 'System') {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /^Theme:/ }))
  await user.click(await screen.findByRole('menuitemradio', { name }))
}

const isDarkClass = () => document.documentElement.classList.contains('dark')

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.classList.remove('dark')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('theme value parsing', () => {
  it('accepts light, dark and system; anything else is system', () => {
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme('dark')).toBe('dark')
    expect(parseTheme('system')).toBe('system')
    for (const bad of [null, undefined, '', 'DARK', 'blue', 1, {}]) expect(parseTheme(bad)).toBe('system')
  })
})

describe('ThemeToggle', () => {
  it('defaults to System and follows the OS preference (PROM-AC47)', () => {
    stubMatchMedia(true)
    renderToggle()
    expect(screen.getByRole('button', { name: 'Theme: System' })).toBeInTheDocument()
    expect(isDarkClass()).toBe(true)
  })

  it('offers Light, Dark and System as a radio group with the current one checked', async () => {
    stubMatchMedia(false)
    const user = userEvent.setup()
    renderToggle()
    await user.click(screen.getByRole('button', { name: 'Theme: System' }))
    const items = await screen.findAllByRole('menuitemradio')
    expect(items.map((i) => i.textContent)).toEqual(['Light', 'Dark', 'System'])
    expect(screen.getByRole('menuitemradio', { name: 'System' })).toBeChecked()
  })

  it('Dark sets .dark and persists; Light removes it, even when the OS is dark', async () => {
    stubMatchMedia(true)
    renderToggle()
    await choose('Light')
    expect(isDarkClass()).toBe(false)
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    await choose('Dark')
    expect(isDarkClass()).toBe(true)
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(screen.getByRole('button', { name: 'Theme: Dark' })).toBeInTheDocument()
  })

  it('restores a stored choice on load', () => {
    stubMatchMedia(false)
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    renderToggle()
    expect(screen.getByRole('button', { name: 'Theme: Dark' })).toBeInTheDocument()
    expect(isDarkClass()).toBe(true)
  })

  it.each(['', 'purple', 'DARK'])('treats the stored value %j as System', (value) => {
    stubMatchMedia(false)
    window.localStorage.setItem(THEME_STORAGE_KEY, value)
    renderToggle()
    expect(screen.getByRole('button', { name: 'Theme: System' })).toBeInTheDocument()
    expect(isDarkClass()).toBe(false)
  })

  it('System follows OS changes live and stops following once a fixed theme is chosen', async () => {
    const media = stubMatchMedia(false)
    renderToggle()
    expect(isDarkClass()).toBe(false)
    act(() => media.setDark(true))
    expect(isDarkClass()).toBe(true)
    act(() => media.setDark(false))
    expect(isDarkClass()).toBe(false)
    await choose('Dark')
    expect(media.listenerCount()).toBe(0)
    act(() => media.setDark(false))
    expect(isDarkClass()).toBe(true)
  })

  it('blocked storage reads as System and a choice does not throw', async () => {
    stubMatchMedia(false)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    renderToggle()
    expect(screen.getByRole('button', { name: 'Theme: System' })).toBeInTheDocument()
    await choose('Dark')
    expect(isDarkClass()).toBe(true)
    expect(screen.getByRole('button', { name: 'Theme: Dark' })).toBeInTheDocument()
  })
})

describe('index.html pre-paint script', () => {
  const html = readFileSync(path.resolve(import.meta.dirname, '../../index.html'), 'utf8')

  it('reads the same storage key ThemeToggle writes', () => {
    expect(THEME_STORAGE_KEY).toBe('prompt-store-theme')
    expect(html).toContain(`'${THEME_STORAGE_KEY}'`)
  })

  it('uses the same class and the same three values', () => {
    expect(html).toContain("classList.add('dark')")
    expect(html).toContain("=== 'dark'")
    expect(html).toContain("!== 'light'")
    expect(html).toContain('prefers-color-scheme: dark')
  })
})

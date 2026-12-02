import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { DARK_QUERY, ThemeContext, isDark, readStoredTheme, writeStoredTheme, type Theme } from './theme'

function applyDarkClass(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark)
}

/**
 * Owns the theme choice (PROM-AC47): persisted in localStorage, `.dark` on <html>, and in `system`
 * it follows the OS preference live. The pre-paint script in index.html sets the first class.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readStoredTheme)

  useEffect(() => {
    applyDarkClass(isDark(theme))
    if (theme !== 'system') return
    let mql: MediaQueryList
    try {
      mql = window.matchMedia(DARK_QUERY)
    } catch {
      return
    }
    const onChange = (event: MediaQueryListEvent) => applyDarkClass(event.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [theme])

  const setTheme = useCallback((next: Theme) => {
    writeStoredTheme(next)
    setThemeState(next)
  }, [])

  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

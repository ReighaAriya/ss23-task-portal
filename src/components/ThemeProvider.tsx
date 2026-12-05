import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { Moon, Sun } from 'lucide-react'
import { persistTheme, readStoredTheme, type Theme } from '../lib/theme'

interface ThemeContextValue {
  theme: Theme
  setTheme: (theme: Theme) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function applyThemeFallback(theme: Theme) {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setCurrentTheme] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'light'
    try { return readStoredTheme(window.localStorage) } catch { return 'light' }
  })

  const setTheme = useCallback((nextTheme: Theme) => {
    const normalized = nextTheme === 'dark' ? 'dark' : 'light'
    setCurrentTheme(normalized)
    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      try { persistTheme(normalized, window.localStorage, document.documentElement) }
      catch { applyThemeFallback(normalized) }
    }
  }, [])

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme must be used inside ThemeProvider.')
  return value
}

export function ThemeSelector() {
  const { theme, setTheme } = useTheme()
  return (
    <label className="theme-selector">
      <span className="theme-selector-icon" aria-hidden="true">{theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}</span>
      <span className="theme-selector-label">Tampilan</span>
      <select aria-label="Pilih tampilan" value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
        <option value="light">Terang</option>
        <option value="dark">Gelap</option>
      </select>
    </label>
  )
}

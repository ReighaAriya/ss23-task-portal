export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'ss23-theme'

export interface ThemeStorage {
  getItem(key: string): string | null
}

export interface ThemeRoot {
  dataset: Record<string, string | undefined>
  style: { colorScheme?: string }
}

export function normalizeTheme(value: unknown): Theme {
  return value === 'dark' ? 'dark' : 'light'
}

export function readStoredTheme(storage?: ThemeStorage | null): Theme {
  try {
    return normalizeTheme(storage?.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'light'
  }
}

export function applyTheme(theme: Theme, root: ThemeRoot): void {
  root.dataset.theme = normalizeTheme(theme)
  root.style.colorScheme = normalizeTheme(theme)
}


export interface ThemeStorageWriter extends ThemeStorage {
  setItem(key: string, value: string): void
}

export function persistTheme(theme: Theme, storage: ThemeStorageWriter, root: ThemeRoot): void {
  const normalized = normalizeTheme(theme)
  applyTheme(normalized, root)
  try {
    storage.setItem(THEME_STORAGE_KEY, normalized)
  } catch {
    // The current page still changes theme when browser storage is unavailable.
  }
}

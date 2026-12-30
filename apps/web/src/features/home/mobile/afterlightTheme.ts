export type AfterlightTheme = 'light' | 'dark'

export const AFTERLIGHT_THEME_STORAGE_KEY = 'afterlight-theme'
export const LIGHT_THEME_COLOR = '#F7F8FB'
export const DARK_THEME_COLOR = '#141720'

export function getCurrentAfterlightTheme(
  win: Window = window,
  doc: Document = win.document,
): AfterlightTheme {
  const attr = doc.documentElement.dataset.theme
  if (attr === 'light' || attr === 'dark')
    return attr

  if (typeof win.matchMedia === 'function' && win.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

function syncThemeMeta(theme: AfterlightTheme, doc: Document): void {
  const colorSchemeMeta = doc.querySelector('meta[name="color-scheme"]')
  if (colorSchemeMeta instanceof HTMLMetaElement) {
    colorSchemeMeta.content = theme
  }
  const themeColorMeta = doc.querySelector('meta[name="theme-color"]')
  if (themeColorMeta instanceof HTMLMetaElement) {
    themeColorMeta.content = theme === 'dark'
      ? DARK_THEME_COLOR
      : LIGHT_THEME_COLOR
  }
}

export function applyAfterlightTheme(
  theme: AfterlightTheme,
  win: Window = window,
  doc: Document = win.document,
): void {
  doc.documentElement.dataset.theme = theme
  syncThemeMeta(theme, doc)
  try {
    win.localStorage.setItem(AFTERLIGHT_THEME_STORAGE_KEY, theme)
  }
  catch {
    // Storage blocked or quota exceeded: keep live theme applied in memory.
  }
}

export function toggleAfterlightTheme(
  win: Window = window,
  doc: Document = win.document,
): AfterlightTheme {
  const next: AfterlightTheme = getCurrentAfterlightTheme(win, doc) === 'dark'
    ? 'light'
    : 'dark'
  applyAfterlightTheme(next, win, doc)
  return next
}

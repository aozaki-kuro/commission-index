import { animateThemeGlyphFlip, runAfterlightViewTransition } from '@features/home/motion/afterlightCoreMotion'

export type AfterlightTheme = 'light' | 'dark'

export const AFTERLIGHT_THEME_STORAGE_KEY = 'afterlight-theme'
export const LIGHT_THEME_COLOR = '#F7F8FB'
export const DARK_THEME_COLOR = '#141720'

// Tracks in-flight View Transition target theme so rapid double-clicks alternate cleanly.
const pendingThemes = new WeakMap<Document, AfterlightTheme>()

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

function commitAfterlightTheme(
  theme: AfterlightTheme,
  win: Window,
  doc: Document,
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

export function applyAfterlightTheme(
  theme: AfterlightTheme,
  win: Window = window,
  doc: Document = win.document,
): void {
  pendingThemes.delete(doc)
  commitAfterlightTheme(theme, win, doc)
}

export function toggleAfterlightTheme(
  win: Window = window,
  doc: Document = win.document,
): AfterlightTheme {
  const current = pendingThemes.get(doc) ?? getCurrentAfterlightTheme(win, doc)
  const next: AfterlightTheme = current === 'dark'
    ? 'light'
    : 'dark'
  pendingThemes.set(doc, next)
  runAfterlightViewTransition({
    kind: 'theme',
    win,
    doc,
    update: () => {
      if (pendingThemes.get(doc) === next) {
        pendingThemes.delete(doc)
      }
      commitAfterlightTheme(next, win, doc)
    },
    onReady: () => {
      animateThemeGlyphFlip(next === 'dark', win, doc)
    },
    onFinished: () => {
      if (pendingThemes.get(doc) === next) {
        pendingThemes.delete(doc)
      }
    },
  })
  return next
}

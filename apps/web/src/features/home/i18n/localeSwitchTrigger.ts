import type { WebLocale } from '@config/locales'
import {
  getWebLocalePathname,
  normalizeWebLocale,
  resolveWebLocaleFromPathname,
} from '@config/locales'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'

type ClientLocaleSwitchModule = typeof import('./clientLocaleSwitch')

let cachedModule: ClientLocaleSwitchModule | null = null
let pendingLoad: Promise<ClientLocaleSwitchModule> | null = null
let switchSequence = 0

function loadClientLocaleSwitchModule(): Promise<ClientLocaleSwitchModule> {
  if (cachedModule)
    return Promise.resolve(cachedModule)
  if (!pendingLoad) {
    pendingLoad = import('./clientLocaleSwitch').then(
      (module) => {
        cachedModule = module
        return module
      },
      (error: unknown) => {
        pendingLoad = null
        throw error
      },
    )
  }
  return pendingLoad
}

export function buildLocaleUrl(locale: WebLocale, currentHref: string): string {
  const url = new URL(currentHref)
  url.pathname = getWebLocalePathname(locale)
  return `${url.pathname}${url.search}${url.hash}`
}

/**
 * Warms the lazy locale-switch chunk (~3–4 KB gzipped) when the user opens a language control,
 * keeping `homeLocale.ts` out of the initial page load for the ~99% of sessions that never switch.
 */
export function preloadHomeLocaleSwitch(): void {
  if (typeof window === 'undefined' || cachedModule || pendingLoad)
    return
  void loadClientLocaleSwitchModule().catch(() => {
    // Retry on click if a speculative preload fails (e.g. transient network drop).
  })
}

export interface SwitchHomeLocaleOptions {
  historyMode?: 'push' | 'none'
  win?: Window
  doc?: Document
  loadModule?: () => Promise<ClientLocaleSwitchModule>
}

export async function switchHomeLocale(
  rawLocale: string,
  {
    historyMode = 'push',
    win = window,
    doc = document,
    loadModule = loadClientLocaleSwitchModule,
  }: SwitchHomeLocaleOptions = {},
): Promise<boolean> {
  const nextLocale = normalizeWebLocale(rawLocale)
  const currentPathnameLocale = resolveWebLocaleFromPathname(win.location.pathname)
  const storeLocale = homeUiStore.getSnapshot().locale
  const currentRequest = ++switchSequence

  if (nextLocale === storeLocale && nextLocale === currentPathnameLocale) {
    return true
  }

  try {
    const module = await loadModule()
    // Ignore stale async resolutions if the user clicked another locale or returned to the current locale.
    if (currentRequest !== switchSequence)
      return false

    module.applyHomeLocaleToDocument(nextLocale, doc)

    if (historyMode === 'push') {
      // Re-read the latest query/hash after async chunk load so edits made in flight are never overwritten.
      const nextUrl = buildLocaleUrl(nextLocale, win.location.href)
      const currentUrl = `${win.location.pathname}${win.location.search}${win.location.hash}`
      if (nextUrl !== currentUrl) {
        win.history.pushState(win.history.state, '', nextUrl)
      }
    }
    return true
  }
  catch {
    if (currentRequest === switchSequence && historyMode === 'push') {
      // Graceful fallback when an immutable chunk cannot be fetched (e.g. stale tab after a deploy).
      win.location.assign(buildLocaleUrl(nextLocale, win.location.href))
    }
    return false
  }
}

export function mountHomeLocalePopstate(
  win: Window = window,
  doc: Document = document,
): () => void {
  const onPopState = () => {
    const urlLocale = resolveWebLocaleFromPathname(win.location.pathname)
    if (urlLocale === homeUiStore.getSnapshot().locale) {
      // Invalidate any in-flight async locale switch so it cannot override a popstate back to this locale.
      switchSequence += 1
      return
    }
    void switchHomeLocale(urlLocale, {
      historyMode: 'none',
      win,
      doc,
    })
  }

  win.addEventListener('popstate', onPopState)
  return () => {
    win.removeEventListener('popstate', onPopState)
  }
}

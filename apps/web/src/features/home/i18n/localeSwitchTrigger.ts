import type { WebLocale } from '@config/locales'
import { normalizeWebLocale } from '@config/locales'
import { COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { persistOpeningPlateSlotForNavigation } from '@features/home/listing/openingPlateSlot'
import { runAfterlightViewTransition } from '@features/home/motion/afterlightCoreMotion'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { buildHomeLocaleSwitchUrl, parseHomeLocation } from '@lib/navigation/homeLocation'
import {
  createHomeNavigationTransaction,
  getHomeNavigationTransaction,
} from '@lib/navigation/homeNavigationTransaction'

type ClientLocaleSwitchModule = typeof import('./clientLocaleSwitch')

let cachedModule: ClientLocaleSwitchModule | null = null
let pendingLoad: Promise<ClientLocaleSwitchModule> | null = null
let localeSwitchGeneration = 0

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
  return buildHomeLocaleSwitchUrl(currentHref, locale)
}

/**
 * Returns `true` only when in-place locale switching can update both shell chrome and commission cards:
 * - On catalog-backed SSR pages (`#--------Commissions--------[data-catalog-version]`), requires
 *   `listHydrationStatus === 'ready'` strictly (never `'idle'`, `'loading'`, or `'failed'`), so slow
 *   or failing catalogs fall back to native static navigation without chrome-only locale drift.
 * - On non-catalog fixtures/pages, returns `false` if hydration is explicitly `'failed'`.
 */
export function canUseInPlaceLocaleSwitch(doc: Document = document): boolean {
  const storeState = homeUiStore.getSnapshot()
  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  if (storeState.listHydrationStatus === 'failed' || listRoot?.dataset.commissionListHydrated === 'failed')
    return false

  if (listRoot && Boolean(listRoot.dataset.catalogVersion)) {
    return storeState.listHydrationStatus === 'ready'
  }

  return true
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
  const currentPathnameLocale = parseHomeLocation(win.location.href).locale
  const storeLocale = homeUiStore.getSnapshot().locale
  const tx = typeof window !== 'undefined' && win === window
    ? getHomeNavigationTransaction()
    : createHomeNavigationTransaction({ win })
  localeSwitchGeneration += 1
  const requestGeneration = localeSwitchGeneration
  // For `popstate` (`historyMode: 'none'`), capture the already-issued popstate token without
  // incrementing `tx`'s sequence so scroll restoration bound to `expectedNavSeq` is not aborted.
  const token = historyMode === 'none'
    ? tx.captureToken()
    : tx.beginAsync()
  const isCurrentRequest = () => token.isCurrent() && requestGeneration === localeSwitchGeneration

  if (nextLocale === storeLocale && nextLocale === currentPathnameLocale) {
    return true
  }

  // When list hydration failed, bail out of in-place switching so the browser navigates natively
  // to the localized static route instead of creating chrome-only locale drift.
  if (!canUseInPlaceLocaleSwitch(doc)) {
    if (historyMode === 'push') {
      persistOpeningPlateSlotForNavigation(doc, win)
      win.location.assign(buildLocaleUrl(nextLocale, win.location.href))
    }
    return false
  }

  try {
    const module = await loadModule()
    // Ignore stale async resolutions if another navigation or popstate superseded this request.
    if (!isCurrentRequest())
      return false

    if (!canUseInPlaceLocaleSwitch(doc)) {
      if (historyMode === 'push') {
        persistOpeningPlateSlotForNavigation(doc, win)
        win.location.assign(buildLocaleUrl(nextLocale, win.location.href))
      }
      return false
    }

    let committed = false
    let commitError: unknown = null
    let hasCommitError = false
    const commitLocale = () => {
      if (!isCurrentRequest())
        return
      try {
        module.applyHomeLocaleToDocument(nextLocale, doc)

        if (historyMode === 'push') {
          // Re-read the latest view/query/hash after async chunk load so edits made in flight are never overwritten.
          tx.commitLocaleSwitch(nextLocale)
        }
        committed = true
      }
      catch (error) {
        commitError = error
        hasCommitError = true
      }
    }

    if (historyMode === 'push') {
      const vt = runAfterlightViewTransition({
        kind: 'locale',
        win,
        doc,
        update: commitLocale,
      })
      await vt.updateDone
      if (hasCommitError) {
        throw commitError
      }
      return committed
    }

    commitLocale()
    if (hasCommitError) {
      throw commitError
    }
    return committed
  }
  catch {
    if (isCurrentRequest() && historyMode === 'push') {
      // Graceful fallback when an immutable chunk cannot be fetched (e.g. stale tab after a deploy).
      persistOpeningPlateSlotForNavigation(doc, win)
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
    const urlLocale = parseHomeLocation(win.location.href).locale
    if (urlLocale === homeUiStore.getSnapshot().locale) {
      // Cancel any in-flight async locale switch without mutating `homeNavigationTransaction`'s
      // sequence, preserving the just-issued popstate `expectedNavSeq` for scroll restoration.
      localeSwitchGeneration += 1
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

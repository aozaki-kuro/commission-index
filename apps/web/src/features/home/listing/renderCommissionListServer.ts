import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import { getHomeLocaleMessages, normalizeHomeLocale } from '@features/home/i18n/homeLocale'
import { createHomeUiStore } from '@features/home/store/homeUiStoreCore'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { CommissionListView } from './CommissionListView'
import { toStoreViewMode } from './listingContracts'

// React 19 `renderToString` automatically hoists `<link rel="preload" as="image" .../>` hints for
// `fetchPriority="high"` and `loading="eager"` `<img>` elements into the rendered string.
// `BaseLayout.astro` is the sole owner of the `<head>` LCP image preload, so we strip React's
// hoisted image preload links from the body HTML to prevent duplicate preloads.
const REACT_IMAGE_PRELOAD_LINK_PATTERN
  = /<link\b(?=[^>]+?\brel=["']preload["'])(?=[^>]+?\bas=["']image["'])[^>]+>/gi

export interface RenderCommissionListServerOptions {
  readonly catalog: HomeDisplayCatalog
  readonly locale?: string | WebLocale
  readonly viewMode: ListingViewMode
  readonly archivedVisible?: boolean
  readonly localeMessages?: HomeLocaleMessages
}

export function stripReactImagePreloadLinks(html: string): string {
  return html.replace(REACT_IMAGE_PRELOAD_LINK_PATTERN, '')
}

export function renderCommissionListServer({
  catalog,
  locale,
  viewMode,
  archivedVisible = false,
  localeMessages,
}: RenderCommissionListServerOptions): string {
  const resolvedLocale = normalizeHomeLocale(locale)
  const resolvedMessages = localeMessages ?? getHomeLocaleMessages(resolvedLocale)

  // Isolate SSR store state per render call so concurrent static route builds never share state.
  const serverStore = createHomeUiStore({
    locale: resolvedLocale,
    localeMessages: resolvedMessages,
    viewMode: toStoreViewMode(viewMode),
    archivedVisible,
    ageGateOpen: true,
  })

  const rawHtml = renderToString(
    createElement(CommissionListView, {
      catalog,
      initialLocale: resolvedLocale,
      initialViewMode: viewMode,
      initialArchivedVisible: archivedVisible,
      initialAgeConfirmed: false,
      initialLocaleMessages: resolvedMessages,
      store: serverStore,
      win: null,
    }),
  )

  return stripReactImagePreloadLinks(rawHtml)
}

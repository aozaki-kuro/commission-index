import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import { getHomeLocaleMessages, normalizeHomeLocale } from '@features/home/i18n/homeLocale'
import { createHomeUiStore } from '@features/home/store/homeUiStoreCore'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { CommissionListView } from './CommissionListView'
import { toStoreViewMode } from './listingContracts'
import { OpeningLeadPlate } from './OpeningLeadPlate'

// React 19 `renderToString` automatically hoists `<link rel="preload" as="image" .../>` hints for
// `fetchPriority="high"` and `loading="eager"` `<img>` elements into the rendered string.
// `HomePage.astro` is the sole owner of the `<head>` LCP image preload, so we strip React's
// hoisted image preload links from the body HTML to prevent duplicate preloads.
const REACT_IMAGE_PRELOAD_LINK_PATTERN
  = /<link\b(?=[^>]+?\brel=["']preload["'])(?=[^>]+?\bas=["']image["'])[^>]+>/gi

export interface RenderCommissionListServerOptions {
  readonly catalog: HomeDisplayCatalog
  readonly locale?: string | WebLocale
  readonly viewMode: ListingViewMode
  readonly archivedVisible?: boolean
  readonly localeMessages?: HomeLocaleMessages
  /** When non-null, `#opening-plate` renders this lead work above the directory band so rooms omit it when unfiltered. */
  readonly excludeLeadPublicId?: string | null
}

export interface RenderOpeningLeadPlateServerOptions {
  readonly catalog: HomeDisplayCatalog
  readonly locale?: string | WebLocale
  readonly viewMode: ListingViewMode
  readonly localeMessages?: HomeLocaleMessages
}

export function stripReactImagePreloadLinks(html: string): string {
  return html.replace(REACT_IMAGE_PRELOAD_LINK_PATTERN, '')
}

export function renderOpeningLeadPlateServer({
  catalog,
  locale,
  viewMode,
  localeMessages,
}: RenderOpeningLeadPlateServerOptions): string {
  const resolvedLocale = normalizeHomeLocale(locale)
  const resolvedMessages = localeMessages ?? getHomeLocaleMessages(resolvedLocale)

  const serverStore = createHomeUiStore({
    locale: resolvedLocale,
    localeMessages: resolvedMessages,
    viewMode: toStoreViewMode(viewMode),
    archivedVisible: false,
    ageGateOpen: true,
  })

  const rawHtml = renderToString(
    createElement(OpeningLeadPlate, {
      catalog,
      initialLocale: resolvedLocale,
      initialViewMode: viewMode,
      initialAgeConfirmed: false,
      initialLocaleMessages: resolvedMessages,
      store: serverStore,
      win: null,
    }),
  )

  return stripReactImagePreloadLinks(rawHtml)
}

export function renderCommissionListServer({
  catalog,
  locale,
  viewMode,
  archivedVisible = false,
  localeMessages,
  excludeLeadPublicId = null,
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
      hasExternalOpeningPlate: Boolean(excludeLeadPublicId),
      initialLocaleMessages: resolvedMessages,
      store: serverStore,
      win: null,
    }),
  )

  return stripReactImagePreloadLinks(rawHtml)
}

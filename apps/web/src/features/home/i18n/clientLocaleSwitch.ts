import type { WebLocale } from '@config/locales'
import type { CommissionViewMode } from '@lib/navigation/homeLocation'
import type { HomeLocaleMessages } from './homeLocale'
import { resolveCharacterDisplayName } from '@commission-index/domain'
import { SiteMeta } from '@config/siteMeta'
import { HOME_LOCALE_SWITCHED_EVENT } from '@features/home/events'
import { COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { homeUiStore, toCommissionViewMode } from '@features/home/store/homeUiStoreCore'
import { getHomeRoutePathname, parseHomeLocation } from '@lib/navigation/homeLocation'
import { getHomeLocaleMessages, getHomePageTitle } from './homeLocale'

type StaticI18nResolver = (messages: HomeLocaleMessages, el: HTMLElement) => string

// Static Astro chrome/hero/footer/age-gate nodes only. Commission cards, archived disclosure,
// and interest buttons are owned by React `<CommissionListView />` and re-render via `homeUiStore`.
const STATIC_I18N_RESOLVERS: Record<string, StaticI18nResolver> = {
  'description.heading': m => m.description.heading,
  'description.introductionTitle': m => m.description.introductionTitle,
  'description.previewTextBeforeRss': m => m.description.previewTextBeforeRss,
  'description.rssLinkLabel': m => m.description.rssLinkLabel,
  'description.previewTextAfterRss': m => m.description.previewTextAfterRss,
  'description.supportIllustratorsText': m => m.description.supportIllustratorsText,
  'description.contactTextBeforeOdaibako': m => m.description.contactTextBeforeOdaibako,
  'description.odaibakoLinkLabel': m => m.description.odaibakoLinkLabel,
  'description.contactTextBetweenLinks': m => m.description.contactTextBetweenLinks,
  'description.emailLinkLabel': m => m.description.emailLinkLabel,
  'description.contactTextAfterEmail': m => m.description.contactTextAfterEmail,
  'update.recentUpdates': m => m.update.recentUpdates,
  'update.noActiveUpdatesFound': m => m.update.noActiveUpdatesFound,
  'update.totalCommissions': (m, el) => {
    const count = Number(el.dataset.i18nCount ?? '0')
    const suffix = el.dataset.i18nMilestone === 'true'
      ? ' 🎉'
      : ''
    return `${m.update.formatTotalCommissions(count)}${suffix}`
  },
  'footer.notice': m => m.footer.notice,
  'warning.title': m => m.warning.title,
  'warning.srDescription': m => m.warning.srDescription,
  'warning.contentLine1': m => m.warning.contentLine1,
  'warning.contentLine2': m => m.warning.contentLine2,
  'warning.barMessage': m => m.warning.barMessage,
  'warning.noscriptMessage': m => m.warning.noscriptMessage,
  'warning.confirmAge': m => m.warning.confirmAge,
}

function setMetaContent(doc: Document, selector: string, value: string): void {
  const el = doc.querySelector(selector)
  if (el instanceof HTMLMetaElement) {
    el.content = value
  }
}

function resolveCurrentViewMode(doc: Document): CommissionViewMode {
  const win = doc.defaultView ?? (typeof window !== 'undefined'
    ? window
    : null)
  if (win?.location?.href) {
    return parseHomeLocation(win.location.href).viewMode
  }
  return toCommissionViewMode(homeUiStore.getSnapshot().viewMode)
}

function updateDocumentHeadMetadata(
  locale: WebLocale,
  viewMode: CommissionViewMode,
  messages: HomeLocaleMessages,
  doc: Document,
): void {
  const characterTitle = getHomePageTitle(messages, 'character')
  const timelineTitle = getHomePageTitle(messages, 'timeline')
  const pageTitle = viewMode === 'timeline'
    ? timelineTitle
    : characterTitle

  doc.documentElement.lang = messages.lang
  doc.title = pageTitle

  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  if (listRoot) {
    listRoot.dataset.titleCharacter = characterTitle
    listRoot.dataset.titleTimeline = timelineTitle
  }

  const canonicalUrl = new URL(getHomeRoutePathname(locale, viewMode), SiteMeta.canonicalUrl).toString()
  const canonicalLink = doc.querySelector('link[rel="canonical"]')
  if (canonicalLink instanceof HTMLLinkElement) {
    canonicalLink.href = canonicalUrl
  }

  setMetaContent(doc, 'meta[name="description"]', messages.meta.description)
  setMetaContent(doc, 'meta[property="og:title"]', pageTitle)
  setMetaContent(doc, 'meta[property="og:description"]', messages.meta.description)
  setMetaContent(doc, 'meta[property="og:url"]', canonicalUrl)
  setMetaContent(doc, 'meta[name="twitter:title"]', pageTitle)
  setMetaContent(doc, 'meta[name="twitter:description"]', messages.meta.description)
}

/**
 * Patches localized static Astro chrome (head, hero, footer, age-gate shield, inline menu trigger)
 * and publishes the new locale messages to `homeUiStore` so React islands and `<CommissionListView />`
 * re-render in place with zero network HTML fetch and zero DOM/image teardown.
 */
export function applyHomeLocaleToDocument(locale: WebLocale, doc: Document = document): void {
  const messages = getHomeLocaleMessages(locale)
  const viewMode = resolveCurrentViewMode(doc)

  updateDocumentHeadMetadata(locale, viewMode, messages, doc)
  homeUiStore.setLocale(locale, messages)

  for (const el of doc.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.dataset.i18n
    if (!key)
      continue
    const resolver = STATIC_I18N_RESOLVERS[key]
    if (resolver) {
      el.textContent = resolver(messages, el)
    }
  }

  for (const el of doc.querySelectorAll<HTMLElement>('[data-char-name-en]')) {
    const enName = el.dataset.charNameEn
    if (!enName)
      continue
    const resolved = resolveCharacterDisplayName(
      {
        name: enName,
        nameJa: el.dataset.charNameJa ?? null,
        nameZhTw: el.dataset.charNameZhTw ?? null,
      },
      locale,
    )
    el.textContent = resolved.text
    if (locale !== 'en' && resolved.lang === 'en') {
      el.setAttribute('lang', 'en')
    }
    else {
      el.removeAttribute('lang')
    }
  }

  for (const el of doc.querySelectorAll<HTMLElement>('[data-char-lang-fallback]')) {
    if (locale !== 'en') {
      el.setAttribute('lang', 'en')
    }
    else {
      el.removeAttribute('lang')
    }
  }

  const ageGateBarAnchor = doc.querySelector<HTMLElement>('[data-age-gate-bar-anchor="true"]')
  if (ageGateBarAnchor) {
    ageGateBarAnchor.dataset.ageGateLockedAlt = messages.warning.lockedPreviewAlt
    const regionEl = ageGateBarAnchor.matches('[role="region"]')
      ? ageGateBarAnchor
      : (ageGateBarAnchor.querySelector<HTMLElement>('[role="region"]')
        ?? ageGateBarAnchor.querySelector<HTMLElement>('[data-age-gate-bar="true"]')
        ?? ageGateBarAnchor)
    regionEl.setAttribute('aria-label', messages.warning.barAriaLabel)
  }

  doc.defaultView?.dispatchEvent(
    new CustomEvent(HOME_LOCALE_SWITCHED_EVENT, {
      detail: { locale },
    }),
  )
}

import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from './homeLocale'
import { getWebLocalePathname } from '@config/locales'
import { SiteMeta } from '@config/siteMeta'
import { buildCommissionImageAlt } from '@features/home/commission/commissionImageAlt'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { getHomeLocaleMessages } from './homeLocale'

type StaticI18nResolver = (messages: HomeLocaleMessages, el: HTMLElement) => string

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
  'update.noActiveUpdatesFound': m => m.update.noActiveUpdatesFound,
  'update.lastUpdate': m => m.update.lastUpdate,
  'update.totalCommissions': (m, el) => {
    const count = Number(el.dataset.i18nCount ?? '0')
    const suffix = el.dataset.i18nMilestone === 'true'
      ? ' 🎉'
      : ''
    return `${m.update.formatTotalCommissions(count)}${suffix}`
  },
  'footer.rightsLine': (m, el) => {
    const index = Number(el.dataset.i18nIndex ?? '0')
    return m.footer.rightsLines[index] ?? ''
  },
  'footer.obscuredNames': m => m.footer.obscuredNames,
  'footer.noIndexing': m => m.footer.noIndexing,
  'controls.archivedCharactersCollapsedTitle': m => m.controls.archivedCharactersCollapsedTitle,
  'controls.archivedCharactersCollapsedHint': m => m.controls.archivedCharactersCollapsedHint,
  'controls.loadArchivedCharacters': m => m.controls.loadArchivedCharacters,
  'controls.collapsedArchivedSummary': (m, el) => {
    const characterCount = Number(el.dataset.i18nChars ?? '0')
    const commissionCount = Number(el.dataset.i18nCommissions ?? '0')
    return m.controls.formatCollapsedArchivedSummary(characterCount, commissionCount)
  },
  'listing.toBeAnnounced': m => m.listing.toBeAnnounced,
  'listing.sourceImageNotFound': m => m.listing.sourceImageNotFound,
  'listing.designLink': m => m.listing.designLink,
  'listing.anonymousCreator': m => m.listing.anonymousCreator,
  'warning.title': m => m.warning.title,
  'warning.srDescription': m => m.warning.srDescription,
  'warning.contentLine1': m => m.warning.contentLine1,
  'warning.contentLine2': m => m.warning.contentLine2,
  'warning.confirmAge': m => m.warning.confirmAge,
  'warning.leaveNow': m => m.warning.leaveNow,
}

function setMetaContent(doc: Document, selector: string, value: string): void {
  const el = doc.querySelector(selector)
  if (el instanceof HTMLMetaElement) {
    el.content = value
  }
}

function updateDocumentHeadMetadata(locale: WebLocale, messages: HomeLocaleMessages, doc: Document): void {
  doc.documentElement.lang = messages.lang
  doc.title = messages.meta.title

  const canonicalUrl = new URL(getWebLocalePathname(locale), SiteMeta.canonicalUrl).toString()
  const canonicalLink = doc.querySelector('link[rel="canonical"]')
  if (canonicalLink instanceof HTMLLinkElement) {
    canonicalLink.href = canonicalUrl
  }

  setMetaContent(doc, 'meta[name="description"]', messages.meta.description)
  setMetaContent(doc, 'meta[property="og:title"]', messages.meta.title)
  setMetaContent(doc, 'meta[property="og:description"]', messages.meta.description)
  setMetaContent(doc, 'meta[property="og:url"]', canonicalUrl)
  setMetaContent(doc, 'meta[name="twitter:title"]', messages.meta.title)
  setMetaContent(doc, 'meta[name="twitter:description"]', messages.meta.description)
}

/**
 * Patches all localized static DOM text and publishes the new locale messages to `homeUiStore`
 * so React islands re-render in place with zero network HTML fetch and zero DOM/image teardown.
 */
export function applyHomeLocaleToDocument(locale: WebLocale, doc: Document = document): void {
  const messages = getHomeLocaleMessages(locale)

  updateDocumentHeadMetadata(locale, messages, doc)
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

  const inlineToggle = doc.querySelector<HTMLButtonElement>('[data-mobile-hamburger-inline-toggle="true"]')
  if (inlineToggle) {
    const isExpanded = inlineToggle.getAttribute('aria-expanded') === 'true'
    inlineToggle.setAttribute(
      'aria-label',
      isExpanded
        ? messages.controls.closeNavigationMenu
        : messages.controls.openNavigationMenu,
    )
  }

  for (const el of doc.querySelectorAll<HTMLElement>('[data-commission-part-label][data-commission-part-number]')) {
    const partNumber = Number(el.dataset.commissionPartNumber)
    if (Number.isFinite(partNumber)) {
      el.textContent = messages.listing.formatPartLabel(partNumber)
    }
  }

  for (const button of doc.querySelectorAll<HTMLButtonElement>('[data-commission-interest-key]')) {
    button.dataset.commissionInterestRecordedLabel = messages.listing.wantThisRecorded
    button.dataset.commissionInterestRecordedTitle = messages.listing.wantThisRecordedTitle
    const isRecorded = button.disabled || button.getAttribute('aria-pressed') === 'true'
    const label = button.querySelector<HTMLElement>('[data-commission-interest-label]')
    if (label) {
      label.textContent = isRecorded
        ? messages.listing.wantThisRecorded
        : messages.listing.wantThis
    }
    button.title = isRecorded
      ? messages.listing.wantThisRecordedTitle
      : messages.listing.wantThisTitle
  }

  for (const wrapper of doc.querySelectorAll<HTMLElement>('[data-commission-image][data-i18n-anon-year]')) {
    const year = wrapper.dataset.i18nAnonYear ?? ''
    wrapper.dataset.commissionAlt = year
      ? `© ${year} ${messages.listing.anonymousCreator} & Crystallize`
      : `${messages.listing.anonymousCreator} & Crystallize`
  }

  for (const img of doc.querySelectorAll<HTMLImageElement>('img[data-i18n-alt-char]')) {
    const characterName = img.dataset.i18nAltChar ?? ''
    const creator = img.dataset.i18nAltCreator ?? ''
    const dateLabel = img.dataset.i18nAltDate ?? ''
    const rawPart = img.dataset.i18nAltPart
    const partNumber = rawPart !== undefined && rawPart !== ''
      ? Number(rawPart)
      : null
    img.alt = buildCommissionImageAlt({
      characterName,
      creatorLabel: creator || messages.listing.anonymousCreator,
      dateLabel,
      partLabel: partNumber !== null && Number.isFinite(partNumber)
        ? messages.listing.formatPartLabel(partNumber)
        : null,
    })
  }
}

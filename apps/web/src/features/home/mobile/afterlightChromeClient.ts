import type { WebLocale } from '@config/locales'
import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import { normalizeWebLocale } from '@config/locales'
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import { readCommissionViewMode } from '@features/home/commission/viewModeState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import {
  canUseInPlaceLocaleSwitch,
  preloadHomeLocaleSwitch,
  switchHomeLocale,
} from '@features/home/i18n/localeSwitchTrigger'
import { COMMISSION_LIST_RETRY_EVENT, COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { createArchivedDirectoryFlipController } from '@features/home/motion/afterlightMotion'
import { mountFloatingButtonsAutoHide } from '@features/home/nav/hamburger/floatingButtonsAutoHide'
import {
  buildNavLocaleSwitchHref,
  buildNavViewSwitchHref,
  handleViewModeLinkClick,
} from '@features/home/nav/homeNavClick'
import { revealArchivedHomeNavTarget } from '@features/home/nav/homeNavTargetClient'
import {
  homeUiStore,
  setArchivedVisible,
  setHomeViewMode,
  toCommissionViewMode,
  toStoreViewMode,
} from '@features/home/store/homeUiStoreCore'
import {
  bypassHomeContentVisibility,
  isUnmodifiedPrimaryClick,
  scrollToHashTargetFromHrefWithoutHash,
} from '@lib/navigation/hashAnchor'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { openCommissionSearchPanel } from '@lib/navigation/jumpToCommissionSearch'
import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'
import { toggleAfterlightTheme } from './afterlightTheme'

type Cleanup = () => void

const ARCHIVED_DETAILS_ID = 'archived-sec'
const ARCHIVED_DIR_LIST_ID = 'dir-archived-list'
const CHROME_READY_DATASET_KEY = 'afterlightChromeReady'
const DIR_BOUND_DATASET_KEY = 'afterlightDirBound'

interface HomePreBootQueue {
  searchOpen?: {
    focusInput?: boolean
    focusCursor?: 'select' | 'end'
    toggle?: boolean
    triggerEl?: HTMLElement | null
  } | null
  archivedState?: 'open' | 'closed' | null
  archivedJump?: boolean
}

type WindowWithPreBoot = Window & {
  __homePreBootQueue?: HomePreBootQueue
}

function parseKnownSectionIds(doc: Document): ReadonlySet<string> | undefined {
  const host = doc.querySelector<HTMLElement>('[data-known-section-ids]')
  const raw = host?.dataset.knownSectionIds?.trim()
  if (!raw)
    return undefined
  const ids = raw.split(',').map(id => id.trim()).filter(Boolean)
  return ids.length > 0
    ? new Set(ids)
    : undefined
}

function scrollElementIntoViewInstant(el: HTMLElement): void {
  if (typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'auto', block: 'start' })
  }
}

function openAndScrollToArchivedDetails(doc: Document): void {
  bypassHomeContentVisibility(doc)
  const details = doc.getElementById(ARCHIVED_DETAILS_ID)
    ?? doc.querySelector<HTMLElement>('[data-archived-details="true"]')
  if (details instanceof HTMLDetailsElement) {
    details.open = true
  }
  if (details instanceof HTMLElement) {
    scrollElementIntoViewInstant(details)
    return
  }
  const archivedContainer = doc.querySelector<HTMLElement>('[data-archived-sections-container="true"]')
  if (archivedContainer) {
    scrollElementIntoViewInstant(archivedContainer)
  }
}

/**
 * Pure vanilla TS runtime controller for Afterlight navigation chrome:
 * - Corner triggers (`Index`, `Find`, `EN / 繁 / 日`, `◐` theme toggle, passive scroll auto-hide)
 * - Desktop 60px vertical book spine (`crystallize.cc`, `Characters`/`Chronology`, upright `147`)
 * - Borderless exhibition directory (`.dir-modes`, `.dir-names`, `Archived N` jump, `.lang-links`)
 *
 * Imports ONLY `homeUiStoreCore.ts` (zero React / `@commission-index/ui`) so Frame-0 chrome works
 * immediately without waking any React island at `scrollY === 0`.
 */
export function mountAfterlightChrome({
  win = window,
  doc = win.document,
}: {
  win?: Window
  doc?: Document
} = {}): Cleanup {
  const abortController = new AbortController()
  const knownSectionIds = parseKnownSectionIds(doc)

  doc.documentElement.dataset[CHROME_READY_DATASET_KEY] = 'true'
  doc.documentElement.dataset[DIR_BOUND_DATASET_KEY] = 'true'

  const initialArchivedToggle = doc.querySelector<HTMLButtonElement>('[data-toggle-archived-dir="true"]')
  let archivedDirExpanded = initialArchivedToggle?.getAttribute('aria-expanded') === 'true'
  const archivedDirFlip = createArchivedDirectoryFlipController({
    win,
    doc,
    listId: ARCHIVED_DIR_LIST_ID,
  })

  const cleanupCornerAutoHide = mountFloatingButtonsAutoHide({ win, doc })

  const syncChromeFromState = () => {
    const state = homeUiStore.getSnapshot()
    const activeViewMode: CommissionViewMode = toCommissionViewMode(state.viewMode)
    const activeLocale: WebLocale = normalizeWebLocale(state.locale)
    const activeQuery = state.searchQuery

    // 1. Sync active state & dynamic hrefs on all view-mode links (desktop spine + directory).
    const characterHref = buildNavViewSwitchHref({
      isHydrated: true,
      locale: activeLocale,
      targetViewMode: 'character',
      searchQuery: activeQuery,
      knownSectionIds,
      win,
    })
    const timelineHref = buildNavViewSwitchHref({
      isHydrated: true,
      locale: activeLocale,
      targetViewMode: 'timeline',
      searchQuery: activeQuery,
      knownSectionIds,
      win,
    })

    for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[data-view-mode]')) {
      const linkMode = link.dataset.viewMode === 'timeline'
        ? 'timeline'
        : 'character'
      const isCurrent = linkMode === activeViewMode
      if (isCurrent) {
        link.setAttribute('aria-current', 'page')
      }
      else {
        link.removeAttribute('aria-current')
      }
      if (link.closest('.desktop-corner-lang')) {
        link.style.color = isCurrent
          ? 'var(--ink)'
          : 'var(--mist)'
        link.style.fontWeight = isCurrent
          ? '500'
          : '400'
      }
      link.setAttribute('href', linkMode === 'timeline'
        ? timelineHref
        : characterHref)
    }

    // 2. Toggle character vs timeline directory name strips.
    const charNames = doc.querySelector<HTMLElement>('[data-directory-names="character"]')
    const timelineNames = doc.querySelector<HTMLElement>('[data-directory-names="timeline"]')
    if (charNames) {
      charNames.hidden = activeViewMode !== 'character'
    }
    if (timelineNames) {
      timelineNames.hidden = activeViewMode !== 'timeline'
    }

    // 3. Sync section availability during active search (and hide Archived directory disclosure when 0 archived matches).
    const filterSections = state.listHydrationStatus !== 'failed'
      && state.hasActiveSearch
      && state.visibleSectionIds !== null
    const activeCharSectionIds = new Set<string>()
    for (const link of doc.querySelectorAll<HTMLAnchorElement>('[data-directory-names="character"] a[data-dir-section-id]')) {
      const id = link.dataset.dirSectionId
      if (id)
        activeCharSectionIds.add(id)
    }

    const syncLinkDisabledState = (link: HTMLAnchorElement, sectionId: string) => {
      const disabled = filterSections && Boolean(sectionId) && !state.visibleSectionIds!.has(sectionId)
      if (disabled) {
        link.setAttribute('aria-disabled', 'true')
        link.tabIndex = -1
        link.style.opacity = '0.35'
        link.style.pointerEvents = 'none'
      }
      else {
        link.removeAttribute('aria-disabled')
        link.removeAttribute('tabindex')
        link.style.removeProperty('opacity')
        link.style.removeProperty('pointer-events')
      }
    }

    for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[data-dir-section-id]')) {
      syncLinkDisabledState(link, link.dataset.dirSectionId ?? '')
    }
    for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[data-archived-directory-char-link="true"]')) {
      syncLinkDisabledState(link, link.dataset.sectionId ?? '')
    }

    let hasArchivedMatch = true
    if (filterSections) {
      hasArchivedMatch = state.hiddenArchivedMatchedCount > 0
      if (!hasArchivedMatch) {
        for (const sectionId of state.visibleSectionIds!) {
          if (!activeCharSectionIds.has(sectionId)) {
            hasArchivedMatch = true
            break
          }
        }
      }
    }

    const archivedToggleBtn = doc.querySelector<HTMLButtonElement>('[data-toggle-archived-dir="true"]')
    const archivedDirList = doc.getElementById(ARCHIVED_DIR_LIST_ID)
    const hideArchivedDirectory = activeViewMode !== 'character' || !hasArchivedMatch
    if (archivedToggleBtn) {
      archivedToggleBtn.hidden = hideArchivedDirectory
      archivedToggleBtn.setAttribute('aria-expanded', archivedDirExpanded
        ? 'true'
        : 'false')
    }
    if (archivedDirList) {
      const shouldHideArchivedList = hideArchivedDirectory || !archivedDirExpanded
      if (shouldHideArchivedList !== archivedDirList.hidden) {
        archivedDirFlip.cancel()
        archivedDirList.hidden = shouldHideArchivedList
      }
    }

    // Backwards-compatible guard if a legacy jump link is rendered in isolation.
    const archivedJumpLink = doc.querySelector<HTMLAnchorElement>('a[data-open-archived-jump="true"]')
    if (archivedJumpLink) {
      archivedJumpLink.hidden = !hasArchivedMatch
    }

    // 4. Sync locale links (`aria-current="page"` + href preserving view/query/hash).
    for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[data-locale]')) {
      const targetLocale = normalizeWebLocale(link.dataset.locale)
      const isCurrent = targetLocale === activeLocale
      if (isCurrent) {
        link.setAttribute('aria-current', 'page')
      }
      else {
        link.removeAttribute('aria-current')
      }
      if (link.closest('.desktop-corner-lang')) {
        link.style.color = isCurrent
          ? 'var(--ink)'
          : 'var(--mist)'
        link.style.fontWeight = isCurrent
          ? '500'
          : '400'
      }
      const nextHref = buildNavLocaleSwitchHref({
        isHydrated: true,
        targetLocale,
        fallbackHref: link.getAttribute('href') ?? '/',
        viewMode: activeViewMode,
        searchQuery: activeQuery,
        knownSectionIds,
        win,
      })
      link.setAttribute('href', nextHref)
    }

    // 5. Patch localized chrome labels when client locale switch updates `localeMessages`.
    const messages = state.localeMessages
    if (messages) {
      const controls = messages.controls as Record<string, unknown>
      for (const el of doc.querySelectorAll<HTMLElement>('[data-i18n-control]')) {
        const key = el.dataset.i18nControl
        if (key && typeof controls[key] === 'string') {
          el.textContent = controls[key]
        }
      }
      for (const el of doc.querySelectorAll<HTMLElement>('[data-i18n-aria-control]')) {
        const key = el.dataset.i18nAriaControl
        if (key && typeof controls[key] === 'string') {
          el.setAttribute('aria-label', controls[key])
        }
      }
      for (const el of doc.querySelectorAll<HTMLElement>('[data-i18n-aria-locale-switcher="true"]')) {
        el.setAttribute('aria-label', messages.localeSwitcherLabel)
      }
    }
  }

  const revealArchivedAndScrollToHref = (href: string | null) => {
    bypassHomeContentVisibility(doc)
    const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
    const isListHydrated = listRoot?.dataset.commissionListHydrated === 'true'
    const archivedContainer = doc.querySelector<HTMLElement>('[data-archived-sections-container="true"]')
    const hasArchivedInDom = Boolean(archivedContainer && archivedContainer.children.length > 0)
    const needsExpand = !isArchivedCharactersVisible(doc) || !hasArchivedInDom

    const scrollTarget = () => {
      const details = doc.getElementById(ARCHIVED_DETAILS_ID)
        ?? doc.querySelector<HTMLElement>('[data-archived-details="true"]')
      if (details instanceof HTMLDetailsElement) {
        details.open = true
      }
      if (href && scrollToHashTargetFromHrefWithoutHash(href, doc)) {
        return
      }
      openAndScrollToArchivedDetails(doc)
    }

    if (!needsExpand) {
      scrollTarget()
      return
    }

    if (isListHydrated || !hasArchivedInDom) {
      revealArchivedHomeNavTarget({
        onVisible: () => {
          win.requestAnimationFrame(() => {
            if (!abortController.signal.aborted) {
              scrollTarget()
            }
          })
        },
        requestArchivedVisibility: (targetWin, visibility) => {
          setArchivedVisible(visibility === 'visible')
          if (listRoot && !isListHydrated && visibility === 'visible') {
            listRoot.dataset.archivedPendingExpand = 'true'
          }
          requestArchivedCharactersVisibility(targetWin, visibility)
          if (listRoot?.dataset.commissionListHydrated === 'failed' && visibility === 'visible') {
            targetWin.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
          }
        },
        win,
        signal: abortController.signal,
      })
      return
    }

    const panel = doc.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
    if (panel && archivedContainer) {
      archivedContainer.classList.remove('hidden')
      panel.querySelector('[data-archived-divider="true"]')?.classList.remove('hidden')
      panel.querySelector('[data-archived-sections-placeholder="true"]')?.classList.add('hidden')
      panel.dataset.archivedVisibility = 'visible'
    }
    setArchivedVisible(true)
    requestArchivedCharactersVisibility(win, 'visible')
    scrollTarget()
  }

  const handleArchivedJump = (event: MouseEvent) => {
    event.preventDefault()
    revealArchivedAndScrollToHref(null)
  }

  const onDocumentClick = (event: MouseEvent) => {
    const target = event.target instanceof Element
      ? event.target
      : null
    if (!target)
      return

    // 1. Theme toggle button (`◐`)
    const themeBtn = target.closest<HTMLButtonElement>('[data-theme-toggle="true"]')
    if (themeBtn) {
      toggleAfterlightTheme(win, doc)
      return
    }

    // 2. Index triggers (`Index` mobile corner / desktop spine `147`) -> open dialog WITHOUT input focus
    const indexTrigger = target.closest<HTMLElement>('[data-open-index="true"]')
    if (indexTrigger) {
      event.preventDefault()
      openCommissionSearchPanel({
        focusInput: false,
        toggle: false,
        triggerEl: indexTrigger,
      })
      return
    }

    // 3. Find triggers (`Find` mobile & desktop corner) -> open dialog WITH search input focus
    const findTrigger = target.closest<HTMLElement>('[data-open-find="true"]')
    if (findTrigger) {
      event.preventDefault()
      openCommissionSearchPanel({
        focusInput: true,
        focusCursor: 'select',
        toggle: false,
        triggerEl: findTrigger,
      })
      return
    }

    // 3b. In-place Archived directory disclosure button (`Archived N` -> pure GPU FLIP toggle, zero scroll/focus steal)
    const archivedDirToggle = target.closest<HTMLButtonElement>('[data-toggle-archived-dir="true"]')
    if (archivedDirToggle) {
      archivedDirExpanded = !archivedDirExpanded
      archivedDirToggle.setAttribute('aria-expanded', archivedDirExpanded
        ? 'true'
        : 'false')
      archivedDirFlip.toggle(archivedDirExpanded)
      return
    }

    // Below are link interceptors: ALWAYS bail on modified / non-primary clicks.
    if (!isUnmodifiedPrimaryClick(event))
      return

    // 4. Desktop spine top domain link (`crystallize.cc` -> `#top`)
    const topLink = target.closest<HTMLAnchorElement>('a[data-spine-top-link="true"]')
    if (topLink) {
      event.preventDefault()
      win.scrollTo({
        top: 0,
        behavior: prefersReducedMotion(win)
          ? 'auto'
          : 'smooth',
      })
      return
    }

    // 5. View-mode switch links (desktop spine + borderless directory)
    const viewLink = target.closest<HTMLAnchorElement>('a[data-view-mode]')
    if (viewLink) {
      const nextMode: CommissionViewMode = viewLink.dataset.viewMode === 'timeline'
        ? 'timeline'
        : 'character'
      const source = viewLink.dataset.sidebarViewModeToggle === 'true'
        ? 'sidebar'
        : 'inline-tabs'
      handleViewModeLinkClick({
        event,
        nextMode,
        source,
        knownSectionIds,
        win,
        doc,
        onSameMode: () => {
          setHomeViewMode(toStoreViewMode(nextMode))
        },
      })
      return
    }

    // 6. Locale switch links (desktop corner `EN / 繁 / 日` + directory `EN  繁體中文  日本語`)
    const localeLink = target.closest<HTMLAnchorElement>('a[data-locale]')
    if (localeLink) {
      const targetLocale = normalizeWebLocale(localeLink.dataset.locale)
      const currentLocale = normalizeWebLocale(homeUiStore.getSnapshot().locale)
      if (targetLocale === currentLocale) {
        event.preventDefault()
        return
      }
      if (!canUseInPlaceLocaleSwitch(doc)) {
        return
      }
      event.preventDefault()
      void switchHomeLocale(targetLocale, { win, doc })
      return
    }

    // 7. In-place Archived directory character link -> lazy-expand archived sections & land directly on `#<sectionId>`
    const archivedCharLink = target.closest<HTMLAnchorElement>('a[data-archived-directory-char-link="true"]')
    if (archivedCharLink) {
      if (archivedCharLink.getAttribute('aria-disabled') === 'true') {
        event.preventDefault()
        return
      }
      event.preventDefault()
      revealArchivedAndScrollToHref(archivedCharLink.getAttribute('href'))
      return
    }

    // 7b. Legacy Archived N directory jump link (backwards compatibility)
    const archivedJumpLink = target.closest<HTMLAnchorElement>('a[data-open-archived-jump="true"]')
    if (archivedJumpLink) {
      handleArchivedJump(event)
      return
    }

    // 8. Directory character / timeline year section jump links
    const dirSectionLink = target.closest<HTMLAnchorElement>('a[data-dir-section-id]')
    if (dirSectionLink) {
      if (dirSectionLink.getAttribute('aria-disabled') === 'true') {
        event.preventDefault()
        return
      }
      bypassHomeContentVisibility(doc)
      if (readCommissionViewMode(win) === 'timeline') {
        event.preventDefault()
        scrollToHashTargetFromHrefWithoutHash(dirSectionLink.getAttribute('href'), doc)
      }
    }
  }

  const onWarmLocale = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('a[data-locale]')) {
      preloadHomeLocaleSwitch()
    }
  }

  const onLocationOrModeSync = () => {
    setHomeViewMode(toStoreViewMode(readCommissionViewMode(win)))
    syncChromeFromState()
  }

  const unsubStore = homeUiStore.subscribe(syncChromeFromState)
  const unsubNav = getHomeNavigationTransaction().subscribe(syncChromeFromState)

  doc.addEventListener('click', onDocumentClick)
  doc.addEventListener('pointerover', onWarmLocale, { capture: true, passive: true })
  doc.addEventListener('focusin', onWarmLocale, true)
  win.addEventListener('hashchange', syncChromeFromState)
  win.addEventListener('popstate', onLocationOrModeSync)
  win.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncChromeFromState)
  win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, syncChromeFromState)

  // Initial sync after mount + replay any early-<body> pre-boot Archived directory jump.
  syncChromeFromState()
  const preBoot = (win as WindowWithPreBoot).__homePreBootQueue
  if (preBoot?.archivedJump && preBoot.archivedState !== 'closed') {
    preBoot.archivedJump = false
    if (isArchivedCharactersVisible(doc)) {
      openAndScrollToArchivedDetails(doc)
    }
    else {
      revealArchivedHomeNavTarget({
        onVisible: () => {
          win.requestAnimationFrame(() => {
            if (!abortController.signal.aborted) {
              openAndScrollToArchivedDetails(doc)
            }
          })
        },
        requestArchivedVisibility: (targetWin, visibility) => {
          setArchivedVisible(visibility === 'visible')
          requestArchivedCharactersVisibility(targetWin, visibility)
        },
        win,
        signal: abortController.signal,
      })
    }
  }

  return () => {
    abortController.abort()
    archivedDirFlip.cancel()
    cleanupCornerAutoHide()
    unsubStore()
    unsubNav()
    doc.removeEventListener('click', onDocumentClick)
    doc.removeEventListener('pointerover', onWarmLocale, true)
    doc.removeEventListener('focusin', onWarmLocale, true)
    win.removeEventListener('hashchange', syncChromeFromState)
    win.removeEventListener('popstate', onLocationOrModeSync)
    win.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncChromeFromState)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, syncChromeFromState)
    delete doc.documentElement.dataset[CHROME_READY_DATASET_KEY]
    delete doc.documentElement.dataset[DIR_BOUND_DATASET_KEY]
  }
}

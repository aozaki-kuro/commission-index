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
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_RETRY_EVENT,
  COMMISSION_LIST_ROOT_ID,
} from '@features/home/listing/listingConstants'
import { persistOpeningPlateSlotForNavigation } from '@features/home/listing/openingPlateSlot'
import {
  createArchivedDirectoryFlipController,
  createIndexArchivedFlipController,
} from '@features/home/motion/afterlightMotion'
import { mountFloatingButtonsAutoHide } from '@features/home/nav/hamburger/floatingButtonsAutoHide'
import {
  buildNavLocaleSwitchHref,
  buildNavViewSwitchHref,
  handleViewModeLinkClick,
} from '@features/home/nav/homeNavClick'
import { revealArchivedHomeNavTarget } from '@features/home/nav/homeNavTargetClient'
import {
  attachDialogLightDismissFallback,
  canTransitionDisplay,
  closeDialogAnimated,
  restoreFocusToOpener,
  supportsTopLayerExit,
} from '@features/home/search/paperDialogTransition'
import {
  clearSearchProjection,
  homeUiStore,
  setArchivedVisible,
  setHomeViewMode,
  setMobileMenuOpen,
  setSearchQuery,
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
const INDEX_DIALOG_ID = 'index-dialog'
const INDEX_ARCHIVED_ANNEX_ID = 'index-archived-annex'
const INDEX_ARCHIVED_LIST_ID = 'index-archived-list'
const CHROME_READY_DATASET_KEY = 'afterlightChromeReady'
const DIR_BOUND_DATASET_KEY = 'afterlightDirBound'

interface HomePreBootQueue {
  indexOpen?: {
    triggerEl?: HTMLElement | null
    openedByPointer?: boolean
  } | null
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

function isFocusableVisible(el: HTMLElement | null, win: Window): el is HTMLElement {
  if (!el || !el.isConnected)
    return false
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true')
    return false
  const style = win.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden')
    return false
  return true
}

function formatIndexFilterCount(
  count: number,
  countEl: HTMLElement,
  messages: ReturnType<typeof homeUiStore.getSnapshot>['localeMessages'],
): string {
  if (messages) {
    return messages.listing.formatWorkCount(count)
  }
  const template = count === 1
    ? countEl.dataset.templateOne
    : countEl.dataset.templateOther
  if (template && template.includes('{n}')) {
    return template.replace('{n}', String(count))
  }
  return String(count)
}

function resolveCurrentSectionId(doc: Document, win: Window, viewMode: CommissionViewMode): string | null {
  const activePanel = doc.querySelector<HTMLElement>('[data-commission-view-panel][data-commission-view-active="true"]')
    ?? doc.querySelector<HTMLElement>(`[data-commission-view-panel="${viewMode}"]`)
  if (!activePanel)
    return null

  const threshold = Math.max(120, Math.round((win.innerHeight || 800) * 0.35))
  const sections = activePanel.querySelectorAll<HTMLElement>('section[id]')
  let currentId: string | null = null
  for (const section of sections) {
    if (section.classList.contains('hidden'))
      continue
    const archivedContainer = section.closest<HTMLElement>('[data-archived-sections-container="true"]')
    if (archivedContainer?.classList.contains('hidden'))
      continue
    const rect = section.getBoundingClientRect()
    if (rect.height <= 0 && rect.top === 0 && rect.bottom === 0)
      continue
    if (rect.top <= threshold) {
      currentId = section.id
    }
    else {
      break
    }
  }
  return currentId
}

/**
 * Pure vanilla TS runtime controller for Afterlight navigation chrome:
 * - Corner triggers (`Index` hidden while `#directory` is on-screen, `Find 31` filter count, `EN / 繁 / 日`, `◐` theme toggle, passive scroll auto-hide)
 * - Desktop 60px vertical book spine (`crystallize.cc`, `Characters`/`Chronology`, upright `147`)
 * - Pure SSR `Index` sheet (`#index-dialog` — chapter jump, view/locale switch, zero React hydration)
 * - Borderless exhibition directory (`.dir-modes`, `.dir-names`, `Archived N` disclosure, `.lang-links`)
 *
 * Imports ONLY `homeUiStoreCore.ts` (zero React / `@commission-index/ui` / `homeLocale.ts`) so
 * Frame-0 chrome and `Index` work immediately without waking any React island.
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
  let lastObservedSearchQuery = homeUiStore.getSnapshot().searchQuery.trim()
  const archivedDirFlip = createArchivedDirectoryFlipController({
    win,
    doc,
    listId: ARCHIVED_DIR_LIST_ID,
  })
  const initialIndexArchivedToggle = doc.querySelector<HTMLButtonElement>('[data-toggle-index-archived="true"]')
  let indexArchivedExpanded = initialIndexArchivedToggle?.getAttribute('aria-expanded') === 'true'
  const indexArchivedFlip = createIndexArchivedFlipController({
    win,
    doc,
    dialogId: INDEX_DIALOG_ID,
    listId: INDEX_ARCHIVED_LIST_ID,
  })

  const indexDialog = doc.getElementById(INDEX_DIALOG_ID) as HTMLDialogElement | null
  let lastIndexOpener: HTMLElement | null = null
  let restoreFocusOnIndexClose = true
  let indexOpenedByPointer = false
  let lastInputModality: 'pointer' | 'keyboard' = 'keyboard'

  const onTrackPointerModality = () => {
    lastInputModality = 'pointer'
  }
  const onTrackKeyboardModality = (event: KeyboardEvent) => {
    if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta')
      return
    lastInputModality = 'keyboard'
  }
  doc.addEventListener('pointerdown', onTrackPointerModality, { capture: true, passive: true })
  doc.addEventListener('keydown', onTrackKeyboardModality, true)

  const cleanupCornerAutoHide = mountFloatingButtonsAutoHide({ win, doc })

  const syncIndexCurrentSection = (activeViewMode: CommissionViewMode) => {
    if (!indexDialog)
      return
    const currentId = resolveCurrentSectionId(doc, win, activeViewMode)
    let currentIsArchived = false
    for (const link of indexDialog.querySelectorAll<HTMLAnchorElement>('a.index-section-link')) {
      const sectionId = link.dataset.indexSectionId ?? link.dataset.sectionId ?? ''
      const isCurrent = Boolean(currentId && sectionId === currentId)
      if (isCurrent) {
        link.setAttribute('aria-current', 'location')
        if (link.dataset.archivedDirectoryCharLink === 'true') {
          currentIsArchived = true
        }
      }
      else {
        link.removeAttribute('aria-current')
      }
    }
    const indexArchivedToggleBtn = indexDialog.querySelector<HTMLButtonElement>('[data-toggle-index-archived="true"]')
    if (indexArchivedToggleBtn) {
      if (currentIsArchived && activeViewMode === 'character') {
        indexArchivedToggleBtn.dataset.containsCurrent = 'true'
      }
      else {
        delete indexArchivedToggleBtn.dataset.containsCurrent
      }
    }
  }

  const syncChromeFromState = () => {
    const state = homeUiStore.getSnapshot()
    const activeViewMode: CommissionViewMode = toCommissionViewMode(state.viewMode)
    const activeLocale: WebLocale = normalizeWebLocale(state.locale)
    const activeQuery = state.searchQuery

    // 1. Sync active state & dynamic hrefs on all view-mode links (desktop spine + directory + Index sheet).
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

    // 2. Toggle character vs timeline directory name strips across BOTH inline #directory and #index-dialog.
    // Inline strips inside `.dir-names-stage` use `data-dir-strip-inactive` + `aria-hidden` + `inert`
    // (avoiding HTML `[hidden]`, which Tailwind Preflight forces to `display: none !important`) so
    // the taller strip always sizes the shared 1x1 grid stage; `#index-dialog` keeps native `hidden`.
    const setStripHidden = (el: HTMLElement, isHidden: boolean) => {
      if (el.closest('.dir-names-stage')) {
        el.hidden = false
        if (isHidden) {
          el.dataset.dirStripInactive = 'true'
          el.setAttribute('aria-hidden', 'true')
        }
        else {
          delete el.dataset.dirStripInactive
          el.removeAttribute('aria-hidden')
        }
      }
      else {
        el.hidden = isHidden
      }
      el.inert = isHidden
      if (isHidden) {
        el.setAttribute('inert', '')
      }
      else {
        el.removeAttribute('inert')
      }
    }
    for (const el of doc.querySelectorAll<HTMLElement>('[data-directory-names="character"]')) {
      setStripHidden(el, activeViewMode !== 'character')
    }
    for (const el of doc.querySelectorAll<HTMLElement>('[data-directory-names="timeline"]')) {
      setStripHidden(el, activeViewMode !== 'timeline')
    }

    // 3. Sync active filter feedback on `#corner-find` (`Find 13`) and inside `#index-dialog`
    // using the exact visible matched count (excluding hidden archived matches, matching `#filter-count`).
    const hasFilterCount = state.listHydrationStatus !== 'failed'
      && state.hasActiveSearch
      && Boolean(activeQuery.trim())
      && state.matchedPublicIds !== null
    const matchedCount = hasFilterCount
      ? Math.max(0, state.matchedPublicIds!.size - state.hiddenArchivedMatchedCount)
      : null

    const cornerFindCount = doc.getElementById('corner-find-count')
    if (cornerFindCount) {
      if (matchedCount !== null) {
        cornerFindCount.textContent = String(matchedCount)
        cornerFindCount.hidden = false
      }
      else {
        cornerFindCount.hidden = true
        if (!canTransitionDisplay(win, doc) || prefersReducedMotion(win)) {
          cornerFindCount.textContent = ''
        }
      }
    }

    const indexFilterStrip = doc.getElementById('index-sheet-filter')
    const indexFilterQuery = doc.getElementById('index-sheet-filter-q')
    const indexFilterCount = doc.getElementById('index-sheet-filter-count')
    const showIndexFilter = state.listHydrationStatus !== 'failed' && Boolean(activeQuery.trim())
    if (indexFilterStrip) {
      indexFilterStrip.hidden = !showIndexFilter
    }
    if (indexFilterQuery) {
      indexFilterQuery.textContent = showIndexFilter
        ? activeQuery.trim()
        : ''
    }
    if (indexFilterCount) {
      indexFilterCount.textContent = matchedCount !== null
        ? formatIndexFilterCount(matchedCount, indexFilterCount, state.localeMessages)
        : ''
    }

    // 4. Sync section availability during active search (and hide Archived disclosure when 0 archived matches).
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

    const isTimelineView = activeViewMode !== 'character'
    const disableArchivedDirectory = !isTimelineView && !hasArchivedMatch

    // Collapse the inline directory archived drawer synchronously on search-query transitions
    // (within the user's input event) so later async search-projection updates never collapse
    // it past the 500ms `hadRecentInput` CLS window.
    const trimmedQuery = activeQuery.trim()
    if (trimmedQuery !== lastObservedSearchQuery) {
      lastObservedSearchQuery = trimmedQuery
      if (trimmedQuery.length > 0 && archivedDirExpanded) {
        archivedDirExpanded = false
      }
    }

    const syncArchivedToggleState = (btn: HTMLButtonElement | null, expanded: boolean) => {
      if (!btn)
        return
      // Keep `#dir-names-character`'s inline Archived toggle participating in its hidden grid flow
      // so `.dir-names-stage` preserves identical reserved height across view switches; the parent
      // `[data-directory-names="character"]` already carries `hidden` + `inert`.
      if (!btn.closest('[data-directory-names="character"]')) {
        btn.hidden = isTimelineView
      }
      if (disableArchivedDirectory) {
        btn.disabled = true
        btn.setAttribute('aria-disabled', 'true')
        btn.setAttribute('aria-expanded', 'false')
        btn.style.opacity = '0.35'
        btn.style.pointerEvents = 'none'
      }
      else {
        btn.disabled = false
        btn.removeAttribute('aria-disabled')
        btn.setAttribute('aria-expanded', expanded
          ? 'true'
          : 'false')
        btn.style.removeProperty('opacity')
        btn.style.removeProperty('pointer-events')
      }
    }

    const archivedToggleBtn = doc.querySelector<HTMLButtonElement>('[data-toggle-archived-dir="true"]')
    const archivedDirList = doc.getElementById(ARCHIVED_DIR_LIST_ID)
    syncArchivedToggleState(archivedToggleBtn, archivedDirExpanded)
    if (archivedDirList) {
      const shouldHideArchivedList = isTimelineView || disableArchivedDirectory || !archivedDirExpanded
      if (shouldHideArchivedList !== archivedDirList.hidden) {
        archivedDirFlip.cancel()
        archivedDirList.hidden = shouldHideArchivedList
      }
    }

    const indexArchivedAnnex = doc.getElementById(INDEX_ARCHIVED_ANNEX_ID)
    const indexArchivedToggleBtn = doc.querySelector<HTMLButtonElement>('[data-toggle-index-archived="true"]')
    const indexArchivedList = doc.getElementById(INDEX_ARCHIVED_LIST_ID)
    if (indexArchivedAnnex) {
      indexArchivedAnnex.hidden = isTimelineView
    }
    syncArchivedToggleState(indexArchivedToggleBtn, indexArchivedExpanded)
    if (indexArchivedList) {
      const shouldHideIndexArchivedList = isTimelineView || disableArchivedDirectory || !indexArchivedExpanded
      if (shouldHideIndexArchivedList !== indexArchivedList.hidden) {
        indexArchivedFlip.cancel()
        indexArchivedList.hidden = shouldHideIndexArchivedList
      }
    }

    // Backwards-compatible guard if a legacy jump link is rendered in isolation.
    const archivedJumpLink = doc.querySelector<HTMLAnchorElement>('a[data-open-archived-jump="true"]')
    if (archivedJumpLink) {
      archivedJumpLink.hidden = !hasArchivedMatch
    }

    // 5. Sync locale links (`aria-current="page"` + href preserving view/query/hash).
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

    // 6. Patch localized chrome labels when client locale switch updates `localeMessages`.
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

  const cancelIndexArchivedFlipAndSync = () => {
    indexArchivedFlip.cancel()
    if (!indexArchivedExpanded) {
      const indexArchivedList = doc.getElementById(INDEX_ARCHIVED_LIST_ID)
      if (indexArchivedList && !indexArchivedList.hidden) {
        indexArchivedList.hidden = true
      }
    }
  }

  const closeIndexDialog = (options: { restoreFocus?: boolean, immediate?: boolean } = {}) => {
    cancelIndexArchivedFlipAndSync()
    restoreFocusOnIndexClose = options.restoreFocus !== false
    if (!indexDialog || !indexDialog.open) {
      setMobileMenuOpen(false)
      return
    }
    if (options.immediate) {
      indexDialog.removeAttribute('data-closing')
      if (typeof indexDialog.close === 'function') {
        indexDialog.close()
      }
      else {
        indexDialog.removeAttribute('open')
        indexDialog.dispatchEvent(new Event('close'))
      }
      return
    }
    void closeDialogAnimated(indexDialog, { win, doc })
  }

  const openIndexDialog = (triggerEl: HTMLElement | null, openedByPointer = false) => {
    if (!indexDialog) {
      // Defensive fallback if an isolated test mounts chrome without `#index-dialog`.
      openCommissionSearchPanel({
        focusInput: false,
        toggle: false,
        triggerEl,
      })
      return
    }

    // Never stack `#index-dialog` over an open `#find-dialog` (e.g. reverse pre-boot replay).
    const openFindDialog = doc.getElementById('find-dialog')
    if (openFindDialog instanceof HTMLDialogElement && openFindDialog.open) {
      openFindDialog.removeAttribute('data-closing')
      if (typeof openFindDialog.close === 'function') {
        openFindDialog.close()
      }
      else {
        openFindDialog.removeAttribute('open')
        openFindDialog.dispatchEvent(new Event('close'))
      }
    }

    const activeEl = doc.activeElement
    const resolvedOpener = triggerEl && !indexDialog.contains(triggerEl)
      ? triggerEl
      : (activeEl instanceof HTMLElement && !indexDialog.contains(activeEl)
          ? activeEl
          : null)
    if (resolvedOpener) {
      lastIndexOpener = resolvedOpener
    }
    indexOpenedByPointer = openedByPointer
    restoreFocusOnIndexClose = true
    indexArchivedExpanded = false
    indexArchivedFlip.cancel()

    const activeViewMode = toCommissionViewMode(homeUiStore.getSnapshot().viewMode)
    syncIndexCurrentSection(activeViewMode)
    syncChromeFromState()

    indexDialog.removeAttribute('data-closing')
    delete indexDialog.dataset.suppressFocusRestore
    if (openedByPointer) {
      // Suppress browser `autofocus` / programmatic `:focus-visible` outline during `showModal()`
      // on pointer taps while keeping keyboard-opened dialog focus rings visible.
      indexDialog.setAttribute('data-pointer-focus', 'true')
    }
    else {
      indexDialog.removeAttribute('data-pointer-focus')
    }
    if (!indexDialog.open) {
      indexDialog.dataset.opening = 'true'
      try {
        if (typeof indexDialog.showModal === 'function') {
          indexDialog.showModal()
        }
        else {
          indexDialog.setAttribute('open', '')
        }
      }
      finally {
        delete indexDialog.dataset.opening
      }
    }
    setMobileMenuOpen(true)
    restoreFocusToOpener(indexDialog, { suppressFocusRing: openedByPointer, doc })
  }

  const onIndexDialogClose = () => {
    if (indexDialog?.open)
      return
    cancelIndexArchivedFlipAndSync()
    setMobileMenuOpen(false)
    if (indexDialog?.dataset.suppressFocusRestore === 'true') {
      delete indexDialog.dataset.suppressFocusRestore
      restoreFocusOnIndexClose = false
    }
    const shouldRestore = restoreFocusOnIndexClose
    restoreFocusOnIndexClose = true
    const opener = lastIndexOpener
    lastIndexOpener = null
    const suppressFocusRing = indexOpenedByPointer && lastInputModality === 'pointer'
    indexOpenedByPointer = false
    if (shouldRestore && isFocusableVisible(opener, win)) {
      restoreFocusToOpener(opener, { suppressFocusRing, doc })
    }
  }

  const onIndexDialogKeyDown = (event: KeyboardEvent) => {
    if (!indexDialog?.open || event.defaultPrevented || event.isComposing || event.keyCode === 229)
      return
    const isModK = (event.metaKey || event.ctrlKey)
      && !event.altKey
      && !event.shiftKey
      && event.key.toLowerCase() === 'k'
    const isSlash = event.key === '/'
      && !event.metaKey
      && !event.ctrlKey
      && !event.altKey
    if (!isModK && !isSlash)
      return
    event.preventDefault()
    event.stopPropagation()
    const handoffOpener = lastIndexOpener
    closeIndexDialog({ restoreFocus: false, immediate: true })
    openCommissionSearchPanel({
      focusInput: true,
      focusCursor: 'select',
      toggle: false,
      openedByPointer: false,
      triggerEl: handoffOpener,
    })
  }

  let postCommitSyncRafId: number | null = null
  const schedulePostCommitIndexSync = () => {
    if (!indexDialog?.open)
      return
    if (postCommitSyncRafId !== null) {
      win.cancelAnimationFrame(postCommitSyncRafId)
    }
    // Wait one animation frame after list commit so view-switch scroll restoration finishes first.
    postCommitSyncRafId = win.requestAnimationFrame(() => {
      postCommitSyncRafId = null
      if (!indexDialog.open)
        return
      syncIndexCurrentSection(toCommissionViewMode(homeUiStore.getSnapshot().viewMode))
      syncChromeFromState()
    })
  }

  const onIndexDialogCancel = (event: Event) => {
    cancelIndexArchivedFlipAndSync()
    restoreFocusOnIndexClose = true
    if (!indexDialog)
      return
    if (!supportsTopLayerExit(win, doc) && event.cancelable) {
      event.preventDefault()
      void closeDialogAnimated(indexDialog, { win, doc })
    }
  }

  const detachIndexLightDismiss = indexDialog
    ? attachDialogLightDismissFallback(indexDialog, {
        onDismiss: () => closeIndexDialog({ restoreFocus: true }),
      })
    : () => {}

  indexDialog?.addEventListener('close', onIndexDialogClose)
  indexDialog?.addEventListener('cancel', onIndexDialogCancel)
  indexDialog?.addEventListener('keydown', onIndexDialogKeyDown)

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

    // 2. Index triggers (`Index` mobile corner / desktop spine `147`) -> open pure SSR `#index-dialog`
    const indexTrigger = target.closest<HTMLElement>('[data-open-index="true"]')
    if (indexTrigger) {
      event.preventDefault()
      openIndexDialog(indexTrigger, event.detail > 0 || lastInputModality === 'pointer')
      return
    }

    // 2b. Close button inside `#index-dialog`
    const closeIndexBtn = target.closest<HTMLElement>('[data-close-index="true"]')
    if (closeIndexBtn) {
      event.preventDefault()
      closeIndexDialog({ restoreFocus: true })
      return
    }

    // 2c. Switch from `#index-dialog` to `#find-dialog` (desktop `Find` action or active query edit)
    const indexToFindBtn = target.closest<HTMLElement>('[data-index-to-find="true"], [data-index-edit-find="true"]')
    if (indexToFindBtn) {
      event.preventDefault()
      const handoffOpener = lastIndexOpener
      const handoffPointer = indexOpenedByPointer && (event.detail > 0 || lastInputModality === 'pointer')
      closeIndexDialog({ restoreFocus: false, immediate: true })
      openCommissionSearchPanel({
        focusInput: true,
        focusCursor: 'select',
        toggle: false,
        openedByPointer: handoffPointer,
        triggerEl: handoffOpener,
      })
      return
    }

    // 2d. Clear active search query directly inside `#index-dialog`
    const indexClearSearchBtn = target.closest<HTMLElement>('[data-index-clear-search="true"]')
    if (indexClearSearchBtn) {
      event.preventDefault()
      const focusWasOnClear = doc.activeElement === indexClearSearchBtn
      setSearchQuery('')
      clearSearchProjection()
      getHomeNavigationTransaction().clearSearchQuery()
      schedulePostCommitIndexSync()
      if (indexDialog?.open && (focusWasOnClear || doc.activeElement === doc.body)) {
        const fallbackFocusTarget = doc.getElementById('close-index-btn') ?? indexDialog
        fallbackFocusTarget.focus({ preventScroll: true })
      }
      return
    }

    // 3. Find triggers (`Find` mobile & desktop corner) -> open Find dialog WITH search input focus
    const findTrigger = target.closest<HTMLElement>('[data-open-find="true"]')
    if (findTrigger) {
      event.preventDefault()
      openCommissionSearchPanel({
        focusInput: true,
        focusCursor: 'select',
        toggle: false,
        openedByPointer: event.detail > 0 || lastInputModality === 'pointer',
        triggerEl: findTrigger,
      })
      return
    }

    // 3b. In-place Archived directory disclosure button (`#directory` -> pure GPU FLIP toggle, zero scroll/focus steal)
    const archivedDirToggle = target.closest<HTMLButtonElement>('[data-toggle-archived-dir="true"]')
    if (archivedDirToggle) {
      archivedDirExpanded = !archivedDirExpanded
      archivedDirToggle.setAttribute('aria-expanded', archivedDirExpanded
        ? 'true'
        : 'false')
      archivedDirFlip.toggle(archivedDirExpanded)
      return
    }

    // 3c. In-place Archived disclosure button inside `#index-dialog` (pure GPU counter-translated curtain + FLIP)
    const indexArchivedToggle = target.closest<HTMLButtonElement>('[data-toggle-index-archived="true"]')
    if (indexArchivedToggle) {
      indexArchivedExpanded = !indexArchivedExpanded
      indexArchivedToggle.setAttribute('aria-expanded', indexArchivedExpanded
        ? 'true'
        : 'false')
      indexArchivedFlip.toggle(indexArchivedExpanded)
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

    // 5. View-mode switch links (desktop spine + borderless directory + Index sheet)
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
        onSwitched: () => {
          if (indexDialog?.open) {
            schedulePostCommitIndexSync()
          }
        },
      })
      return
    }

    // 6. Locale switch links (desktop corner `EN / 繁 / 日` + directory + Index sheet)
    const localeLink = target.closest<HTMLAnchorElement>('a[data-locale]')
    if (localeLink) {
      const targetLocale = normalizeWebLocale(localeLink.dataset.locale)
      const currentLocale = normalizeWebLocale(homeUiStore.getSnapshot().locale)
      if (targetLocale === currentLocale) {
        event.preventDefault()
        return
      }
      if (!canUseInPlaceLocaleSwitch(doc)) {
        persistOpeningPlateSlotForNavigation(doc, win)
        return
      }
      event.preventDefault()
      void switchHomeLocale(targetLocale, { win, doc })
      return
    }

    // 7. In-place Archived directory character link (both `#directory` and `#index-dialog`)
    const archivedCharLink = target.closest<HTMLAnchorElement>('a[data-archived-directory-char-link="true"]')
    if (archivedCharLink) {
      if (archivedCharLink.getAttribute('aria-disabled') === 'true') {
        event.preventDefault()
        return
      }
      event.preventDefault()
      if (indexDialog?.open && indexDialog.contains(archivedCharLink)) {
        closeIndexDialog({ restoreFocus: false, immediate: true })
      }
      revealArchivedAndScrollToHref(archivedCharLink.getAttribute('href'))
      return
    }

    // 7b. Legacy Archived N directory jump link (backwards compatibility)
    const archivedJumpLink = target.closest<HTMLAnchorElement>('a[data-open-archived-jump="true"]')
    if (archivedJumpLink) {
      handleArchivedJump(event)
      return
    }

    // 7c. Colophon About link inside `#index-dialog`
    const indexColophonLink = target.closest<HTMLAnchorElement>('a[data-index-colophon-link="true"]')
    if (indexColophonLink) {
      event.preventDefault()
      closeIndexDialog({ restoreFocus: false, immediate: true })
      bypassHomeContentVisibility(doc)
      scrollToHashTargetFromHrefWithoutHash(indexColophonLink.getAttribute('href'), doc)
      return
    }

    // 8. Chapter / timeline year jump links inside `#index-dialog`
    const indexSectionLink = target.closest<HTMLAnchorElement>('a[data-index-section-id]')
    if (indexSectionLink) {
      if (indexSectionLink.getAttribute('aria-disabled') === 'true') {
        event.preventDefault()
        return
      }
      event.preventDefault()
      const href = indexSectionLink.getAttribute('href')
      closeIndexDialog({ restoreFocus: false, immediate: true })
      bypassHomeContentVisibility(doc)
      if (readCommissionViewMode(win) === 'timeline') {
        scrollToHashTargetFromHrefWithoutHash(href, doc)
      }
      else if (href && href.startsWith('#')) {
        if (win.location.hash === href) {
          scrollToHashTargetFromHrefWithoutHash(href, doc)
        }
        else {
          win.location.hash = href
        }
      }
      return
    }

    // 9. Inline directory character / timeline year section jump links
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
  win.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, schedulePostCommitIndexSync)
  win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, syncChromeFromState)

  // Initial sync after mount + replay any early-<body> pre-boot Index open or Archived jump.
  syncChromeFromState()
  const preBoot = (win as WindowWithPreBoot).__homePreBootQueue
  if (preBoot?.indexOpen) {
    const queuedIndex = preBoot.indexOpen
    preBoot.indexOpen = null
    openIndexDialog(queuedIndex.triggerEl ?? null, Boolean(queuedIndex.openedByPointer))
  }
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
    indexArchivedFlip.cancel()
    if (postCommitSyncRafId !== null) {
      win.cancelAnimationFrame(postCommitSyncRafId)
      postCommitSyncRafId = null
    }
    cleanupCornerAutoHide()
    detachIndexLightDismiss()
    indexDialog?.removeEventListener('close', onIndexDialogClose)
    indexDialog?.removeEventListener('cancel', onIndexDialogCancel)
    indexDialog?.removeEventListener('keydown', onIndexDialogKeyDown)
    unsubStore()
    unsubNav()
    doc.removeEventListener('pointerdown', onTrackPointerModality, true)
    doc.removeEventListener('keydown', onTrackKeyboardModality, true)
    doc.removeEventListener('click', onDocumentClick)
    doc.removeEventListener('pointerover', onWarmLocale, true)
    doc.removeEventListener('focusin', onWarmLocale, true)
    win.removeEventListener('hashchange', syncChromeFromState)
    win.removeEventListener('popstate', onLocationOrModeSync)
    win.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, syncChromeFromState)
    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, schedulePostCommitIndexSync)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, syncChromeFromState)
    delete doc.documentElement.dataset[CHROME_READY_DATASET_KEY]
    delete doc.documentElement.dataset[DIR_BOUND_DATASET_KEY]
  }
}

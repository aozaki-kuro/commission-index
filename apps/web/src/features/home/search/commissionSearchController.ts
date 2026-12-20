import type { SearchSuggestionAliasGroup } from '@features/home/search/commissionSearchIndex'
import type { SearchQuerySource } from '@features/home/search/commissionSearchModel'
import type { PanelLoadedState } from '@features/home/search/commissionSearchPanelState'
import type { CommissionViewMode } from '@features/home/search/commissionViewMode'
import type { OpenCommissionSearchPanelDetail } from '@lib/navigation/jumpToCommissionSearch'
import {
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import { resolveHomeSearchControls } from '@features/home/i18n/homeSearchControls'
import { mountBrowsePopoverClose } from '@features/home/search/browsePopoverClose'
import { KEYWORD_CHIP_SURFACE_CLASS, LOAD_ARCHIVED_COMMAND_VALUE } from '@features/home/search/commissionSearchConstants'
import {
  buildPopularKeywordPoolFromEntries,
  buildSearchEntriesFromDom,
  collapseAliasKeywordVariants,
  ensureHomeSearchEntriesPromise,
  getCachedHomeSearchEntries,
  getPopularKeywordBatch,
  MAX_VISIBLE_POPULAR_KEYWORDS,
} from '@features/home/search/commissionSearchDeferred'
import { createDomSyncRefs, syncDom } from '@features/home/search/commissionSearchDomSync'
import { getDropdownItemCount, renderDropdown } from '@features/home/search/commissionSearchDropdownRenderer'
import { computeFeaturedKeywordChips } from '@features/home/search/commissionSearchIndex'
import { createListboxController } from '@features/home/search/commissionSearchKeyboard'
import {
  computeSearchModel,
  dispatchSearchQueryLocationChange,
  getUrlQuerySnapshot,
  markAutoShowArchivedDone,
  resetModelState,
  setFuseHydrationCallback,
  subscribeToUrlQuerySnapshot,
} from '@features/home/search/commissionSearchModel'
import { readPanelLoadedState, subscribePanelState } from '@features/home/search/commissionSearchPanelState'
import { createSuggestionPanelController } from '@features/home/search/commissionSearchSuggestions'
import { readViewMode, subscribeViewMode } from '@features/home/search/commissionViewMode'
import { createSearchBarTransition } from '@features/home/search/searchBarTransition'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import {
  jumpToCommissionSearch,
  OPEN_COMMISSION_SEARCH_PANEL_EVENT,
} from '@lib/navigation/jumpToCommissionSearch'
import {
  applySuggestionToQuery,
  normalizeQuery,
  normalizeQuotedTokenBoundary,
} from '@lib/search/index'

// ==================== Helpers ====================

const DESKTOP_PANEL_QUERY = '(min-width: 48rem)'
const QUERY_TOKEN_PATTERN = /!?"[^"]+"|\S+/g

function stripWrappingQuotes(token: string) {
  return token.length >= 2 && token.startsWith('"') && token.endsWith('"')
    ? token.slice(1, -1)
    : token
}

function extractActivePositiveTerms(rawQuery: string): Set<string> {
  const active = new Set<string>()
  const tokens = rawQuery.match(QUERY_TOKEN_PATTERN) ?? []
  for (const token of tokens) {
    if (token === '|' || token.startsWith('!'))
      continue
    const normalized = stripWrappingQuotes(token).trim().toLowerCase()
    if (normalized)
      active.add(normalized)
  }
  return active
}

function formatBrowseChipQuery(term: string, scope?: string) {
  return `${scope
    ? applySuggestionToQuery('', scope)
    : ''}${applySuggestionToQuery('', term)}`
}

function toggleBrowseChipInQuery(rawQuery: string, term: string, scope?: string): string {
  const tokens = rawQuery.match(QUERY_TOKEN_PATTERN) ?? []
  const activeSet = extractActivePositiveTerms(rawQuery)
  const termLower = term.trim().toLowerCase()
  const scopeLower = scope?.trim().toLowerCase()
  const isAlreadyActive = scopeLower
    ? activeSet.has(scopeLower) && activeSet.has(termLower)
    : activeSet.has(termLower)

  if (isAlreadyActive) {
    const remaining = tokens.filter((token) => {
      if (token === '|' || token.startsWith('!'))
        return true
      return stripWrappingQuotes(token).trim().toLowerCase() !== termLower
    })
    return remaining.length > 0
      ? `${remaining.join(' ')} `
      : ''
  }

  const additions: string[] = []
  if (scope && !activeSet.has(scopeLower!)) {
    additions.push(applySuggestionToQuery('', scope).trim())
  }
  if (!activeSet.has(termLower)) {
    additions.push(applySuggestionToQuery('', term).trim())
  }
  const combined = [
    ...tokens,
    ...additions,
  ]
  return combined.length > 0
    ? `${combined.join(' ')} `
    : ''
}

function shouldUseTapLikeFocus() {
  const hasTouchPoints = navigator.maxTouchPoints > 0
  const hasCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false
  return hasTouchPoints || hasCoarsePointer
}

function isAppleDesktopPlatform() {
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    ?? navigator.platform
    ?? ''
  return /mac|iphone|ipad|ipod/i.test(platform)
}

function isPopoverCurrentlyOpen(popover: HTMLElement | null) {
  if (!popover)
    return false
  if (typeof popover.showPopover !== 'function')
    return false
  return popover.matches(':popover-open')
}

function buildSearchUrl(rawQuery: string) {
  const url = new URL(window.location.href)
  if (normalizeQuery(rawQuery))
    url.searchParams.set('q', rawQuery)
  else url.searchParams.delete('q')
  return url.toString()
}

// Single writer for `?q=`. replaceState (never pushState) keeps one history entry per page, and passing the
// current state through preserves ClientRouter's {index, scrollX, scrollY}. It fires no location-change event,
// so a self-write is never re-read as an external query.
function writeSearchQueryToAddress(rawQuery: string) {
  const url = new URL(buildSearchUrl(rawQuery))
  if (url.search === window.location.search)
    return
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}

function clearSearchQueryParamInAddress() {
  writeSearchQueryToAddress('')
  dispatchSearchQueryLocationChange()
}

// ==================== Popular keywords rendering ====================

// Same markup as the island's server-rendered chips: hydration compares `data-keyword` values to decide whether the
// server list can be kept. Clicks are delegated on the list, so the buttons carry no listeners.
function renderPopularKeywords(listEl: HTMLElement, keywords: string[]) {
  listEl.textContent = ''

  keywords.forEach((keyword, index) => {
    const li = document.createElement('li')
    li.className = `shrink-0${index >= 4
      ? ' hidden lg:block'
      : ''}`

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `${KEYWORD_CHIP_SURFACE_CLASS} inline-flex h-8 items-center px-3`
    btn.dataset.keyword = keyword
    btn.textContent = keyword

    li.appendChild(btn)
    listEl.appendChild(li)
  })
}

// ==================== Controller ====================

function readChipKeyword(target: EventTarget | null): string | null {
  return target instanceof Element
    ? target.closest<HTMLElement>('[data-keyword]')?.dataset.keyword ?? null
    : null
}

export function initSearchController(
  root: HTMLElement,
  options?: {
    pendingKeyword?: string
    pendingScope?: string
    pendingOpen?: OpenCommissionSearchPanelDetail
  },
) {
  // 1. Parse props from data attributes
  const locale = root.dataset.locale ?? undefined
  const featuredKeywords: string[] = JSON.parse(root.dataset.featuredKeywords ?? '[]')
  const suggestionAliasGroups: SearchSuggestionAliasGroup[] = JSON.parse(root.dataset.suggestionAliasGroups ?? '[]')
  const controls = resolveHomeSearchControls(locale)

  // 2. Get DOM references
  const inputEl = root.querySelector<HTMLInputElement>('#commission-search-input')
  const suggestionListEl = root.querySelector<HTMLElement>('#search-suggestion-list')
  const liveEl = root.querySelector<HTMLElement>('#search-live-region')
  const clearBtn = root.querySelector<HTMLElement>('#search-clear')
  const panelCountEl = root.querySelector<HTMLElement>('#search-panel-count')
  const panelClearBtn = root.querySelector<HTMLElement>('#search-panel-clear')
  const escHintEl = root.querySelector<HTMLElement>('[data-search-esc-hint]')
  const footerHintEl = root.querySelector<HTMLElement>('[data-search-footer-hint]')
  const emptySuggestionsEl = root.querySelector<HTMLElement>('#search-panel-empty-hint')
  const shortcutHintEl = root.querySelector<HTMLElement>('[data-search-shortcut-hint]')
  const keywordListEl = root.querySelector<HTMLElement>('#search-keyword-list')
  const popularKeywordsEl = root.querySelector<HTMLElement>('#search-popular-keywords')
  const activeBarEl = root.querySelector<HTMLElement>('#search-active-bar')
  const activePillEl = root.querySelector<HTMLElement>('[data-search-active-pill="true"]')
  const activeEditBtn = root.querySelector<HTMLElement>('#search-active-edit')
  const activeQueryTextEl = root.querySelector<HTMLElement>('#search-active-query-text')
  const activeCountEl = root.querySelector<HTMLElement>('#search-active-count')
  const browseTriggerEl = root.querySelector<HTMLElement>('#search-browse-trigger')
  const browsePopoverEl = root.querySelector<HTMLElement>('#search-browse-popover')
  const panelBodyEl = root.querySelector<HTMLElement>('[data-search-panel-body="true"]')
  const browseSectionsEl = root.querySelector<HTMLElement>('[data-browse-sections="true"]')

  if (!inputEl || !suggestionListEl || !liveEl)
    return

  // Non-null aliases for use in closures (TS doesn't narrow after early return in nested fns)
  const input = inputEl
  const suggestionList = suggestionListEl
  const live = liveEl

  // Update desktop shortcut hint on non-Apple platforms (SSR defaults to ⌘K).
  if (shortcutHintEl && !isAppleDesktopPlatform()) {
    shortcutHintEl.textContent = 'Ctrl K'
  }

  // 3. Initialize state
  const initialUrlQuery = getUrlQuerySnapshot()
  const earlyInputQuery = !initialUrlQuery
    ? input.value
    : ''
  let query = initialUrlQuery || earlyInputQuery
  let inputQuery: string | null = earlyInputQuery || null
  let isIndexReady = Boolean(initialUrlQuery || earlyInputQuery)
  let shouldWarmFuse = Boolean(initialUrlQuery || earlyInputQuery)
  let isSuggestionPanelDismissed = false
  // Distinguish browsing the chip wall (even when a prior filter is active) from actively typing inside the panel:
  // tapping Tags / Active Bar / Cmd+K keeps the chip wall immediately clickable until the user types.
  let isTypingInPanel = Boolean(earlyInputQuery)
  let externalEntries = getCachedHomeSearchEntries()
  let querySource: SearchQuerySource = earlyInputQuery
    ? 'input'
    : 'url_query'
  let popularKeywordPool: string[] | null = null
  const featuredKeywordBatch = computeFeaturedKeywordChips(featuredKeywords, suggestionAliasGroups)
  const hasFeaturedKeywords = featuredKeywordBatch.length > 0
  let lastMatchedCount: number | undefined
  let mode: CommissionViewMode = readViewMode()
  let panelState: PanelLoadedState = readPanelLoadedState()
  // Only auto-jump to the search section when the page landed with an initial `?q=` query;
  // never hijack scroll later when scheduleAddressSync() mirrors typed input into `?q=`.
  let didAutoJump = !initialUrlQuery
  // Teardown runs on astro:before-swap; anything resolving later would read and write the next page.
  let disposed = false
  // Set by openPanel() so the popover's native `toggle` handler knows whether to focus/select the input.
  let pendingToggleFocus: 'none' | 'focus-end' | 'focus-select' | null = null
  // Tracks programmatic openPanel() calls so onPopoverBeforeToggle does not reset showSuggestions state.
  let openingViaController = false

  if (initialUrlQuery) {
    input.value = initialUrlQuery
  }

  // 4. Create module instances
  const domSyncRefs = createDomSyncRefs()
  domSyncRefs.liveElement = live
  domSyncRefs.commissionsContainer = document.getElementById('--------Commissions--------')
  resetModelState()
  // When Fuse.js finishes loading, trigger a recompute so that queries applied before hydration
  // (e.g. popular keyword clicks for CJK terms that bypass strict regex matching) get results.
  setFuseHydrationCallback(() => scheduleRecompute({ immediate: true }))

  const suggestionCtrl = createSuggestionPanelController(input)

  function revealDestinationStrip(destination: 'idle' | 'active', nextQueryText?: string) {
    const showActive = destination === 'active'
    if (activeBarEl && popularKeywordsEl) {
      activeBarEl.classList.toggle('hidden', !showActive)
      popularKeywordsEl.classList.toggle('hidden', showActive)
    }
    if (activeQueryTextEl && nextQueryText !== undefined) {
      activeQueryTextEl.textContent = nextQueryText.trim()
    }
  }

  const barTransition = createSearchBarTransition({
    popularRowEl: popularKeywordsEl,
    browseTriggerEl,
    keywordListEl,
    activePillEl,
    activeEditEl: activeEditBtn,
    clearBtnEl: clearBtn,
  })

  function isFocusableVisible(el: HTMLElement | null): el is HTMLElement {
    if (!el || !el.isConnected || el.hasAttribute('disabled'))
      return false
    if (el.closest('[hidden], .hidden, [inert]'))
      return false
    const cs = window.getComputedStyle?.(el)
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden'))
      return false
    return true
  }

  function restoreFocusAfterPanelClose(opener: HTMLElement | null) {
    if (disposed)
      return
    if (isFocusableVisible(opener)) {
      opener.focus({ preventScroll: true })
      return
    }
    const fallback = normalizeQuery(query)
      ? activeEditBtn
      : browseTriggerEl
    if (isFocusableVisible(fallback)) {
      fallback.focus({ preventScroll: true })
    }
  }

  const browsePopoverClose = browsePopoverEl
    ? mountBrowsePopoverClose(browsePopoverEl, { onRestoreFocus: restoreFocusAfterPanelClose })
    : null

  // ==================== Panel open/close helpers ====================

  function shouldAutoFocusOnPanelOpen(explicitFocus?: boolean) {
    // On mobile / coarse touch, never pop the virtual keyboard on browse opens (protects the full-screen tag wall);
    // only focus if explicitly requested via edit pill or desktop keyboard/click.
    if (!window.matchMedia?.(DESKTOP_PANEL_QUERY).matches || shouldUseTapLikeFocus())
      return explicitFocus === true
    return explicitFocus !== false
  }

  function focusPanelInput(selectAll: boolean) {
    input.focus({ preventScroll: true })
    if (selectAll && input.value) {
      input.select()
    }
    else {
      const cursor = input.value.length
      input.setSelectionRange(cursor, cursor)
    }
  }

  function openPanel(detail: OpenCommissionSearchPanelDetail = {}) {
    if (!browsePopoverEl || typeof browsePopoverEl.showPopover !== 'function')
      return
    if (document.documentElement.dataset.ageGateOpen === 'true')
      return

    barTransition.cancel()

    const wasClosing = Boolean(browsePopoverClose?.isClosing())
    if (detail.toggle && isPopoverCurrentlyOpen(browsePopoverEl) && !wasClosing) {
      browsePopoverClose?.close({ restoreFocus: true })
      return
    }

    prepareSearchInteraction()

    const alreadyOpen = isPopoverCurrentlyOpen(browsePopoverEl) && !wasClosing
    if (detail.showSuggestions && normalizeQuery(query)) {
      isTypingInPanel = true
      showSuggestionPanel()
    }
    else if (!alreadyOpen) {
      isTypingInPanel = false
    }

    const wantFocus = shouldAutoFocusOnPanelOpen(detail.focusInput)
    const focusAction = wantFocus
      ? (detail.focusCursor === 'end'
          ? 'focus-end'
          : 'focus-select')
      : 'none'
    // During lazy-load handoff, the popover may already be open with the user actively focused or typing;
    // avoid re-focusing or selecting all text in that case.
    const isAlreadyActivelyTyping = alreadyOpen && (document.activeElement === input || isTypingInPanel)

    if (!alreadyOpen) {
      const showPopoverNow = () => {
        // Sync inner panel view BEFORE showPopover() so frame 0 paints the right view with zero flash.
        syncPanelInnerUi(true)
        if (isPopoverCurrentlyOpen(browsePopoverEl))
          return
        pendingToggleFocus = 'none'
        openingViaController = true
        try {
          browsePopoverEl.showPopover()
        }
        finally {
          openingViaController = false
        }
      }
      if (browsePopoverClose) {
        browsePopoverClose.open(showPopoverNow)
      }
      else {
        showPopoverNow()
      }
    }

    if (focusAction !== 'none' && !isAlreadyActivelyTyping) {
      focusPanelInput(focusAction === 'focus-select')
    }
    scheduleRecompute({ immediate: true })
  }

  function closePanelIfOpen(options?: { restoreFocus?: boolean }) {
    if (browsePopoverClose && isPopoverCurrentlyOpen(browsePopoverEl)) {
      browsePopoverClose.close(options)
    }
  }

  // ==================== Listbox controller ====================

  const listboxCtrl = createListboxController({
    inputEl: input,
    listEl: suggestionList,
    scrollContainerEl: panelBodyEl,
    getItemCount: () => getDropdownItemCount(suggestionList),
    onSelect: (index) => {
      const items = suggestionList.querySelectorAll<HTMLElement>('[role="option"]')
      const item = items[index]
      if (!item)
        return
      const value = item.dataset.value
      if (!value)
        return
      if (value === LOAD_ARCHIVED_COMMAND_VALUE) {
        requestArchivedCharactersVisibility(window, 'visible')
      }
      else {
        applySuggestion(value, { restoreFocus: true })
      }
    },
    onComplete: (index) => {
      const items = suggestionList.querySelectorAll<HTMLElement>('[role="option"]')
      const value = items[index]?.dataset.value
      if (!value || value === LOAD_ARCHIVED_COMMAND_VALUE)
        return false
      applySuggestion(value, { keepPanelOpen: true })
      return true
    },
    onSubmit: () => {
      // Pressing Enter with a custom query (e.g. `blue | silver !sketch`) applies immediately and closes the sheet.
      // Do NOT flip `isTypingInPanel` before close completes, or the chip wall flashes mid-fade.
      if (normalizeQuery(input.value)) {
        const nextQuery = normalizeQuotedTokenBoundary(input.value)
        querySource = 'input'
        setInputQuery(nextQuery)
        revealDestinationStrip('active', nextQuery)
        closePanelIfOpen({ restoreFocus: true })
        if (!browsePopoverEl) {
          dismissSuggestionPanel()
          isTypingInPanel = false
        }
        scheduleRecompute({ immediate: true })
      }
    },
    onDismiss: () => {
      closePanelIfOpen({ restoreFocus: true })
      if (!browsePopoverEl) {
        dismissSuggestionPanel()
        isTypingInPanel = false
        scheduleRecompute({ immediate: true })
      }
    },
  })

  // ==================== Derived keyword computation ====================

  function computePopularKeywords(): string[] {
    if (hasFeaturedKeywords)
      return featuredKeywordBatch

    if (popularKeywordPool === null) {
      popularKeywordPool = externalEntries
        ? buildPopularKeywordPoolFromEntries(externalEntries)
        : []
    }
    const collapsed = collapseAliasKeywordVariants(popularKeywordPool, suggestionAliasGroups, 0)
    return getPopularKeywordBatch(collapsed, 0, MAX_VISIBLE_POPULAR_KEYWORDS)
  }

  // ==================== Suggestion panel helpers ====================

  function showSuggestionPanel() {
    isSuggestionPanelDismissed = false
  }

  function dismissSuggestionPanel() {
    isSuggestionPanelDismissed = true
    // Clear active option so Enter never selects a hidden suggestion.
    listboxCtrl.clear()
  }

  function applySuggestion(suggestion: string | null, options?: { keepPanelOpen?: boolean, restoreFocus?: boolean }) {
    if (!suggestion)
      return
    querySource = 'input'
    const nextQuery = applySuggestionToQuery(query, suggestion)
    if (options?.keepPanelOpen) {
      // Tab-completion fills the highlighted suggestion with trailing space and keeps the panel open for the next term.
      isTypingInPanel = true
      showSuggestionPanel()
      setInputQuery(nextQuery)
      input.value = nextQuery
      const cursor = nextQuery.length
      input.setSelectionRange(cursor, cursor)
      if (!shouldUseTapLikeFocus()) {
        input.focus({ preventScroll: true })
      }
      scheduleRecompute({ immediate: true })
      return
    }
    // Start the exit fade BEFORE recomputing so the popover's inner suggestion list stays frozen while dissolving.
    revealDestinationStrip('active', nextQuery)
    closePanelIfOpen({ restoreFocus: options?.restoreFocus })
    if (!browsePopoverEl) {
      isTypingInPanel = false
    }
    applySelectedQuery(nextQuery, {
      preventScroll: true,
      focusInput: !browsePopoverEl && !shouldUseTapLikeFocus(),
    })
  }

  function applySelectedQuery(
    nextQuery: string,
    options?: { preventScroll?: boolean, focusInput?: boolean },
  ) {
    dismissSuggestionPanel()
    setInputQuery(nextQuery)

    input.value = nextQuery
    const cursor = nextQuery.length
    input.setSelectionRange(cursor, cursor)

    if (options?.focusInput !== false) {
      suggestionCtrl.focusInputAfterSelection(nextQuery, options)
    }

    scheduleRecompute({ immediate: true })
  }

  function setInputQuery(value: string) {
    inputQuery = value
    query = value
  }

  function prepareSearchInteraction() {
    isIndexReady = true
    shouldWarmFuse = true
    requestSearchIndex()
  }

  // The index is fetched on the first search interaction (or at init when a query or the entry-pool fallback
  // needs it), not on every visit. Until it arrives, a query is held rather than run against the index-less DOM,
  // which would hide every entry and announce "no results" for one round trip.
  let indexStatus: 'idle' | 'loading' | 'ready' | 'failed' = externalEntries
    ? 'ready'
    : 'idle'

  function requestSearchIndex() {
    if (disposed || indexStatus === 'loading' || indexStatus === 'ready')
      return
    indexStatus = 'loading'
    // ensureHomeSearchEntriesPromise drops a rejected promise, so a later interaction retries after a failure.
    void ensureHomeSearchEntriesPromise()
      .then((entries) => {
        if (disposed)
          return
        indexStatus = 'ready'
        externalEntries = entries
        popularKeywordPool = hasFeaturedKeywords
          ? null
          : buildPopularKeywordPoolFromEntries(entries)
        scheduleRecompute({ immediate: true })
      })
      .catch((error) => {
        if (disposed)
          return
        console.error(error)
        // Fall back to the DOM-only index instead of holding the query forever.
        indexStatus = 'failed'
        scheduleRecompute({ immediate: true })
      })
  }

  function isQueryWaitingForIndex() {
    return indexStatus === 'loading' && !externalEntries && Boolean(normalizeQuery(query))
  }

  // ==================== Core recompute ====================

  const RECOMPUTE_DEBOUNCE_MS = 100
  const ADDRESS_SYNC_DEBOUNCE_MS = 300

  let lastAddressQuery = initialUrlQuery
  let addressSyncTimerId = 0
  function cancelAddressSync() {
    if (addressSyncTimerId)
      clearTimeout(addressSyncTimerId)
    addressSyncTimerId = 0
  }

  // Keeps refresh/share in step with the query the list actually shows, without a write per keystroke.
  function scheduleAddressSync() {
    cancelAddressSync()
    if (disposed || query === getUrlQuerySnapshot())
      return
    const appliedQuery = query
    addressSyncTimerId = window.setTimeout(() => {
      addressSyncTimerId = 0
      writeSearchQueryToAddress(appliedQuery)
      lastAddressQuery = getUrlQuerySnapshot()
    }, ADDRESS_SYNC_DEBOUNCE_MS)
  }

  let recomputeRafId = 0
  let recomputeTimerId = 0
  let closeDeferRafId = 0
  let immediateRecomputeRafId = 0
  let autoJumpRafId = 0
  let isRecomputing = false
  let isRerunRequested = false
  let prevSuggestionKey = ''
  // Seeded from the server-rendered chips, so the first recompute keeps them when it derives the same list.
  let prevPopularKeywordsKey = keywordListEl
    ? [
        ...keywordListEl.querySelectorAll<HTMLElement>('[data-keyword]'),
      ].map(chip => chip.dataset.keyword).join('\0')
    : ''

  // True when the popover is actively fading out or already closed; mutating inner panel DOM in that window
  // causes the chip wall or suggestions to flash mid-exit-transition.
  function isPanelInnerFrozen() {
    if (!browsePopoverEl)
      return false
    if (browsePopoverClose?.isClosing())
      return true
    if (typeof browsePopoverEl.showPopover === 'function' && !browsePopoverEl.matches(':popover-open'))
      return true
    return false
  }

  function syncActiveBrowseChips() {
    if (!browseSectionsEl)
      return
    const activeSet = extractActivePositiveTerms(query)
    const chips = browseSectionsEl.querySelectorAll<HTMLElement>('[data-browse-term]')
    for (const chip of chips) {
      const termLower = chip.dataset.browseTerm?.trim().toLowerCase() ?? ''
      const scopeLower = chip.dataset.browseScope?.trim().toLowerCase()
      const isActive = Boolean(termLower) && (scopeLower
        ? activeSet.has(scopeLower) && activeSet.has(termLower)
        : activeSet.has(termLower))
      if (isActive) {
        chip.dataset.browseActive = 'true'
        chip.setAttribute('aria-pressed', 'true')
      }
      else {
        delete chip.dataset.browseActive
        chip.setAttribute('aria-pressed', 'false')
      }
    }
  }

  function syncPanelInnerUi(force = false) {
    if (!force && isPanelInnerFrozen())
      return
    const hasInputText = input.value.trim().length > 0
    const hasQuery = !!normalizeQuery(query)
    if (panelCountEl) {
      const showCount = hasQuery && lastMatchedCount !== undefined
      panelCountEl.classList.toggle('hidden', !showCount)
      if (showCount) {
        const nextCount = controls.formatMatchCount(lastMatchedCount!)
        if (panelCountEl.textContent !== nextCount)
          panelCountEl.textContent = nextCount
      }
    }
    if (panelClearBtn) {
      panelClearBtn.classList.toggle('hidden', !hasInputText)
      if (panelClearBtn instanceof HTMLButtonElement)
        panelClearBtn.disabled = !hasInputText
    }
    if (escHintEl) {
      escHintEl.classList.toggle('md:inline-flex', !hasInputText)
    }

    const showTypingMode = isTypingInPanel && hasInputText
    if (browseSectionsEl) {
      browseSectionsEl.classList.toggle('hidden', showTypingMode)
      if (!showTypingMode)
        syncActiveBrowseChips()
    }
    if (!showTypingMode && browsePopoverEl) {
      suggestionList.classList.add('hidden')
      emptySuggestionsEl?.classList.add('hidden')
    }
    if (footerHintEl) {
      const nextHint = showTypingMode
        ? controls.searchTypingHint
        : controls.searchBrowseHint
      if (footerHintEl.textContent !== nextHint)
        footerHintEl.textContent = nextHint
    }
  }

  /** Cheap UI updates that should run immediately on every frame */
  function updateBarState(matchedCount?: number) {
    const trimmed = query.trim()
    const hasQuery = !!normalizeQuery(query)
    if (matchedCount !== undefined)
      lastMatchedCount = matchedCount

    if (activeBarEl && popularKeywordsEl) {
      activeBarEl.classList.toggle('hidden', !hasQuery)
      popularKeywordsEl.classList.toggle('hidden', hasQuery)
    }

    if (activeQueryTextEl && activeQueryTextEl.textContent !== trimmed) {
      activeQueryTextEl.textContent = trimmed
    }

    if (activeCountEl && matchedCount !== undefined) {
      const nextCount = controls.formatMatchCount(matchedCount)
      if (activeCountEl.textContent !== nextCount)
        activeCountEl.textContent = nextCount
    }

    if (clearBtn) {
      if (clearBtn instanceof HTMLButtonElement)
        clearBtn.disabled = !hasQuery
    }

    syncPanelInnerUi()
  }

  /** Heavy computation — debounced to avoid running on every keystroke */
  function recompute() {
    if (disposed)
      return
    const urlQuery = getUrlQuerySnapshot()
    const effectiveQuery = inputQuery ?? urlQuery
    query = effectiveQuery
    if (inputQuery === null && input.value !== effectiveQuery) {
      input.value = effectiveQuery
    }

    // Auto-jump on initial URL query (once)
    if (!didAutoJump && initialUrlQuery) {
      didAutoJump = true
      autoJumpRafId = requestAnimationFrame(() => {
        autoJumpRafId = 0
        jumpToCommissionSearch({ focusMode: 'none' })
      })
    }

    if (isQueryWaitingForIndex()) {
      updateBarState()
      return
    }

    scheduleAddressSync()

    const popularKeywords = computePopularKeywords()

    const model = computeSearchModel({
      query,
      mode,
      panelState,
      externalEntries: externalEntries ?? undefined,
      isIndexReady,
      shouldWarmFuse,
      isSuggestionPanelDismissed,
      controls,
      suggestionAliasGroups,
      querySource,
    })

    // When a complete archived-only query triggers an auto-reveal, suspend DOM filtering for this
    // pass so the synchronous visibility-change rerun filters the revealed archived list before paint.
    const shouldAutoRevealArchived = model.shouldAutoShowArchived
    if (shouldAutoRevealArchived) {
      markAutoShowArchivedDone(query)
      requestArchivedCharactersVisibility(window, 'visible')
    }

    syncDom({
      disableDomFiltering: shouldAutoRevealArchived,
      hasQuery: model.hasQuery,
      hiddenArchivedMatchedCount: model.hiddenArchivedMatchedCount,
      matchedIds: model.matchedIds,
      resolvedIndex: model.resolvedIndex,
      archivedVisible: panelState.archivedVisible,
      statusMessage: model.visibleStatusMessage,
      visibleEntriesCount: model.visibleEntriesCount,
    }, domSyncRefs)

    updateBarState(model.visibleMatchedCount)

    const panelFrozen = isPanelInnerFrozen()
    const shouldShowSuggestions = !panelFrozen
      && model.shouldShowSuggestionPanel
      && (!browseSectionsEl || isTypingInPanel)
    // ARIA 1.2 combobox: the input itself carries the role and its expanded state.
    input.setAttribute('aria-expanded', String(shouldShowSuggestions))

    if (!panelFrozen) {
      const suggestionKey = shouldShowSuggestions
        ? `${model.suggestionViewModels.map(s => s.term).join('\0')}:${model.shouldShowHiddenArchivedNotice}:${model.hiddenArchivedNoticeMessage}:${model.visibleStatusMessage}:${model.suggestionIsExclusion}:${model.suggestionOperator}`
        : ''
      if (suggestionKey !== prevSuggestionKey) {
        prevSuggestionKey = suggestionKey
        if (shouldShowSuggestions) {
          renderDropdown({
            container: suggestionList,
            suggestionViewModels: model.suggestionViewModels,
            suggestionIsExclusion: model.suggestionIsExclusion,
            suggestionOperator: model.suggestionOperator,
            sourcePrefix: controls.sourcePrefix,
            shouldShowHiddenArchivedNotice: model.shouldShowHiddenArchivedNotice,
            hiddenArchivedNoticeMessage: model.hiddenArchivedNoticeMessage,
            visibleStatusMessage: model.visibleStatusMessage,
            loadArchivedCharactersLabel: controls.loadArchivedCharacters,
            onSelectSuggestion: applySuggestion,
            onLoadArchivedCharacters: () => {
              requestArchivedCharactersVisibility(window, 'visible')
            },
          })
          suggestionList.classList.remove('hidden')
          listboxCtrl.reset()
        }
        else {
          suggestionList.classList.add('hidden')
          suggestionList.textContent = ''
          listboxCtrl.clear()
        }
      }

      if (emptySuggestionsEl) {
        const showEmptyHint = isTypingInPanel && model.hasQuery && !shouldShowSuggestions
        emptySuggestionsEl.classList.toggle('hidden', !showEmptyHint)
        if (showEmptyHint && emptySuggestionsEl.textContent !== model.visibleStatusMessage) {
          emptySuggestionsEl.textContent = model.visibleStatusMessage
        }
      }
    }

    // Render popular keywords (skip if unchanged)
    const popularKeywordsKey = popularKeywords.join('\0')
    if (popularKeywordsKey !== prevPopularKeywordsKey) {
      prevPopularKeywordsKey = popularKeywordsKey
      if (keywordListEl) {
        renderPopularKeywords(keywordListEl, popularKeywords)
      }
      if (popularKeywordsEl) {
        const shouldShow = popularKeywords.length > 0
        popularKeywordsEl.classList.toggle('invisible', !shouldShow)
        popularKeywordsEl.classList.toggle('opacity-0', !shouldShow)
      }
    }
  }

  // One recompute per frame however many triggers asked for it. A request made while a pass runs (a synchronous
  // archived reveal notifies the panel-state subscriber mid-pass) reruns it once in the same frame, so the list
  // the reveal exposed is filtered before it paints; anything further waits for the next frame.
  function runImmediateRecompute() {
    immediateRecomputeRafId = 0
    if (disposed)
      return
    isRecomputing = true
    try {
      recompute()
      if (isRerunRequested) {
        isRerunRequested = false
        recompute()
      }
    }
    finally {
      isRecomputing = false
    }
    if (isRerunRequested) {
      isRerunRequested = false
      requestImmediateRecompute()
    }
  }

  function requestImmediateRecompute() {
    if (disposed)
      return
    if (isRecomputing) {
      isRerunRequested = true
      return
    }
    if (immediateRecomputeRafId || closeDeferRafId)
      return
    // Let one frame commit the popover exit or strip contraction cleanly before filtering 400+ cards
    // underneath on the next frame so animations never drop their opening frames.
    if (browsePopoverClose?.isClosing() || barTransition.isAnimating()) {
      closeDeferRafId = requestAnimationFrame(() => {
        closeDeferRafId = 0
        if (disposed || immediateRecomputeRafId)
          return
        immediateRecomputeRafId = requestAnimationFrame(runImmediateRecompute)
      })
      return
    }
    immediateRecomputeRafId = requestAnimationFrame(runImmediateRecompute)
  }

  function scheduleRecompute(options?: { immediate?: boolean }) {
    if (disposed)
      return
    if (!recomputeRafId && !immediateRecomputeRafId) {
      recomputeRafId = requestAnimationFrame(() => {
        recomputeRafId = 0
        updateBarState()
      })
    }

    if (options?.immediate) {
      if (recomputeTimerId)
        clearTimeout(recomputeTimerId)
      recomputeTimerId = 0
      if (recomputeRafId) {
        cancelAnimationFrame(recomputeRafId)
        recomputeRafId = 0
      }
      requestImmediateRecompute()
    }
    else {
      if (recomputeTimerId)
        clearTimeout(recomputeTimerId)
      recomputeTimerId = window.setTimeout(() => {
        recomputeTimerId = 0
        requestImmediateRecompute()
      }, RECOMPUTE_DEBOUNCE_MS)
    }
  }

  // ==================== Popular keyword interaction ====================

  function applyPopularKeyword(keyword: string, from: 'row' | 'all', scope?: string) {
    if (!keyword)
      return

    // A scoped term (a co-appearance) ANDs the scope in front, e.g. `Lucia "Kanaut Nishe" `.
    const nextQuery = formatBrowseChipQuery(keyword, scope)
    if (!nextQuery.trim())
      return

    trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { keyword, from })
    querySource = 'keyword'
    isTypingInPanel = false
    prepareSearchInteraction()
    // When tapping a featured chip directly on the idle row (popover closed), smoothly expand the compact trigger
    // width left-to-right into the full-width active search bar.
    const shouldExpandBar = from === 'row'
      && !isPopoverCurrentlyOpen(browsePopoverEl)
      && Boolean(popularKeywordsEl && !popularKeywordsEl.classList.contains('hidden'))
    const fromWidth = shouldExpandBar
      ? (browseTriggerEl?.getBoundingClientRect().width ?? 0)
      : 0
    if (shouldExpandBar) {
      revealDestinationStrip('active', nextQuery)
      if (fromWidth > 0)
        barTransition.animateExpandToActive(fromWidth)
    }
    applySelectedQuery(nextQuery, {
      preventScroll: true,
      focusInput: false,
    })
  }

  // ==================== Clear helper ====================

  function clearQuery(options: { keepPanelOpen?: boolean, focusInput?: boolean, restoreFocus?: boolean } = {}) {
    setInputQuery('')
    input.value = ''
    isTypingInPanel = false
    cancelAddressSync()
    clearSearchQueryParamInAddress()
    if (options.focusInput && !shouldUseTapLikeFocus()) {
      input.focus({ preventScroll: true })
    }
    if (!options.keepPanelOpen) {
      const shouldContractBar = !isPopoverCurrentlyOpen(browsePopoverEl)
        && Boolean(activeBarEl && !activeBarEl.classList.contains('hidden'))
      const fromWidth = shouldContractBar
        ? (activePillEl?.getBoundingClientRect().width ?? 0)
        : 0
      revealDestinationStrip('idle', '')
      if (shouldContractBar && fromWidth > 0) {
        barTransition.animateContractToIdle(fromWidth)
      }
      closePanelIfOpen({ restoreFocus: options.restoreFocus })
    }
    scheduleRecompute({ immediate: true })
  }

  // ==================== Bind event listeners ====================

  const onChipPointerDown = (event: PointerEvent) => {
    if (readChipKeyword(event.target))
      prepareSearchInteraction()
  }
  const onChipClick = (event: MouseEvent) => {
    const keyword = readChipKeyword(event.target)
    if (keyword)
      applyPopularKeyword(keyword, 'row')
  }
  keywordListEl?.addEventListener('pointerdown', onChipPointerDown)
  keywordListEl?.addEventListener('click', onChipClick)

  let isInputComposing = false

  function syncInputQuery(options?: { immediate?: boolean }) {
    prepareSearchInteraction()
    querySource = 'input'
    const normalizedValue = normalizeQuotedTokenBoundary(input.value)
    setInputQuery(normalizedValue)
    isTypingInPanel = normalizedValue.trim().length > 0
    showSuggestionPanel()
    scheduleRecompute(options)
  }

  const onCompositionStart = () => {
    isInputComposing = true
    prepareSearchInteraction()
  }
  const onCompositionEnd = () => {
    isInputComposing = false
    const nextValue = normalizeQuotedTokenBoundary(input.value)
    if (nextValue === query)
      return
    syncInputQuery({ immediate: true })
  }
  const onInput = (event: Event) => {
    if (isInputComposing || ('isComposing' in event && Boolean(event.isComposing)))
      return
    syncInputQuery()
  }

  const onInputFocus = () => {
    prepareSearchInteraction()
    if (suggestionCtrl.shouldSuppressInputFocusOpen())
      return
    if (!browsePopoverEl) {
      showSuggestionPanel()
      scheduleRecompute({ immediate: true })
    }
  }

  input.addEventListener('pointerdown', prepareSearchInteraction)
  input.addEventListener('focus', onInputFocus)
  input.addEventListener('compositionstart', onCompositionStart)
  input.addEventListener('compositionend', onCompositionEnd)
  input.addEventListener('input', onInput)

  listboxCtrl.bind()

  // Outside dismissal only needed when there is no native popover owning light dismiss (e.g. unit test DOM).
  if (!browsePopoverEl) {
    suggestionCtrl.bindOutsideListeners(root, () => {
      dismissSuggestionPanel()
      scheduleRecompute({ immediate: true })
    })
  }

  const onClearClick = (event: MouseEvent) => {
    clearQuery({ keepPanelOpen: false, focusInput: !browsePopoverEl })
    if (browsePopoverEl && event.detail === 0 && isFocusableVisible(browseTriggerEl)) {
      browseTriggerEl.focus({ preventScroll: true })
    }
  }
  const onPanelClearClick = () => clearQuery({ keepPanelOpen: true, focusInput: true })
  clearBtn?.addEventListener('click', onClearClick)
  panelClearBtn?.addEventListener('click', onPanelClearClick)

  const onActiveEditClick = () => {
    // Desktop places the cursor at the end so users can append terms immediately without wiping the current query;
    // mobile omits explicit focusInput so the full-screen tag wall stays unobstructed by the virtual keyboard.
    openPanel({ focusCursor: 'end' })
  }
  activeEditBtn?.addEventListener('click', onActiveEditClick)

  const onBrowseTriggerClick = (event: MouseEvent) => {
    if (!window.matchMedia?.(DESKTOP_PANEL_QUERY).matches)
      return
    event.preventDefault()
    openPanel({ toggle: true })
  }

  if (browseTriggerEl) {
    browseTriggerEl.addEventListener('pointerdown', prepareSearchInteraction)
    browseTriggerEl.addEventListener('focus', prepareSearchInteraction)
    browseTriggerEl.addEventListener('click', onBrowseTriggerClick)
  }

  const onPopoverBeforeToggle = (event: Event) => {
    const newState = (event as ToggleEvent).newState
    if (newState === 'open') {
      browsePopoverClose?.cancelClose()
      prepareSearchInteraction()
      // Native popovertarget open (Search & Tags / mobile Tags): reset to the browse chip wall BEFORE frame 0 paints
      // so stale suggestions from a previous close never flash on reopen.
      if (!openingViaController) {
        isTypingInPanel = false
        dismissSuggestionPanel()
        prevSuggestionKey = ''
        syncPanelInnerUi(true)
      }
    }
  }
  const onPopoverToggle = (event: Event) => {
    const newState = (event as ToggleEvent).newState
    if (newState === 'open') {
      const action = pendingToggleFocus
      pendingToggleFocus = null
      if (action === 'focus-select' || action === 'focus-end') {
        focusPanelInput(action === 'focus-select')
      }
      else if (
        action === null
        && shouldAutoFocusOnPanelOpen()
        && document.activeElement !== input
        && !isTypingInPanel
      ) {
        // Opened via native popovertarget button on desktop: focus input without popping mobile virtual keyboard,
        // and never re-focus/select-all if a delayed `toggle` arrives while the user is already focused or typing.
        focusPanelInput(true)
      }
      scheduleRecompute({ immediate: true })
    }
    else if (newState === 'closed') {
      pendingToggleFocus = null
      isTypingInPanel = false
      dismissSuggestionPanel()
      prevSuggestionKey = ''
      // Do NOT schedule an inner-DOM flip here: on Chromium native light dismiss, the popover is still fading out
      // in the top layer for 140ms; onPopoverBeforeToggle / openPanel resets the inner view before the next open.
    }
  }
  const onPopoverClick = (event: MouseEvent) => {
    const termEl = (event.target as Element).closest<HTMLElement>('[data-browse-term]')
    const term = termEl?.dataset.browseTerm
    if (!term)
      return
    const scope = termEl.dataset.browseScope

    // Desktop modifier-click stacks/toggles AND terms while keeping the panel open for multi-tag browsing.
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      const nextQuery = toggleBrowseChipInQuery(query, term, scope)
      trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { keyword: term, from: 'all' })
      querySource = 'keyword'
      isTypingInPanel = false
      prepareSearchInteraction()
      setInputQuery(nextQuery)
      input.value = nextQuery
      if (!nextQuery) {
        cancelAddressSync()
        clearSearchQueryParamInAddress()
      }
      if (shouldAutoFocusOnPanelOpen()) {
        focusPanelInput(false)
      }
      scheduleRecompute({ immediate: true })
      return
    }

    // Normal click: clicking the sole active chip toggles the filter off; otherwise replace & close immediately.
    const fromKeyboard = event.detail === 0
    const chipQuery = formatBrowseChipQuery(term, scope)
    if (normalizeQuery(query).toLowerCase() === normalizeQuery(chipQuery).toLowerCase()) {
      clearQuery({ keepPanelOpen: false, focusInput: false, restoreFocus: fromKeyboard })
      return
    }

    revealDestinationStrip('active', chipQuery)
    browsePopoverClose?.close({ restoreFocus: fromKeyboard })
    applyPopularKeyword(term, 'all', scope)
  }

  browsePopoverEl?.addEventListener('beforetoggle', onPopoverBeforeToggle)
  browsePopoverEl?.addEventListener('toggle', onPopoverToggle)
  browsePopoverEl?.addEventListener('click', onPopoverClick)

  const onOpenSearchPanelEvent = (event: Event) => {
    const detail = (event as CustomEvent<OpenCommissionSearchPanelDetail>).detail ?? {}
    event.preventDefault()
    openPanel(detail)
  }
  window.addEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpenSearchPanelEvent)

  // 7. External subscriptions
  const unsubViewMode = subscribeViewMode((nextMode) => {
    mode = nextMode
    scheduleRecompute({ immediate: true })
  })

  const unsubPanelState = subscribePanelState((nextState) => {
    panelState = nextState
    scheduleRecompute({ immediate: true })
  })

  const unsubUrlQuery = subscribeToUrlQuerySnapshot(() => {
    const addressQuery = getUrlQuerySnapshot()
    if (addressQuery)
      prepareSearchInteraction()
    if (addressQuery !== lastAddressQuery) {
      lastAddressQuery = addressQuery
      if (addressQuery !== query) {
        inputQuery = null
        querySource = 'url_query'
        cancelAddressSync()
      }
    }
    scheduleRecompute({ immediate: true })
  })

  // 8. Initialize
  if (!externalEntries) {
    const domEntries = buildSearchEntriesFromDom()
    if (domEntries.length > 0) {
      externalEntries = domEntries
      popularKeywordPool = hasFeaturedKeywords
        ? null
        : buildPopularKeywordPoolFromEntries(domEntries)
    }
  }

  if (initialUrlQuery || earlyInputQuery || !hasFeaturedKeywords)
    requestSearchIndex()

  scheduleRecompute({ immediate: true })

  if (options?.pendingKeyword) {
    applyPopularKeyword(
      options.pendingKeyword,
      options.pendingScope
        ? 'all'
        : 'row',
      options.pendingScope,
    )
  }
  else if (options?.pendingOpen) {
    openPanel(options.pendingOpen)
  }

  // Return cleanup function
  return () => {
    disposed = true
    setFuseHydrationCallback(null)
    keywordListEl?.removeEventListener('pointerdown', onChipPointerDown)
    keywordListEl?.removeEventListener('click', onChipClick)
    input.removeEventListener('pointerdown', prepareSearchInteraction)
    input.removeEventListener('focus', onInputFocus)
    input.removeEventListener('compositionstart', onCompositionStart)
    input.removeEventListener('compositionend', onCompositionEnd)
    input.removeEventListener('input', onInput)
    browseTriggerEl?.removeEventListener('pointerdown', prepareSearchInteraction)
    browseTriggerEl?.removeEventListener('focus', prepareSearchInteraction)
    browseTriggerEl?.removeEventListener('click', onBrowseTriggerClick)
    clearBtn?.removeEventListener('click', onClearClick)
    panelClearBtn?.removeEventListener('click', onPanelClearClick)
    activeEditBtn?.removeEventListener('click', onActiveEditClick)
    browsePopoverEl?.removeEventListener('beforetoggle', onPopoverBeforeToggle)
    browsePopoverEl?.removeEventListener('toggle', onPopoverToggle)
    browsePopoverEl?.removeEventListener('click', onPopoverClick)
    window.removeEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpenSearchPanelEvent)
    unsubViewMode()
    unsubPanelState()
    unsubUrlQuery()
    listboxCtrl.unbind()
    suggestionCtrl.unbindOutsideListeners()
    if (recomputeRafId)
      cancelAnimationFrame(recomputeRafId)
    if (closeDeferRafId)
      cancelAnimationFrame(closeDeferRafId)
    if (immediateRecomputeRafId)
      cancelAnimationFrame(immediateRecomputeRafId)
    if (autoJumpRafId)
      cancelAnimationFrame(autoJumpRafId)
    if (recomputeTimerId)
      clearTimeout(recomputeTimerId)
    suggestionCtrl.dispose()
    cancelAddressSync()
    barTransition.cancel()
    browsePopoverClose?.dispose()
  }
}

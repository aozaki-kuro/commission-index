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
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import {
  jumpToCommissionSearch,
  OPEN_COMMISSION_SEARCH_PANEL_EVENT,
  resolveSearchPanelMode,
} from '@lib/navigation/jumpToCommissionSearch'
import {
  applySuggestionToQuery,
  normalizeQuery,
  normalizeQuotedTokenBoundary,
} from '@lib/search/index'

// ==================== Helpers ====================

const DESKTOP_PANEL_QUERY = '(min-width: 48rem)'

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
  const copyUrlBtn = root.querySelector<HTMLElement>('#search-copy-url')
  const clearBtn = root.querySelector<HTMLElement>('#search-clear')
  const panelClearBtn = root.querySelector<HTMLElement>('#search-panel-clear')
  const escHintEl = root.querySelector<HTMLElement>('[data-search-esc-hint]')
  const footerHintEl = root.querySelector<HTMLElement>('[data-search-footer-hint]')
  const emptySuggestionsEl = root.querySelector<HTMLElement>('#search-panel-empty-hint')
  const shortcutHintEl = root.querySelector<HTMLElement>('[data-search-shortcut-hint]')
  const keywordListEl = root.querySelector<HTMLElement>('#search-keyword-list')
  const popularKeywordsEl = root.querySelector<HTMLElement>('#search-popular-keywords')
  const activeBarEl = root.querySelector<HTMLElement>('#search-active-bar')
  const activeEditBtn = root.querySelector<HTMLElement>('#search-active-edit')
  const activeQueryTextEl = root.querySelector<HTMLElement>('#search-active-query-text')
  const activeCountEl = root.querySelector<HTMLElement>('#search-active-count')
  const addFilterBtn = root.querySelector<HTMLElement>('#search-add-filter')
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
  // tapping Tags / Cmd+K keeps the chip wall immediately clickable until the user types or opens via "+ Filter".
  let isTypingInPanel = Boolean(earlyInputQuery)
  let externalEntries = getCachedHomeSearchEntries()
  let querySource: SearchQuerySource = earlyInputQuery
    ? 'input'
    : 'url_query'
  let popularKeywordPool: string[] | null = null
  const featuredKeywordBatch = computeFeaturedKeywordChips(featuredKeywords, suggestionAliasGroups)
  const hasFeaturedKeywords = featuredKeywordBatch.length > 0
  let copyState: 'idle' | 'success' = 'idle'
  let copyResetTimer: ReturnType<typeof setTimeout> | null = null
  let mode: CommissionViewMode = readViewMode()
  let panelState: PanelLoadedState = readPanelLoadedState()
  // Only auto-jump to the search section when the page landed with an initial `?q=` query;
  // never hijack scroll later when scheduleAddressSync() mirrors typed input into `?q=`.
  let didAutoJump = !initialUrlQuery
  // Teardown runs on astro:before-swap; anything resolving later would read and write the next page.
  let disposed = false
  // Set by openPanel() so the popover's native `toggle` handler knows whether to focus/select the input.
  let pendingToggleFocus: 'none' | 'focus-end' | 'focus-select' | null = null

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

  const browsePopoverClose = browsePopoverEl
    ? mountBrowsePopoverClose(browsePopoverEl)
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

    if (detail.toggle && isPopoverCurrentlyOpen(browsePopoverEl)) {
      browsePopoverClose?.close()
      return
    }

    prepareSearchInteraction()

    if (detail.appendSpace && normalizeQuery(query)) {
      const next = query.endsWith(' ')
        ? query
        : `${query} `
      setInputQuery(next)
      input.value = next
    }

    const alreadyOpen = isPopoverCurrentlyOpen(browsePopoverEl)
    if (detail.showSuggestions && normalizeQuery(query)) {
      isTypingInPanel = true
      showSuggestionPanel()
    }
    else if (!alreadyOpen) {
      isTypingInPanel = false
    }

    const panelMode = resolveSearchPanelMode(detail.mode, root)
    if (panelMode === 'spotlight')
      browsePopoverEl.setAttribute('data-search-panel-mode', 'spotlight')
    else
      browsePopoverEl.removeAttribute('data-search-panel-mode')

    const wantFocus = shouldAutoFocusOnPanelOpen(detail.focusInput)
    const focusAction = wantFocus
      ? (detail.appendSpace ? 'focus-end' : 'focus-select')
      : 'none'
    // During lazy-load handoff, the popover may already be open with the user actively focused or typing;
    // avoid re-focusing or selecting all text in that case.
    const isAlreadyActivelyTyping = alreadyOpen && (document.activeElement === input || isTypingInPanel)

    if (!alreadyOpen) {
      pendingToggleFocus = 'none'
      browsePopoverEl.showPopover()
    }

    if (focusAction !== 'none' && !isAlreadyActivelyTyping) {
      focusPanelInput(focusAction === 'focus-select')
    }
    scheduleRecompute({ immediate: true })
  }

  function closePanelIfOpen() {
    if (browsePopoverClose && isPopoverCurrentlyOpen(browsePopoverEl)) {
      browsePopoverClose.close()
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
        applySuggestion(value)
      }
    },
    onSubmit: () => {
      // Pressing Enter with a custom query (e.g. `blue | silver !sketch`) applies immediately and closes the sheet.
      if (normalizeQuery(input.value)) {
        querySource = 'input'
        setInputQuery(normalizeQuotedTokenBoundary(input.value))
        dismissSuggestionPanel()
        isTypingInPanel = false
        closePanelIfOpen()
        scheduleRecompute({ immediate: true })
      }
    },
    onDismiss: () => {
      dismissSuggestionPanel()
      isTypingInPanel = false
      closePanelIfOpen()
      scheduleRecompute({ immediate: true })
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

  function applySuggestion(suggestion: string | null) {
    if (!suggestion)
      return
    querySource = 'input'
    const nextQuery = applySuggestionToQuery(query, suggestion)
    isTypingInPanel = false
    closePanelIfOpen()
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
    copyState = 'idle'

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

  /** Cheap UI updates that should run immediately on every frame */
  function updateBarState(matchedCount?: number) {
    const trimmed = query.trim()
    const hasQuery = !!normalizeQuery(query)
    const hasInputText = input.value.trim().length > 0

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

    if (copyUrlBtn) {
      copyUrlBtn.classList.toggle('pointer-events-none', !hasQuery)
      copyUrlBtn.classList.toggle('opacity-0', !hasQuery)
      if (copyUrlBtn instanceof HTMLButtonElement)
        copyUrlBtn.disabled = !hasQuery
    }
    if (clearBtn) {
      if (clearBtn instanceof HTMLButtonElement)
        clearBtn.disabled = !hasQuery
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
    }
    if (footerHintEl) {
      const nextHint = showTypingMode
        ? controls.searchTypingHint
        : controls.searchBrowseHint
      if (footerHintEl.textContent !== nextHint)
        footerHintEl.textContent = nextHint
    }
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

    const shouldShowSuggestions = model.shouldShowSuggestionPanel
      && (!browseSectionsEl || isTypingInPanel)
    // ARIA 1.2 combobox: the input itself carries the role and its expanded state.
    input.setAttribute('aria-expanded', String(shouldShowSuggestions))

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
    if (!immediateRecomputeRafId)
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
    const nextQuery = `${scope
      ? applySuggestionToQuery('', scope)
      : ''}${applySuggestionToQuery('', keyword)}`
    if (!nextQuery.trim())
      return

    trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { keyword, from })
    querySource = 'keyword'
    isTypingInPanel = false
    prepareSearchInteraction()
    applySelectedQuery(nextQuery, {
      preventScroll: true,
      focusInput: false,
    })
  }

  // ==================== Clear helper ====================

  function clearQuery(options: { keepPanelOpen?: boolean, focusInput?: boolean } = {}) {
    setInputQuery('')
    input.value = ''
    isTypingInPanel = false
    copyState = 'idle'
    cancelAddressSync()
    clearSearchQueryParamInAddress()
    if (options.focusInput && !shouldUseTapLikeFocus()) {
      input.focus({ preventScroll: true })
    }
    if (!options.keepPanelOpen) {
      closePanelIfOpen()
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
    copyState = 'idle'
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

  const onClearClick = () => clearQuery({ keepPanelOpen: false, focusInput: !browsePopoverEl })
  const onPanelClearClick = () => clearQuery({ keepPanelOpen: true, focusInput: true })
  clearBtn?.addEventListener('click', onClearClick)
  panelClearBtn?.addEventListener('click', onPanelClearClick)

  const onActiveEditClick = () => {
    openPanel({ mode: 'anchored', focusInput: true })
  }
  const onAddFilterClick = () => {
    openPanel({
      mode: 'anchored',
      appendSpace: true,
      showSuggestions: true,
    })
  }
  activeEditBtn?.addEventListener('click', onActiveEditClick)
  addFilterBtn?.addEventListener('click', onAddFilterClick)

  const onCopyUrlClick = async () => {
    if (!normalizeQuery(query))
      return

    try {
      await navigator.clipboard.writeText(buildSearchUrl(query))
      if (disposed)
        return
      copyState = 'success'
      live.textContent = controls.searchUrlCopied
    }
    catch {
      if (disposed)
        return
      copyState = 'idle'
      live.textContent = controls.searchUrlCopyFailed
    }

    updateCopyButtonIcon()

    if (copyResetTimer)
      clearTimeout(copyResetTimer)
    copyResetTimer = setTimeout(() => {
      copyState = 'idle'
      copyResetTimer = null
      updateCopyButtonIcon()
    }, 1200)
  }
  copyUrlBtn?.addEventListener('click', onCopyUrlClick)

  function updateCopyButtonIcon() {
    if (!copyUrlBtn)
      return
    copyUrlBtn.querySelector<HTMLElement>('[data-copy-icon="share"]')?.classList.toggle('hidden', copyState === 'success')
    copyUrlBtn.querySelector<HTMLElement>('[data-copy-icon="check"]')?.classList.toggle('hidden', copyState !== 'success')
  }

  if (browseTriggerEl) {
    browseTriggerEl.addEventListener('pointerdown', prepareSearchInteraction)
    browseTriggerEl.addEventListener('focus', prepareSearchInteraction)
  }

  const onPopoverBeforeToggle = (event: Event) => {
    const newState = (event as ToggleEvent).newState
    if (newState === 'open') {
      prepareSearchInteraction()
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
      scheduleRecompute({ immediate: true })
    }
  }
  const onPopoverClick = (event: MouseEvent) => {
    const termEl = (event.target as Element).closest<HTMLElement>('[data-browse-term]')
    const term = termEl?.dataset.browseTerm
    if (!term)
      return
    browsePopoverClose?.close()
    applyPopularKeyword(term, 'all', termEl.dataset.browseScope)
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
    clearBtn?.removeEventListener('click', onClearClick)
    panelClearBtn?.removeEventListener('click', onPanelClearClick)
    activeEditBtn?.removeEventListener('click', onActiveEditClick)
    addFilterBtn?.removeEventListener('click', onAddFilterClick)
    copyUrlBtn?.removeEventListener('click', onCopyUrlClick)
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
    if (immediateRecomputeRafId)
      cancelAnimationFrame(immediateRecomputeRafId)
    if (autoJumpRafId)
      cancelAnimationFrame(autoJumpRafId)
    if (recomputeTimerId)
      clearTimeout(recomputeTimerId)
    suggestionCtrl.dispose()
    if (copyResetTimer)
      clearTimeout(copyResetTimer)
    cancelAddressSync()
    browsePopoverClose?.dispose()
  }
}

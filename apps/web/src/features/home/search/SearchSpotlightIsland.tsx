import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type {
  CommissionSearchEntrySource,
  SearchCharacterMetadata,
  SearchIndex,
  SearchSuggestionAliasGroup,
} from '@features/home/search/commissionSearchIndex'
import type {
  FuseHydrationHandle,
  FuseHydrationStatus,
  PanelLoadedState,
  SearchQuerySource,
} from '@features/home/search/commissionSearchModel'
import type {
  ResolvedSearchCharacterItem,
  SearchCharacterIndexItem,
  SearchIndexCountItem,
  SearchSpotlightDialogView,
  SearchSyntaxExample,
} from '@features/home/search/SearchSpotlightDialog'
import type { SearchIndexStatus } from '@features/home/store/homeUiStore'
import type { OpenCommissionSearchPanelDetail } from '@lib/navigation/jumpToCommissionSearch'
import type { CompositionEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react'
import { resolveCharacterDisplayName } from '@commission-index/domain'
import { normalizeWebLocale } from '@config/locales'
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import { readCommissionViewMode } from '@features/home/commission/viewModeState'
import { COMMISSION_VIEW_MODE_CHANGE_EVENT } from '@features/home/events'
import { notifyInitialSearchQueryReady } from '@features/home/homeScrollRestore'
import { resolveHomeSearchControls } from '@features/home/i18n/homeSearchControls'
import { COMMISSION_LIST_RETRY_EVENT, COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import {
  getCachedHomeSearchCharacters,
  getCachedHomeSearchEntries,
  loadHomeSearchEntriesSafe,
  retryHomeSearchEntries,
  revalidateHomeSearchEntries,
} from '@features/home/search/commissionSearchDeferred'
import { buildSearchIndex } from '@features/home/search/commissionSearchIndex'
import {
  computeSearchModel,
  createSearchUsageTracker,
  getUrlQuerySnapshot,
  startSearchIndexFuseHydration,
} from '@features/home/search/commissionSearchModel'
import {
  attachDialogLightDismissFallback,
  closeDialogAnimated,
  restoreFocusToOpener,
  supportsTopLayerExit,
} from '@features/home/search/paperDialogTransition'
import {
  extractActivePositiveTerms,
  formatBrowseChipQuery,
  isEditableElement,
  isFocusableVisible,
  isImeComposingKeyEvent,
  shouldUseTapLikeFocus,
  toggleBrowseChipInQuery,
} from '@features/home/search/searchQueryHelpers'
import { SearchSpotlightDialog } from '@features/home/search/SearchSpotlightDialog'
import {
  clearSearchProjection,
  getHomeUiState,
  setArchivedVisible,
  setSearchIndexStatus,
  setSearchOpen,
  setSearchProjection,
  setSearchQuery,
  subscribeHomeUiState,
  toCommissionViewMode,
  useHomeUiState,
  useIsHydrated,
} from '@features/home/store/homeUiStore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { OPEN_COMMISSION_SEARCH_PANEL_EVENT } from '@lib/navigation/jumpToCommissionSearch'
import {
  applySuggestionToQuery,
  normalizeQuery,
  normalizeQuotedTokenBoundary,
} from '@lib/search/index'
import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

const RECOMPUTE_DEBOUNCE_MS = 100
const DIALOG_ENTER_STAGGER_WINDOW_MS = 420
const FILTER_BAND_EXIT_FALLBACK_MS = 220

interface FilterBandSnapshot {
  hasActiveFilter: boolean
  activeQuery: string
  filterCountLabel: string
  showHiddenArchivedInBand: boolean
  hiddenArchivedCount: number
  hasIndexError: boolean
  isListHydrationFailed: boolean
}

const EMPTY_PANEL_VIEW: SearchSpotlightDialogView = {
  shouldShowSuggestions: false,
  suggestionViewModels: [],
  suggestionIsExclusion: false,
  suggestionOperator: null,
  shouldShowHiddenArchivedNotice: false,
  hiddenArchivedNoticeMessage: '',
  showEmptyHint: false,
  hasIndexError: false,
  hasFuseError: false,
  canRetryFuse: false,
  hasInputText: false,
  hasQuery: false,
  matchedCount: undefined,
  activePositiveTerms: new Set(),
}

export interface SearchSpotlightIslandProps {
  locale?: string
  viewMode?: CommissionViewMode
  suggestionAliasGroups?: SearchSuggestionAliasGroup[]
  tagIndexItems?: SearchIndexCountItem[]
  characterIndexItems?: SearchCharacterIndexItem[]
  artistIndexItems?: SearchIndexCountItem[]
}

function openNativeModalDialog(dialog: HTMLDialogElement): void {
  dialog.removeAttribute('data-closing')
  if (dialog.open)
    return
  if (typeof dialog.showModal === 'function') {
    dialog.showModal()
  }
  else {
    dialog.setAttribute('open', '')
  }
}

export function SearchSpotlightIsland({
  locale,
  viewMode: initialViewMode = 'character',
  suggestionAliasGroups = [],
  tagIndexItems = [],
  characterIndexItems = [],
  artistIndexItems = [],
}: SearchSpotlightIslandProps) {
  const storeLocale = useHomeUiState(state => state.locale)
  const storeMessages = useHomeUiState(state => state.localeMessages)
  const storeViewMode = useHomeUiState(state => state.viewMode)
  const listHydrationStatus = useHomeUiState(state => state.listHydrationStatus)
  const isHydrated = useIsHydrated()
  const isListHydrationFailed = listHydrationStatus === 'failed'
  const activeViewMode: CommissionViewMode = isHydrated
    ? toCommissionViewMode(storeViewMode)
    : initialViewMode

  const activeLocale = normalizeWebLocale(storeMessages
    ? storeLocale
    : locale)
  const controls = useMemo(() => resolveHomeSearchControls(activeLocale), [activeLocale])
  const localizedCharacterItems = useMemo<ResolvedSearchCharacterItem[]>(() => {
    const grouped = new Map<string, ResolvedSearchCharacterItem>()
    for (const item of characterIndexItems) {
      const resolved = resolveCharacterDisplayName(item, activeLocale)
      const displayKey = resolved.text.trim().toLowerCase()
      const fallbackLang = activeLocale !== 'en' && resolved.lang === 'en'
        ? 'en'
        : undefined
      const existing = grouped.get(displayKey)
      if (existing) {
        grouped.set(displayKey, {
          key: existing.key,
          name: existing.name,
          lang: existing.lang === 'en' && fallbackLang === 'en'
            ? 'en'
            : undefined,
          count: existing.count + item.count,
        })
      }
      else {
        grouped.set(displayKey, {
          key: item.sectionId || String(item.id),
          name: resolved.text,
          lang: fallbackLang,
          count: item.count,
        })
      }
    }
    return Array.from(grouped.values())
  }, [characterIndexItems, activeLocale])

  const findHeading = storeMessages?.controls.find ?? controls.findHeading
  const closeLabel = storeMessages?.controls.close ?? controls.closeSearchPanel
  const clearLabel = controls.clear
  const tagsLabel = storeMessages?.controls.tags ?? controls.tags
  const charactersLabel = storeMessages?.controls.browseCharacters ?? controls.charactersLabel
  const artistsLabel = storeMessages?.controls.browseArtists ?? controls.artistsLabel
  const syntaxTitle = controls.syntaxTitle
  const revealArchivedLabel = controls.revealArchived
  const syntaxExamples: readonly SearchSyntaxExample[] = controls.syntaxExamples

  // UI state
  const [inputText, setInputText] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [activeMatchedCount, setActiveMatchedCount] = useState<number | undefined>(undefined)
  const [hiddenArchivedCount, setHiddenArchivedCount] = useState(0)
  const [panelView, setPanelView] = useState<SearchSpotlightDialogView>(EMPTY_PANEL_VIEW)
  const [highlightedSuggestionIndex, setHighlightedSuggestionIndex] = useState(-1)
  const isTypingInPanelRef = useRef(false)
  const visibleSuggestionsRef = useRef<SearchSpotlightDialogView['suggestionViewModels']>([])
  const highlightedSuggestionIndexRef = useRef(-1)

  // Refs
  const rootRef = useRef<HTMLDivElement | null>(null)
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const liveRef = useRef<HTMLParagraphElement | null>(null)

  const fuseHydrationHandleRef = useRef<FuseHydrationHandle | null>(null)
  const usageTrackerRef = useRef(createSearchUsageTracker(trackRybbitEvent))
  const disposedRef = useRef(false)
  const queryRef = useRef('')
  const inputQueryRef = useRef<string | null>(null)
  const shouldWarmFuseRef = useRef(false)
  const externalEntriesRef = useRef<CommissionSearchEntrySource[] | null>(null)
  const externalCharactersRef = useRef<SearchCharacterMetadata[]>([])
  const searchIndexRef = useRef<SearchIndex | null>(null)
  const querySourceRef = useRef<SearchQuerySource>('url_query')
  const modeRef = useRef<CommissionViewMode>(initialViewMode)
  const panelStateRef = useRef<PanelLoadedState>({ archivedVisible: false })
  const initialSearchNotifiedRef = useRef(true)
  const indexStatusRef = useRef<SearchIndexStatus>('idle')
  const fuseStatusRef = useRef<FuseHydrationStatus>('idle')
  const lastScheduledAddressQueryRef = useRef('')
  const hasPendingUnverifiedFallbackRef = useRef(false)
  const searchIndexRequestSeqRef = useRef(0)
  const lastAnnouncedStatusRef = useRef('')
  const lastOpenerRef = useRef<HTMLElement | null>(null)
  const openedByPointerRef = useRef(false)
  const lastInputModalityRef = useRef<'pointer' | 'keyboard'>('keyboard')
  const isComposingRef = useRef(false)
  const compositionJustEndedRef = useRef(false)
  const compositionEndTimerIdRef = useRef(0)
  const enterTimerIdRef = useRef(0)
  const lastObservedUrlRef = useRef({ pathname: '', search: '' })
  const recomputeTimerIdRef = useRef(0)
  const recomputeRafIdRef = useRef(0)
  const scheduleRecomputeRef = useRef<(options?: { immediate?: boolean }) => void>(() => {})

  const updateIndexStatus = useCallback((nextStatus: SearchIndexStatus) => {
    indexStatusRef.current = nextStatus
    setSearchIndexStatus(nextStatus)
  }, [])

  const scheduleAddressSync = useCallback((nextQuery: string = queryRef.current) => {
    if (disposedRef.current)
      return
    const tx = getHomeNavigationTransaction()
    const currentUrlQuery = getUrlQuerySnapshot()
    if (nextQuery === currentUrlQuery) {
      if (tx.hasPendingSearchQuery()) {
        tx.cancelPendingSearchQuery()
      }
      lastScheduledAddressQueryRef.current = nextQuery
      return
    }
    if (tx.hasPendingSearchQuery() && nextQuery === lastScheduledAddressQueryRef.current) {
      return
    }
    lastScheduledAddressQueryRef.current = nextQuery
    tx.scheduleSearchQuery(nextQuery)
  }, [])

  const setInputQuery = useCallback((value: string) => {
    inputQueryRef.current = value
    queryRef.current = value
    setInputText(value)
    setActiveQuery(value)
    setSearchQuery(value)
  }, [])

  const applyLoadedEntries = useCallback((
    entries: CommissionSearchEntrySource[],
    characters: SearchCharacterMetadata[] = [],
  ) => {
    externalEntriesRef.current = entries
    externalCharactersRef.current = characters
    searchIndexRef.current = buildSearchIndex(entries, characters)
    fuseStatusRef.current = 'idle'
    fuseHydrationHandleRef.current?.cancel()
    fuseHydrationHandleRef.current = null
    updateIndexStatus('ready')
    scheduleRecomputeRef.current({ immediate: true })
  }, [updateIndexStatus])

  const revalidateLoadedSearchEntries = useCallback(async (
    provisionalEntries?: CommissionSearchEntrySource[],
    provisionalCharacters?: SearchCharacterMetadata[],
  ) => {
    if (disposedRef.current)
      return
    if (getHomeUiState().listHydrationStatus !== 'ready')
      return
    const hasEntriesToValidate = Boolean(
      provisionalEntries
      || externalEntriesRef.current
      || hasPendingUnverifiedFallbackRef.current,
    )
    if (!hasEntriesToValidate) {
      scheduleRecomputeRef.current({ immediate: true })
      return
    }
    try {
      const mod = await import('@features/home/listing/mountCommissionListHydration')
      if (disposedRef.current)
        return
      const expectedPublicIds = mod.getActiveCatalogPublicIds()
      if (!expectedPublicIds) {
        if (provisionalEntries) {
          hasPendingUnverifiedFallbackRef.current = false
          applyLoadedEntries(provisionalEntries, provisionalCharacters ?? getCachedHomeSearchCharacters())
          return
        }
        if (hasPendingUnverifiedFallbackRef.current) {
          hasPendingUnverifiedFallbackRef.current = false
          const cached = getCachedHomeSearchEntries()
          if (cached) {
            applyLoadedEntries(cached, getCachedHomeSearchCharacters())
            return
          }
        }
        scheduleRecomputeRef.current({ immediate: true })
        return
      }
      const revalidation = revalidateHomeSearchEntries(expectedPublicIds)
      if (disposedRef.current)
        return
      if (revalidation.ok) {
        if (provisionalEntries) {
          hasPendingUnverifiedFallbackRef.current = false
          applyLoadedEntries(provisionalEntries, provisionalCharacters ?? getCachedHomeSearchCharacters())
          return
        }
        if (hasPendingUnverifiedFallbackRef.current) {
          hasPendingUnverifiedFallbackRef.current = false
          const verifiedEntries = getCachedHomeSearchEntries()
          if (verifiedEntries) {
            applyLoadedEntries(verifiedEntries, getCachedHomeSearchCharacters())
            return
          }
        }
        scheduleRecomputeRef.current({ immediate: true })
        return
      }
      console.error(revalidation.error)
      hasPendingUnverifiedFallbackRef.current = false
      externalEntriesRef.current = null
      externalCharactersRef.current = []
      searchIndexRef.current = null
      fuseHydrationHandleRef.current?.cancel()
      fuseHydrationHandleRef.current = null
      fuseStatusRef.current = 'idle'
      clearSearchProjection()
      updateIndexStatus('error')
      scheduleRecomputeRef.current({ immediate: true })
    }
    catch (error) {
      console.error(error)
    }
  }, [applyLoadedEntries, updateIndexStatus])

  const requestSearchIndex = useCallback((options?: { retry?: boolean }) => {
    if (disposedRef.current)
      return
    if (!options?.retry && (indexStatusRef.current === 'loading' || indexStatusRef.current === 'ready'))
      return
    if (options?.retry) {
      hasPendingUnverifiedFallbackRef.current = false
    }
    const requestSeq = ++searchIndexRequestSeqRef.current
    updateIndexStatus('loading')
    const loader = options?.retry
      ? retryHomeSearchEntries
      : loadHomeSearchEntriesSafe
    const resolveExpectedPublicIds = async (): Promise<ReadonlySet<string> | null> => {
      if (getHomeUiState().listHydrationStatus !== 'ready')
        return null
      try {
        const mod = await import('@features/home/listing/mountCommissionListHydration')
        return mod.getActiveCatalogPublicIds()
      }
      catch {
        return null
      }
    }
    void resolveExpectedPublicIds()
      .then(async (expectedPublicIds) => {
        const result = await loader(expectedPublicIds
          ? { expectedPublicIds }
          : undefined)
        return { expectedPublicIds, result }
      })
      .then(({ expectedPublicIds, result }) => {
        if (disposedRef.current || requestSeq !== searchIndexRequestSeqRef.current)
          return
        if (result.status !== 'ready') {
          hasPendingUnverifiedFallbackRef.current = false
          console.error(result.error)
          updateIndexStatus('error')
          scheduleRecomputeRef.current({ immediate: true })
          return
        }
        if (!expectedPublicIds) {
          const currentListStatus = getHomeUiState().listHydrationStatus
          if (currentListStatus === 'ready') {
            hasPendingUnverifiedFallbackRef.current = result.isUnverifiedFallback
            void revalidateLoadedSearchEntries(result.entries, result.characters)
            return
          }
          const hasCatalogContainer = typeof document !== 'undefined'
            && Boolean(document.getElementById(COMMISSION_LIST_ROOT_ID)?.dataset.catalogVersion)
          if (result.isUnverifiedFallback && hasCatalogContainer) {
            hasPendingUnverifiedFallbackRef.current = true
            updateIndexStatus('loading')
            scheduleRecomputeRef.current({ immediate: true })
            return
          }
        }
        hasPendingUnverifiedFallbackRef.current = false
        applyLoadedEntries(result.entries, result.characters)
      })
  }, [applyLoadedEntries, revalidateLoadedSearchEntries, updateIndexStatus])

  const prepareSearchInteraction = useCallback(() => {
    shouldWarmFuseRef.current = true
    requestSearchIndex()
  }, [requestSearchIndex])

  const retryFuseHydration = useCallback(() => {
    if (disposedRef.current)
      return
    fuseHydrationHandleRef.current?.cancel()
    fuseHydrationHandleRef.current = null
    fuseStatusRef.current = 'idle'
    shouldWarmFuseRef.current = true
    scheduleRecomputeRef.current({ immediate: true })
  }, [])

  const retryListHydration = useCallback(() => {
    if (disposedRef.current || typeof window === 'undefined')
      return
    window.dispatchEvent(new Event(COMMISSION_LIST_RETRY_EVENT))
  }, [])

  const recompute = useCallback(() => {
    if (disposedRef.current)
      return

    const urlQuery = getUrlQuerySnapshot()
    const effectiveQuery = inputQueryRef.current ?? urlQuery
    queryRef.current = effectiveQuery
    if (inputQueryRef.current === null) {
      setInputText(effectiveQuery)
      setActiveQuery(effectiveQuery)
      setSearchQuery(effectiveQuery)
    }

    scheduleAddressSync(queryRef.current)

    const listFailed = getHomeUiState().listHydrationStatus === 'failed'
    if (listFailed) {
      clearSearchProjection()
    }

    const waitingForIndex = indexStatusRef.current === 'loading'
      && !externalEntriesRef.current
      && Boolean(normalizeQuery(queryRef.current))
    if (waitingForIndex) {
      setPanelView(prev => ({
        ...prev,
        hasInputText: queryRef.current.trim().length > 0,
        hasQuery: Boolean(normalizeQuery(queryRef.current)),
      }))
      return
    }

    const model = computeSearchModel({
      query: queryRef.current,
      mode: modeRef.current,
      locale: activeLocale,
      panelState: panelStateRef.current,
      searchIndex: searchIndexRef.current ?? undefined,
      externalEntries: externalEntriesRef.current ?? undefined,
      externalCharacters: externalCharactersRef.current,
      indexStatus: indexStatusRef.current,
      fuseStatus: fuseStatusRef.current,
      shouldWarmFuse: shouldWarmFuseRef.current,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups,
      querySource: querySourceRef.current,
    })

    if (model.shouldHydrateFuse && fuseStatusRef.current === 'idle') {
      fuseStatusRef.current = 'loading'
      fuseHydrationHandleRef.current?.cancel()
      fuseHydrationHandleRef.current = startSearchIndexFuseHydration(model.resolvedIndex, {
        onHydrated: (hydratedIndex) => {
          if (disposedRef.current)
            return
          searchIndexRef.current = hydratedIndex
          fuseStatusRef.current = 'ready'
          scheduleRecomputeRef.current({ immediate: true })
        },
        onError: (error) => {
          if (disposedRef.current)
            return
          console.error(error)
          fuseStatusRef.current = 'error'
          scheduleRecomputeRef.current({ immediate: true })
        },
      })
    }

    usageTrackerRef.current.trackIfEligible({
      shouldTrack: model.shouldTrackSearchUsage,
      querySource: querySourceRef.current,
    })

    if (listFailed) {
      clearSearchProjection()
    }
    else {
      setSearchProjection({
        matchedPublicIds: model.matchedPublicIds,
        visibleSectionIds: model.visibleSectionIds,
        hasActiveSearch: model.hasActiveSearch,
        hiddenArchivedMatchedCount: model.hiddenArchivedMatchedCount,
      })
    }

    if (!listFailed && !initialSearchNotifiedRef.current && model.indexStatus === 'ready' && model.hasActiveSearch) {
      initialSearchNotifiedRef.current = true
      notifyInitialSearchQueryReady({
        query: queryRef.current,
        win: window,
        doc: document,
      })
    }

    const announcedStatusMessage = listFailed
      ? ''
      : model.visibleStatusMessage
    if (liveRef.current && announcedStatusMessage !== lastAnnouncedStatusRef.current) {
      lastAnnouncedStatusRef.current = announcedStatusMessage
      liveRef.current.textContent = announcedStatusMessage
    }

    const nextMatchedCount = model.indexStatus === 'ready' && !model.isDegradedFuseResult && !listFailed
      ? model.visibleMatchedCount
      : undefined
    setActiveMatchedCount(nextMatchedCount)
    setHiddenArchivedCount(listFailed
      ? 0
      : model.hiddenArchivedMatchedCount)
    setActiveQuery(queryRef.current)

    const hasInputText = queryRef.current.trim().length > 0
    const nextSuggestions = model.shouldShowSuggestionPanel && isTypingInPanelRef.current
      ? model.suggestionViewModels
      : []
    const shouldShowSuggestions = nextSuggestions.length > 0
    const showEmptyHint = !model.hasIndexError
      && !model.isDegradedFuseResult
      && !listFailed
      && model.hasQuery
      && model.indexStatus === 'ready'
      && model.visibleMatchedCount === 0
      && model.hiddenArchivedMatchedCount === 0

    visibleSuggestionsRef.current = nextSuggestions.slice(0, 12)
    setHighlightedSuggestionIndex((prev) => {
      const len = visibleSuggestionsRef.current.length
      if (len === 0 || prev < 0 || prev >= len) {
        highlightedSuggestionIndexRef.current = -1
        return -1
      }
      highlightedSuggestionIndexRef.current = prev
      return prev
    })

    setPanelView({
      shouldShowSuggestions,
      suggestionViewModels: nextSuggestions,
      suggestionIsExclusion: model.suggestionIsExclusion,
      suggestionOperator: model.suggestionOperator,
      shouldShowHiddenArchivedNotice: model.shouldShowHiddenArchivedNotice,
      hiddenArchivedNoticeMessage: model.hiddenArchivedNoticeMessage,
      showEmptyHint,
      hasIndexError: model.hasIndexError,
      hasFuseError: model.isDegradedFuseResult,
      canRetryFuse: model.canRetryFuse,
      hasInputText,
      hasQuery: model.hasQuery,
      matchedCount: nextMatchedCount,
      activePositiveTerms: extractActivePositiveTerms(queryRef.current),
    })
  }, [
    activeLocale,
    controls,
    scheduleAddressSync,
    suggestionAliasGroups,
  ])

  const scheduleRecompute = useCallback((options?: { immediate?: boolean }) => {
    if (disposedRef.current)
      return
    if (recomputeTimerIdRef.current) {
      window.clearTimeout(recomputeTimerIdRef.current)
      recomputeTimerIdRef.current = 0
    }
    if (recomputeRafIdRef.current) {
      window.cancelAnimationFrame(recomputeRafIdRef.current)
      recomputeRafIdRef.current = 0
    }
    if (options?.immediate) {
      recompute()
      return
    }
    recomputeTimerIdRef.current = window.setTimeout(() => {
      recomputeTimerIdRef.current = 0
      recomputeRafIdRef.current = window.requestAnimationFrame(() => {
        recomputeRafIdRef.current = 0
        recompute()
      })
    }, RECOMPUTE_DEBOUNCE_MS)
  }, [recompute])

  useEffect(() => {
    scheduleRecomputeRef.current = scheduleRecompute
  }, [scheduleRecompute])

  useEffect(() => {
    if (indexStatusRef.current === 'ready') {
      scheduleRecompute({ immediate: true })
    }
  }, [activeLocale, scheduleRecompute])

  const clearDialogEntering = useCallback(() => {
    if (enterTimerIdRef.current) {
      window.clearTimeout(enterTimerIdRef.current)
      enterTimerIdRef.current = 0
    }
    const dialog = dialogRef.current
    if (dialog) {
      delete dialog.dataset.entering
    }
  }, [])

  const closeDialog = useCallback(() => {
    clearDialogEntering()
    isTypingInPanelRef.current = false
    highlightedSuggestionIndexRef.current = -1
    setHighlightedSuggestionIndex(-1)
    const dialog = dialogRef.current
    if (!dialog || !dialog.open) {
      setSearchOpen(false)
      return
    }
    void closeDialogAnimated(dialog)
  }, [clearDialogEntering])

  const openDialog = useCallback((detail: OpenCommissionSearchPanelDetail = {}) => {
    const dialog = dialogRef.current
    if (!dialog)
      return

    if (detail.toggle && dialog.open) {
      closeDialog()
      return
    }

    // Never stack `#find-dialog` over an open `#index-dialog` (e.g. `/` or `Cmd/Ctrl+K` or pre-boot replay).
    const openIndexDialog = document.getElementById('index-dialog')
    if (openIndexDialog instanceof HTMLDialogElement && openIndexDialog.open) {
      openIndexDialog.dataset.suppressFocusRestore = 'true'
      openIndexDialog.removeAttribute('data-closing')
      if (typeof openIndexDialog.close === 'function') {
        openIndexDialog.close()
      }
      else {
        openIndexDialog.removeAttribute('open')
        openIndexDialog.dispatchEvent(new Event('close'))
      }
    }

    const explicitTrigger = detail.triggerEl instanceof HTMLElement
      && !dialog.contains(detail.triggerEl)
      && !(openIndexDialog && openIndexDialog.contains(detail.triggerEl))
      ? detail.triggerEl
      : null
    const activeEl = document.activeElement
    const fallbackTrigger = activeEl instanceof HTMLElement
      && !dialog.contains(activeEl)
      && !(openIndexDialog && openIndexDialog.contains(activeEl))
      ? activeEl
      : null
    const resolvedOpener = explicitTrigger ?? fallbackTrigger
    if (resolvedOpener) {
      lastOpenerRef.current = resolvedOpener
    }
    const openedByPointer = detail.openedByPointer ?? (lastInputModalityRef.current === 'pointer')
    openedByPointerRef.current = openedByPointer

    // Find dialog focuses the underline <input type="search"> by default (`focusInput !== false`).
    const shouldFocusInput = detail.focusInput !== false
    isTypingInPanelRef.current = Boolean(detail.showSuggestions && normalizeQuery(queryRef.current))
    highlightedSuggestionIndexRef.current = -1
    setHighlightedSuggestionIndex(-1)
    setInputText(queryRef.current)
    prepareSearchInteraction()
    clearDialogEntering()
    dialog.dataset.entering = 'true'
    if (openedByPointer) {
      dialog.setAttribute('data-pointer-focus', 'true')
    }
    else {
      dialog.removeAttribute('data-pointer-focus')
    }
    openNativeModalDialog(dialog)
    enterTimerIdRef.current = window.setTimeout(() => {
      enterTimerIdRef.current = 0
      delete dialog.dataset.entering
    }, DIALOG_ENTER_STAGGER_WINDOW_MS)
    setSearchOpen(true)

    if (shouldFocusInput) {
      dialog.removeAttribute('data-pointer-focus')
      const input = inputRef.current
      if (input) {
        input.focus({ preventScroll: true })
        if (detail.focusCursor === 'select' && input.value) {
          input.select()
        }
        else {
          const cursor = input.value.length
          input.setSelectionRange?.(cursor, cursor)
        }
      }
    }
    else {
      restoreFocusToOpener(dialog, { suppressFocusRing: openedByPointer, doc: document })
    }
    scheduleRecompute({ immediate: true })
  }, [
    clearDialogEntering,
    closeDialog,
    prepareSearchInteraction,
    scheduleRecompute,
  ])

  const handleInputChange = useCallback((nextValue: string) => {
    // During CJK IME composition, update only the local input draft so partial kana/pinyin
    // never triggers live filtering or commits `?q=` to the URL before `compositionend`.
    if (isComposingRef.current) {
      setInputText(nextValue)
      return
    }
    querySourceRef.current = 'input'
    isTypingInPanelRef.current = nextValue.trim().length > 0
    prepareSearchInteraction()
    setInputQuery(normalizeQuotedTokenBoundary(nextValue))
    scheduleRecompute({ immediate: false })
  }, [
    prepareSearchInteraction,
    scheduleRecompute,
    setInputQuery,
  ])

  const handleClearInPanel = useCallback(() => {
    querySourceRef.current = 'input'
    isTypingInPanelRef.current = false
    highlightedSuggestionIndexRef.current = -1
    setHighlightedSuggestionIndex(-1)
    setInputQuery('')
    getHomeNavigationTransaction().clearSearchQuery()
    scheduleRecompute({ immediate: true })
    inputRef.current?.focus({ preventScroll: true })
  }, [scheduleRecompute, setInputQuery])

  const handleClearExternal = useCallback(() => {
    // Move keyboard focus off the closing `.filter-band` before it becomes `inert` / hidden.
    const rootEl = rootRef.current
    if (rootEl && document.activeElement instanceof HTMLElement && rootEl.contains(document.activeElement)) {
      const cornerFind = document.getElementById('corner-find')
      const spineIndex = document.getElementById('spine-index')
      const fallbackTarget = isFocusableVisible(cornerFind)
        ? cornerFind
        : (isFocusableVisible(spineIndex)
            ? spineIndex
            : null)
      fallbackTarget?.focus({ preventScroll: true })
    }
    querySourceRef.current = 'input'
    setInputQuery('')
    getHomeNavigationTransaction().clearSearchQuery()
    scheduleRecompute({ immediate: true })
  }, [scheduleRecompute, setInputQuery])

  const applySuggestionTerm = useCallback((term: string, options: { keepPanelOpen?: boolean } = {}) => {
    prepareSearchInteraction()
    querySourceRef.current = 'input'
    const nextValue = options.keepPanelOpen
      ? applySuggestionToQuery(queryRef.current, term)
      : applySuggestionToQuery(queryRef.current, term).trim()

    if (options.keepPanelOpen) {
      isTypingInPanelRef.current = true
      setInputQuery(nextValue)
      window.requestAnimationFrame(() => {
        const input = inputRef.current
        if (!input)
          return
        const cursor = nextValue.length
        input.setSelectionRange?.(cursor, cursor)
        if (!shouldUseTapLikeFocus()) {
          input.focus({ preventScroll: true })
        }
      })
      scheduleRecompute({ immediate: true })
      return
    }

    setInputQuery(nextValue)
    scheduleRecompute({ immediate: true })
    closeDialog()
  }, [
    closeDialog,
    prepareSearchInteraction,
    scheduleRecompute,
    setInputQuery,
  ])

  const handleFormSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isComposingRef.current || compositionJustEndedRef.current)
      return
    const rawValue = inputRef.current?.value ?? queryRef.current
    const normalized = normalizeQuotedTokenBoundary(rawValue).trim()
    querySourceRef.current = 'input'
    setInputQuery(normalized)
    if (!normalized) {
      getHomeNavigationTransaction().clearSearchQuery()
    }
    scheduleRecompute({ immediate: true })
    closeDialog()
  }, [closeDialog, scheduleRecompute, setInputQuery])

  const handlePickSuggestion = useCallback((term: string) => {
    applySuggestionTerm(term, { keepPanelOpen: false })
  }, [applySuggestionTerm])

  const handlePickBrowseTerm = useCallback((
    event: ReactMouseEvent<HTMLButtonElement>,
    term: string,
  ) => {
    prepareSearchInteraction()
    querySourceRef.current = 'keyword'
    isTypingInPanelRef.current = false
    trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { keyword: term, from: 'all' })

    // Desktop Shift/Cmd/Ctrl-click stacks or toggles AND terms while keeping Find open.
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      const nextValue = toggleBrowseChipInQuery(queryRef.current, term)
      setInputQuery(nextValue)
      if (!nextValue.trim()) {
        getHomeNavigationTransaction().clearSearchQuery()
      }
      if (!shouldUseTapLikeFocus()) {
        window.requestAnimationFrame(() => {
          const input = inputRef.current
          if (!input)
            return
          const cursor = nextValue.length
          input.focus({ preventScroll: true })
          input.setSelectionRange?.(cursor, cursor)
        })
      }
      scheduleRecompute({ immediate: true })
      return
    }

    // Normal click: clicking the sole active browse term clears it; otherwise apply exact-quoted term & close.
    const chipQuery = formatBrowseChipQuery(term).trim()
    if (normalizeQuery(queryRef.current).toLowerCase() === normalizeQuery(chipQuery).toLowerCase()) {
      setInputQuery('')
      getHomeNavigationTransaction().clearSearchQuery()
      scheduleRecompute({ immediate: true })
      closeDialog()
      return
    }

    setInputQuery(chipQuery)
    scheduleRecompute({ immediate: true })
    closeDialog()
  }, [
    closeDialog,
    prepareSearchInteraction,
    scheduleRecompute,
    setInputQuery,
  ])

  const handlePickExample = useCallback((query: string) => {
    prepareSearchInteraction()
    isTypingInPanelRef.current = false
    querySourceRef.current = 'keyword'
    setInputQuery(query.trim())
    trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { from: 'all' })
    scheduleRecompute({ immediate: true })
    closeDialog()
  }, [
    closeDialog,
    prepareSearchInteraction,
    scheduleRecompute,
    setInputQuery,
  ])

  const handleRevealArchived = useCallback(() => {
    setArchivedVisible(true)
    const details = document.getElementById('archived-sec')
    if (details instanceof HTMLDetailsElement) {
      details.open = true
    }
    requestArchivedCharactersVisibility(window, 'visible')
  }, [])

  const handleCompositionStart = useCallback((_event: CompositionEvent<HTMLInputElement>) => {
    if (compositionEndTimerIdRef.current) {
      window.clearTimeout(compositionEndTimerIdRef.current)
      compositionEndTimerIdRef.current = 0
    }
    isComposingRef.current = true
    compositionJustEndedRef.current = false
  }, [])

  const handleCompositionEnd = useCallback((event: CompositionEvent<HTMLInputElement>) => {
    isComposingRef.current = false
    compositionJustEndedRef.current = true
    if (compositionEndTimerIdRef.current) {
      window.clearTimeout(compositionEndTimerIdRef.current)
    }
    // Guard Safari/WebKit where `compositionend` fires on the same turn right before the confirming
    // Enter/Escape `keydown`, so committing an IME candidate never accidentally submits or closes.
    compositionEndTimerIdRef.current = window.setTimeout(() => {
      compositionEndTimerIdRef.current = 0
      compositionJustEndedRef.current = false
    }, 0)

    const finalized = event.currentTarget.value
    querySourceRef.current = 'input'
    isTypingInPanelRef.current = finalized.trim().length > 0
    prepareSearchInteraction()
    setInputQuery(normalizeQuotedTokenBoundary(finalized))
    scheduleRecompute({ immediate: false })
  }, [
    prepareSearchInteraction,
    scheduleRecompute,
    setInputQuery,
  ])

  const handleInputKeyDown = useCallback((event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (
      isImeComposingKeyEvent(event.nativeEvent)
      || isComposingRef.current
      || compositionJustEndedRef.current
    ) {
      return
    }
    if (event.key === 'Escape') {
      // Close native modal dialog on first Escape across browsers (including Chromium search input clear quirk).
      event.preventDefault()
      closeDialog()
      return
    }

    const suggestions = visibleSuggestionsRef.current
    if (suggestions.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const delta = event.key === 'ArrowDown'
          ? 1
          : -1
        setHighlightedSuggestionIndex((prev) => {
          const base = prev < 0
            ? (delta > 0
                ? -1
                : 0)
            : prev
          const next = (base + delta + suggestions.length) % suggestions.length
          highlightedSuggestionIndexRef.current = next
          return next
        })
        return
      }

      if (
        event.key === 'Tab'
        && !event.shiftKey
        && !event.altKey
        && !event.ctrlKey
        && !event.metaKey
      ) {
        const idx = highlightedSuggestionIndexRef.current >= 0
          ? highlightedSuggestionIndexRef.current
          : 0
        const target = suggestions[idx]
        if (target) {
          event.preventDefault()
          applySuggestionTerm(target.term, { keepPanelOpen: true })
        }
        return
      }

      if (event.key === 'Enter' && highlightedSuggestionIndexRef.current >= 0) {
        const target = suggestions[highlightedSuggestionIndexRef.current]
        if (target) {
          event.preventDefault()
          applySuggestionTerm(target.term, { keepPanelOpen: false })
        }
      }
    }
  }, [applySuggestionTerm, closeDialog])

  // Mount lifecycle: bind native <dialog> close/cancel/Safari light-dismiss, keyboard shortcuts,
  // store/URL listeners, and replay any pre-hydration triggers.
  useEffect(() => {
    disposedRef.current = false
    const root = rootRef.current
    const dialog = dialogRef.current
    if (root) {
      root.dataset.searchHydrated = 'true'
    }

    modeRef.current = readCommissionViewMode(window)
    lastObservedUrlRef.current = {
      pathname: window.location.pathname,
      search: window.location.search,
    }
    panelStateRef.current = {
      archivedVisible: isArchivedCharactersVisible(document),
    }

    const initialUrlQuery = getUrlQuerySnapshot()
    if (initialUrlQuery) {
      initialSearchNotifiedRef.current = false
      querySourceRef.current = 'url_query'
      prepareSearchInteraction()
    }

    const onTrackPointerModality = () => {
      lastInputModalityRef.current = 'pointer'
    }
    const onTrackKeyboardModality = (event: KeyboardEvent) => {
      if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta')
        return
      lastInputModalityRef.current = 'keyboard'
    }
    document.addEventListener('pointerdown', onTrackPointerModality, { capture: true, passive: true })
    document.addEventListener('keydown', onTrackKeyboardModality, true)

    const onDialogClose = () => {
      clearDialogEntering()
      setSearchOpen(false)
      const opener = lastOpenerRef.current
      lastOpenerRef.current = null
      const suppressFocusRing = openedByPointerRef.current && lastInputModalityRef.current === 'pointer'
      openedByPointerRef.current = false
      if (isFocusableVisible(opener, window)) {
        restoreFocusToOpener(opener, { suppressFocusRing, doc: document })
      }
    }

    const onDialogCancel = (event: Event) => {
      if (!dialog)
        return
      if (!supportsTopLayerExit(window, document) && event.cancelable) {
        event.preventDefault()
        void closeDialogAnimated(dialog)
      }
    }

    const detachLightDismiss = dialog
      ? attachDialogLightDismissFallback(dialog, {
          contentSelector: '.paper-dialog-inner',
          onDismiss: closeDialog,
        })
      : () => {}

    dialog?.addEventListener('close', onDialogClose)
    dialog?.addEventListener('cancel', onDialogCancel)

    const onOpenPanelEvent = (event: Event) => {
      event.preventDefault()
      const detail = (event as CustomEvent<OpenCommissionSearchPanelDetail | undefined>).detail ?? {}
      openDialog(detail)
    }

    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isImeComposingKeyEvent(event))
        return

      const isModK = (event.metaKey || event.ctrlKey)
        && !event.altKey
        && !event.shiftKey
        && event.key.toLowerCase() === 'k'
      if (isModK) {
        event.preventDefault()
        openDialog({ focusInput: true, focusCursor: 'select', toggle: true })
        return
      }

      if (
        event.key === '/'
        && !event.metaKey
        && !event.ctrlKey
        && !event.altKey
        && !isEditableElement(event.target)
      ) {
        event.preventDefault()
        openDialog({ focusInput: true, focusCursor: 'select', toggle: false })
      }
    }

    const unsubNav = getHomeNavigationTransaction().subscribe((navEvent) => {
      const prev = lastObservedUrlRef.current
      const nextPathname = window.location.pathname
      const nextSearch = window.location.search
      lastObservedUrlRef.current = {
        pathname: nextPathname,
        search: nextSearch,
      }
      if (navEvent.reason === 'hash-only' || navEvent.preserveUncommittedInput) {
        return
      }
      if (navEvent.reason === 'popstate') {
        const nextUrlQuery = navEvent.location.query
        // Skip duplicate recompute if the standalone `onPopState` fallback already applied this exact URL.
        if (
          prev.pathname === nextPathname
          && prev.search === nextSearch
          && modeRef.current === navEvent.location.viewMode
          && queryRef.current === nextUrlQuery
        ) {
          return
        }
        modeRef.current = navEvent.location.viewMode
        if (navEvent.queryChanged || nextUrlQuery !== queryRef.current) {
          querySourceRef.current = 'url_query'
          setInputQuery(nextUrlQuery)
          if (nextUrlQuery)
            prepareSearchInteraction()
        }
        scheduleRecompute({ immediate: true })
      }
    })

    const onPopState = () => {
      const nextPathname = window.location.pathname
      const nextSearch = window.location.search
      const prev = lastObservedUrlRef.current
      lastObservedUrlRef.current = {
        pathname: nextPathname,
        search: nextSearch,
      }
      // Skip hash-only popstate or URLs already applied by `homeNavigationTransaction`.
      if (nextPathname === prev.pathname && nextSearch === prev.search) {
        return
      }
      modeRef.current = readCommissionViewMode(window)
      const nextUrlQuery = getUrlQuerySnapshot()
      if (nextUrlQuery !== queryRef.current) {
        querySourceRef.current = 'url_query'
        setInputQuery(nextUrlQuery)
        if (nextUrlQuery)
          prepareSearchInteraction()
      }
      scheduleRecompute({ immediate: true })
    }

    const onViewModeChange = () => {
      modeRef.current = readCommissionViewMode(window)
      scheduleRecompute({ immediate: true })
    }

    const onArchivedStateChange = (event: Event) => {
      const detail = (event as CustomEvent<{ visibility?: string } | undefined>).detail
      if (detail?.visibility === 'visible' || detail?.visibility === 'hidden') {
        panelStateRef.current = { archivedVisible: detail.visibility === 'visible' }
        scheduleRecompute({ immediate: true })
      }
    }

    let prevListStatus = getHomeUiState().listHydrationStatus
    let prevStoreQuery = getHomeUiState().searchQuery
    let prevStoreViewMode = getHomeUiState().viewMode
    const unsubStore = subscribeHomeUiState(() => {
      const next = getHomeUiState()
      if (next.viewMode !== prevStoreViewMode) {
        prevStoreViewMode = next.viewMode
        modeRef.current = toCommissionViewMode(next.viewMode)
        scheduleRecompute({ immediate: true })
      }
      if (next.searchQuery !== prevStoreQuery) {
        prevStoreQuery = next.searchQuery
        if (next.searchQuery !== queryRef.current) {
          setInputQuery(next.searchQuery)
          scheduleRecompute({ immediate: true })
        }
      }
      if (next.listHydrationStatus !== prevListStatus) {
        prevListStatus = next.listHydrationStatus
        if (next.listHydrationStatus === 'ready') {
          void revalidateLoadedSearchEntries()
        }
        else if (next.listHydrationStatus === 'failed') {
          scheduleRecompute({ immediate: true })
        }
      }
    })

    window.addEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpenPanelEvent)
    document.addEventListener('keydown', onGlobalKeyDown)
    window.addEventListener('popstate', onPopState)
    window.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, onViewModeChange)
    window.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onArchivedStateChange)

    // Replay pre-hydration open/keyword intents queued by HomePage.astro's early-<body>
    // `window.__homePreBootQueue` script or CommissionSearchIsland.astro fallback.
    const htmlDataset = document.documentElement.dataset
    if (htmlDataset.searchPendingKeyword) {
      const pendingKeyword = htmlDataset.searchPendingKeyword
      delete htmlDataset.searchPendingKeyword
      const normalizedPending = formatBrowseChipQuery(pendingKeyword).trim()
      if (normalizedPending) {
        prepareSearchInteraction()
        isTypingInPanelRef.current = false
        querySourceRef.current = 'keyword'
        inputQueryRef.current = normalizedPending
        queryRef.current = normalizedPending
        setSearchQuery(normalizedPending)
        trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { from: 'all' })
      }
    }
    const winQueue = (window as Window & {
      __homePreBootQueue?: {
        searchOpen?: OpenCommissionSearchPanelDetail | null
      }
    }).__homePreBootQueue
    const preBootOpen = winQueue?.searchOpen ?? null
    if (preBootOpen && winQueue) {
      winQueue.searchOpen = null
      delete htmlDataset.searchPendingOpen
      openDialog(preBootOpen)
    }
    else if (htmlDataset.searchPendingOpen) {
      const rawPending = htmlDataset.searchPendingOpen
      delete htmlDataset.searchPendingOpen
      try {
        const parsed = JSON.parse(rawPending) as OpenCommissionSearchPanelDetail
        openDialog(parsed)
      }
      catch {
        openDialog({ focusInput: false })
      }
    }

    scheduleRecompute({ immediate: true })

    return () => {
      disposedRef.current = true
      if (recomputeTimerIdRef.current) {
        window.clearTimeout(recomputeTimerIdRef.current)
        recomputeTimerIdRef.current = 0
      }
      if (recomputeRafIdRef.current) {
        window.cancelAnimationFrame(recomputeRafIdRef.current)
        recomputeRafIdRef.current = 0
      }
      if (compositionEndTimerIdRef.current) {
        window.clearTimeout(compositionEndTimerIdRef.current)
        compositionEndTimerIdRef.current = 0
      }
      clearDialogEntering()
      fuseHydrationHandleRef.current?.cancel()
      fuseHydrationHandleRef.current = null
      detachLightDismiss()
      dialog?.removeEventListener('close', onDialogClose)
      dialog?.removeEventListener('cancel', onDialogCancel)
      document.removeEventListener('pointerdown', onTrackPointerModality, true)
      document.removeEventListener('keydown', onTrackKeyboardModality, true)
      window.removeEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpenPanelEvent)
      document.removeEventListener('keydown', onGlobalKeyDown)
      window.removeEventListener('popstate', onPopState)
      window.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, onViewModeChange)
      window.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onArchivedStateChange)
      unsubNav()
      unsubStore()
      if (root) {
        delete root.dataset.searchHydrated
      }
    }
  }, [
    clearDialogEntering,
    closeDialog,
    openDialog,
    prepareSearchInteraction,
    revalidateLoadedSearchEntries,
    scheduleRecompute,
    setInputQuery,
  ])

  const hasActiveFilter = Boolean(normalizeQuery(activeQuery))
  const liveMatchHint = panelView.hasQuery && panelView.matchedCount !== undefined
    ? controls.formatMatchCount(panelView.matchedCount)
    : ''
  const filterCountLabel = hasActiveFilter && activeMatchedCount !== undefined
    ? controls.formatMatchCount(activeMatchedCount)
    : ''
  const showHiddenArchivedInBand = hasActiveFilter
    && hiddenArchivedCount > 0
    && activeViewMode === 'character'
  const showFilterBand = hasActiveFilter || panelView.hasIndexError || isListHydrationFailed

  const [closingBandSnapshot, setClosingBandSnapshot] = useState<FilterBandSnapshot | null>(null)
  const prevShowFilterBandRef = useRef(showFilterBand)
  const lastBandSnapshotRef = useRef<FilterBandSnapshot | null>(null)
  const lastBandHeightRef = useRef(0)

  if (showFilterBand) {
    lastBandSnapshotRef.current = {
      hasActiveFilter,
      activeQuery,
      filterCountLabel,
      showHiddenArchivedInBand,
      hiddenArchivedCount,
      hasIndexError: panelView.hasIndexError,
      isListHydrationFailed,
    }
  }

  useIsomorphicLayoutEffect(() => {
    const wasShowing = prevShowFilterBandRef.current
    prevShowFilterBandRef.current = showFilterBand
    const rootEl = rootRef.current
    if (!rootEl)
      return

    if (showFilterBand) {
      rootEl.style.removeProperty('--filter-band-exit-offset')
      // Measure only on visibility / structural row transitions (never per keystroke while typing).
      const measuredHeight = rootEl.getBoundingClientRect().height
      if (measuredHeight > 0) {
        lastBandHeightRef.current = measuredHeight
      }
      setClosingBandSnapshot(prev => (prev !== null
        ? null
        : prev))
      return
    }

    if (!wasShowing)
      return

    // Use the height captured while content was still mounted & visible (never re-measure an
    // emptied or `display: none` container after `showFilterBand` flipped false).
    const cachedHeight = lastBandHeightRef.current
    const canAnimateExit = !prefersReducedMotion(window)
      && typeof rootEl.getAnimations === 'function'
      && cachedHeight > 0
      && lastBandSnapshotRef.current !== null

    if (!canAnimateExit) {
      rootEl.style.removeProperty('--filter-band-exit-offset')
      lastBandHeightRef.current = 0
      setClosingBandSnapshot(prev => (prev !== null
        ? null
        : prev))
      return
    }

    // Offset the band's layout height synchronously at t=0 so the exit fade stays visible
    // over 180ms without causing a secondary vertical jump when `display: none` applies.
    rootEl.style.setProperty('--filter-band-exit-offset', `${-Math.round(cachedHeight)}px`)
    setClosingBandSnapshot(lastBandSnapshotRef.current)
  }, [
    showFilterBand,
    showHiddenArchivedInBand,
    panelView.hasIndexError,
    isListHydrationFailed,
  ])

  useEffect(() => {
    if (!showFilterBand)
      return
    const rootEl = rootRef.current
    if (!rootEl || typeof ResizeObserver !== 'function')
      return
    const observer = new ResizeObserver(() => {
      const measuredHeight = rootEl.getBoundingClientRect().height
      if (measuredHeight > 0) {
        lastBandHeightRef.current = measuredHeight
      }
    })
    observer.observe(rootEl)
    return () => observer.disconnect()
  }, [showFilterBand])

  useEffect(() => {
    if (closingBandSnapshot === null)
      return
    const rootEl = rootRef.current
    if (!rootEl) {
      setClosingBandSnapshot(null)
      return
    }

    let cancelled = false
    let rafId = 0
    let timerId: ReturnType<typeof setTimeout> | null = null

    const finishExit = () => {
      if (cancelled)
        return
      cancelled = true
      rootEl.style.removeProperty('--filter-band-exit-offset')
      setClosingBandSnapshot(null)
    }

    rafId = window.requestAnimationFrame(() => {
      if (cancelled)
        return
      const anims = typeof rootEl.getAnimations === 'function'
        ? rootEl.getAnimations()
        : []
      if (anims.length === 0) {
        finishExit()
        return
      }
      timerId = setTimeout(finishExit, FILTER_BAND_EXIT_FALLBACK_MS)
      void Promise.allSettled(anims.map(anim => anim.finished)).then(finishExit)
    })

    return () => {
      cancelled = true
      if (rafId) {
        window.cancelAnimationFrame(rafId)
      }
      if (timerId !== null) {
        clearTimeout(timerId)
      }
    }
  }, [closingBandSnapshot])

  const isBandClosing = !showFilterBand && closingBandSnapshot !== null
  const isBandActive = showFilterBand || isBandClosing
  const renderedBand = isBandClosing
    ? closingBandSnapshot
    : {
        hasActiveFilter,
        activeQuery,
        filterCountLabel,
        showHiddenArchivedInBand,
        hiddenArchivedCount,
        hasIndexError: panelView.hasIndexError,
        isListHydrationFailed,
      }

  return (
    <>
      <div
        ref={rootRef}
        id="commission-search"
        className="filter-band"
        data-active={isBandActive
          ? 'true'
          : 'false'}
        data-closing={isBandClosing
          ? 'true'
          : undefined}
        aria-hidden={isBandClosing
          ? 'true'
          : undefined}
        inert={isBandClosing}
        role="status"
        aria-live="polite"
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          {renderedBand.hasActiveFilter && (
            <button
              type="button"
              id="filter-q"
              tabIndex={isBandClosing
                ? -1
                : undefined}
              style={{ fontFamily: 'var(--font-serif)', fontWeight: 500 }}
              onClick={event => openDialog({
                focusInput: true,
                focusCursor: 'end',
                triggerEl: event.currentTarget,
              })}
            >
              {renderedBand.activeQuery}
            </button>
          )}
          {renderedBand.filterCountLabel && (
            <span className="num" id="filter-count" style={{ color: 'var(--mist)' }}>
              {renderedBand.filterCountLabel}
            </span>
          )}
          {renderedBand.showHiddenArchivedInBand && (
            <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.5rem' }}>
              <span style={{ color: 'var(--mist)' }}>
                {controls.formatHiddenArchivedResultsNotice(renderedBand.hiddenArchivedCount)}
              </span>
              <button
                type="button"
                id="reveal-arch-btn"
                tabIndex={isBandClosing
                  ? -1
                  : undefined}
                style={{ color: 'var(--water)' }}
                onClick={handleRevealArchived}
              >
                {revealArchivedLabel}
              </button>
            </span>
          )}
          {!renderedBand.hasActiveFilter && renderedBand.hasIndexError && (
            <span style={{ color: 'var(--mist)' }}>{controls.searchIndexLoadFailed}</span>
          )}
          {!renderedBand.hasActiveFilter && !renderedBand.hasIndexError && renderedBand.isListHydrationFailed && (
            <span style={{ color: 'var(--mist)' }}>{controls.listHydrationFailed}</span>
          )}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.75rem' }}>
          {renderedBand.hasIndexError && (
            <button
              type="button"
              tabIndex={isBandClosing
                ? -1
                : undefined}
              style={{ color: 'var(--water)', minBlockSize: '36px' }}
              onClick={() => requestSearchIndex({ retry: true })}
            >
              {controls.retrySearchIndex}
            </button>
          )}
          {renderedBand.isListHydrationFailed && (
            <button
              type="button"
              tabIndex={isBandClosing
                ? -1
                : undefined}
              style={{ color: 'var(--water)', minBlockSize: '36px' }}
              onClick={retryListHydration}
            >
              {controls.retrySearchIndex}
            </button>
          )}
          {renderedBand.hasActiveFilter && (
            <button
              type="button"
              id="clear-q-btn"
              tabIndex={isBandClosing
                ? -1
                : undefined}
              style={{ color: 'var(--mist)', minBlockSize: '36px' }}
              onClick={handleClearExternal}
            >
              {clearLabel}
            </button>
          )}
        </div>
      </div>

      <p ref={liveRef} id="search-live-region" className="sr-only" role="status" aria-live="polite" />

      <SearchSpotlightDialog
        dialogRef={dialogRef}
        inputRef={inputRef}
        dialogHeading={findHeading}
        closeLabel={closeLabel}
        clearLabel={clearLabel}
        artistsLabel={artistsLabel}
        tagsLabel={tagsLabel}
        charactersLabel={charactersLabel}
        syntaxTitle={syntaxTitle}
        syntaxExamples={syntaxExamples}
        revealArchivedLabel={revealArchivedLabel}
        controls={controls}
        inputText={inputText}
        liveMatchHint={liveMatchHint}
        highlightedSuggestionIndex={highlightedSuggestionIndex}
        panelView={panelView}
        isListHydrationFailed={isListHydrationFailed}
        artistItems={artistIndexItems}
        tagItems={tagIndexItems}
        characterItems={localizedCharacterItems}
        onRequestClose={closeDialog}
        onFormSubmit={handleFormSubmit}
        onInputChange={handleInputChange}
        onPrepareSearchInteraction={prepareSearchInteraction}
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        onInputKeyDown={handleInputKeyDown}
        onClearInPanel={handleClearInPanel}
        onPickSuggestion={handlePickSuggestion}
        onPickBrowseTerm={handlePickBrowseTerm}
        onPickExample={handlePickExample}
        onRevealArchived={handleRevealArchived}
        onRetryListHydration={retryListHydration}
        onRetrySearchIndex={() => requestSearchIndex({ retry: true })}
        onRetryFuseHydration={retryFuseHydration}
      />
    </>
  )
}

import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type {
  CommissionSearchEntrySource,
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
  SearchIndexCountItem,
  SearchSpotlightDialogView,
  SearchSyntaxExample,
  SpotlightKeywordBrowseArtists,
  SpotlightKeywordBrowseSection,
} from '@features/home/search/SearchSpotlightDialog'
import type { SearchIndexStatus } from '@features/home/store/homeUiStore'
import type { OpenCommissionSearchPanelDetail } from '@lib/navigation/jumpToCommissionSearch'
import type { CompositionEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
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
  buildPopularKeywordPoolFromEntries,
  getCachedHomeSearchEntries,
  loadHomeSearchEntriesSafe,
  retryHomeSearchEntries,
  revalidateHomeSearchEntries,
} from '@features/home/search/commissionSearchDeferred'
import {
  buildSearchIndex,
  computeFeaturedKeywordChips,
} from '@features/home/search/commissionSearchIndex'
import {
  computeSearchModel,
  createSearchUsageTracker,
  getUrlQuerySnapshot,
  normalizeAutoShownArchivedQuery,
  startSearchIndexFuseHydration,
} from '@features/home/search/commissionSearchModel'
import {
  attachDialogLightDismissFallback,
  closeDialogAnimated,
  supportsTopLayerExit,
} from '@features/home/search/paperDialogTransition'
import {
  extractActivePositiveTerms,
  isEditableElement,
  isFocusableVisible,
  isImeComposingKeyEvent,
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
  collapseAliasKeywordVariants,
  getPopularKeywordBatch,
  MAX_VISIBLE_POPULAR_KEYWORDS,
  normalizeQuery,
} from '@lib/search/index'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

const RECOMPUTE_DEBOUNCE_MS = 100
const DIALOG_ENTER_STAGGER_WINDOW_MS = 420

const FALLBACK_SYNTAX_EXAMPLES: Record<'en' | 'zh-tw' | 'ja', readonly SearchSyntaxExample[]> = {
  'en': [
    { query: 'Lucia dress', desc: 'AND (space)' },
    { query: 'Lucia | Kanaut', desc: 'OR (|)' },
    { query: 'Lucia !chibi', desc: 'Exclude (!)' },
  ],
  'zh-tw': [
    { query: 'Lucia dress', desc: '同時符合（空格）' },
    { query: 'Lucia | Kanaut', desc: '任一符合（|）' },
    { query: 'Lucia !chibi', desc: '排除條件（!）' },
  ],
  'ja': [
    { query: 'Lucia dress', desc: 'AND（スペース）' },
    { query: 'Lucia | Kanaut', desc: 'OR（|）' },
    { query: 'Lucia !chibi', desc: '除外（!）' },
  ],
}

const FALLBACK_AFTERLIGHT_LABELS: Record<'en' | 'zh-tw' | 'ja', {
  find: string
  index: string
  close: string
  clear: string
  popular: string
  characters: string
  artists: string
  syntaxTitle: string
  revealArchived: string
}> = {
  'en': {
    find: 'Find',
    index: 'Index',
    close: 'Close',
    clear: 'Clear',
    popular: 'Popular',
    characters: 'Characters',
    artists: 'Artists',
    syntaxTitle: 'Search syntax',
    revealArchived: 'Show archived',
  },
  'zh-tw': {
    find: '搜尋',
    index: '目錄',
    close: '關閉',
    clear: '清除',
    popular: '常用關鍵字',
    characters: '角色',
    artists: '繪師',
    syntaxTitle: '搜尋語法',
    revealArchived: '顯示停更角色',
  },
  'ja': {
    find: '探す',
    index: '目録',
    close: '閉じる',
    clear: 'クリア',
    popular: 'よく使われるタグ',
    characters: 'キャラクター',
    artists: '絵師',
    syntaxTitle: '検索のヒント',
    revealArchived: '停止中を表示',
  },
}

const EMPTY_PANEL_VIEW: SearchSpotlightDialogView = {
  shouldShowSuggestions: false,
  suggestionViewModels: [],
  shouldShowHiddenArchivedNotice: false,
  hiddenArchivedNoticeMessage: '',
  visibleStatusMessage: '',
  showEmptyHint: false,
  hasIndexError: false,
  hasFuseError: false,
  canRetryFuse: false,
  hasInputText: false,
  hasQuery: false,
  matchedCount: undefined,
  activePositiveTerms: new Set(),
}

export type KeywordBrowseSection = SpotlightKeywordBrowseSection
export type KeywordBrowseArtists = SpotlightKeywordBrowseArtists

export interface SearchSpotlightIslandProps {
  locale?: string
  viewMode?: CommissionViewMode
  featuredKeywords?: string[]
  suggestionAliasGroups?: SearchSuggestionAliasGroup[]
  characterIndexItems?: SearchIndexCountItem[]
  artistIndexItems?: SearchIndexCountItem[]
  keywordBrowseCharactersLabel?: string
  keywordBrowseSections?: KeywordBrowseSection[]
  keywordBrowseArtists?: KeywordBrowseArtists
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
  featuredKeywords = [],
  suggestionAliasGroups = [],
  characterIndexItems,
  artistIndexItems,
  keywordBrowseCharactersLabel,
  keywordBrowseSections = [],
  keywordBrowseArtists,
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
  const fallbackLabels = FALLBACK_AFTERLIGHT_LABELS[activeLocale]

  const findHeading = storeMessages?.controls.find ?? fallbackLabels.find
  const indexHeading = storeMessages?.controls.index ?? fallbackLabels.index
  const closeLabel = storeMessages?.controls.close ?? controls.closeSearchPanel
  const clearLabel = controls.clear
  const popularLabel = controls.popular
  const charactersLabel = storeMessages?.controls.browseCharacters
    ?? keywordBrowseCharactersLabel
    ?? fallbackLabels.characters
  const artistsLabel = storeMessages?.controls.browseArtists
    ?? keywordBrowseArtists?.label
    ?? fallbackLabels.artists
  const syntaxTitle = controls.syntaxTitle
  const revealArchivedLabel = controls.revealArchived
  const syntaxExamples: readonly SearchSyntaxExample[] = controls.syntaxExamples.length > 0
    ? controls.syntaxExamples
    : FALLBACK_SYNTAX_EXAMPLES[activeLocale]

  const featuredKeywordBatch = useMemo(
    () => computeFeaturedKeywordChips(featuredKeywords, suggestionAliasGroups),
    [featuredKeywords, suggestionAliasGroups],
  )
  const hasFeaturedKeywords = featuredKeywordBatch.length > 0

  const resolvedCharacterItems = useMemo<SearchIndexCountItem[]>(() => {
    if (characterIndexItems && characterIndexItems.length > 0)
      return characterIndexItems
    const items: SearchIndexCountItem[] = []
    for (const section of keywordBrowseSections) {
      for (const group of section.groups) {
        items.push({ name: group.character, count: 0 })
      }
    }
    return items
  }, [characterIndexItems, keywordBrowseSections])

  const resolvedArtistItems = useMemo<SearchIndexCountItem[]>(() => {
    if (artistIndexItems && artistIndexItems.length > 0)
      return artistIndexItems
    if (keywordBrowseArtists && keywordBrowseArtists.creators.length > 0) {
      return keywordBrowseArtists.creators.map(name => ({ name, count: 0 }))
    }
    return []
  }, [artistIndexItems, keywordBrowseArtists])

  // UI state
  const [dialogMode, setDialogMode] = useState<'find' | 'index'>('find')
  const [inputText, setInputText] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [activeMatchedCount, setActiveMatchedCount] = useState<number | undefined>(undefined)
  const [hiddenArchivedCount, setHiddenArchivedCount] = useState(0)
  const [popularKeywords, setPopularKeywords] = useState<string[]>(featuredKeywordBatch)
  const [panelView, setPanelView] = useState<SearchSpotlightDialogView>(EMPTY_PANEL_VIEW)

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
  const searchIndexRef = useRef<SearchIndex | null>(null)
  const querySourceRef = useRef<SearchQuerySource>('url_query')
  const popularKeywordPoolRef = useRef<string[] | null>(null)
  const modeRef = useRef<CommissionViewMode>(initialViewMode)
  const panelStateRef = useRef<PanelLoadedState>({ archivedVisible: false })
  const initialSearchNotifiedRef = useRef(true)
  const indexStatusRef = useRef<SearchIndexStatus>('idle')
  const fuseStatusRef = useRef<FuseHydrationStatus>('idle')
  const autoShownArchivedQueryRef = useRef<string | null>(null)
  const lastScheduledAddressQueryRef = useRef('')
  const hasPendingUnverifiedFallbackRef = useRef(false)
  const searchIndexRequestSeqRef = useRef(0)
  const lastAnnouncedStatusRef = useRef('')
  const lastOpenerRef = useRef<HTMLElement | null>(null)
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

  const applyLoadedEntries = useCallback((entries: CommissionSearchEntrySource[]) => {
    externalEntriesRef.current = entries
    searchIndexRef.current = buildSearchIndex(entries)
    fuseStatusRef.current = 'idle'
    fuseHydrationHandleRef.current?.cancel()
    fuseHydrationHandleRef.current = null
    popularKeywordPoolRef.current = hasFeaturedKeywords
      ? null
      : buildPopularKeywordPoolFromEntries(entries)
    updateIndexStatus('ready')
    scheduleRecomputeRef.current({ immediate: true })
  }, [hasFeaturedKeywords, updateIndexStatus])

  const revalidateLoadedSearchEntries = useCallback(async (
    provisionalEntries?: CommissionSearchEntrySource[],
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
          applyLoadedEntries(provisionalEntries)
          return
        }
        if (hasPendingUnverifiedFallbackRef.current) {
          hasPendingUnverifiedFallbackRef.current = false
          const cached = getCachedHomeSearchEntries()
          if (cached) {
            applyLoadedEntries(cached)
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
          applyLoadedEntries(provisionalEntries)
          return
        }
        if (hasPendingUnverifiedFallbackRef.current) {
          hasPendingUnverifiedFallbackRef.current = false
          const verifiedEntries = getCachedHomeSearchEntries()
          if (verifiedEntries) {
            applyLoadedEntries(verifiedEntries)
            return
          }
        }
        scheduleRecomputeRef.current({ immediate: true })
        return
      }
      console.error(revalidation.error)
      hasPendingUnverifiedFallbackRef.current = false
      externalEntriesRef.current = null
      searchIndexRef.current = null
      popularKeywordPoolRef.current = null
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
            void revalidateLoadedSearchEntries(result.entries)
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
        applyLoadedEntries(result.entries)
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

  const computePopularKeywords = useCallback((): string[] => {
    if (hasFeaturedKeywords)
      return featuredKeywordBatch

    if (popularKeywordPoolRef.current === null) {
      popularKeywordPoolRef.current = externalEntriesRef.current
        ? buildPopularKeywordPoolFromEntries(externalEntriesRef.current)
        : []
    }
    const collapsed = collapseAliasKeywordVariants(popularKeywordPoolRef.current, suggestionAliasGroups, 0)
    return getPopularKeywordBatch(collapsed, 0, MAX_VISIBLE_POPULAR_KEYWORDS)
  }, [featuredKeywordBatch, hasFeaturedKeywords, suggestionAliasGroups])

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

    const nextPopularKeywords = computePopularKeywords()
    setPopularKeywords((prev) => {
      if (prev.length === nextPopularKeywords.length && prev.every((k, i) => k === nextPopularKeywords[i]))
        return prev
      return nextPopularKeywords
    })

    const model = computeSearchModel({
      query: queryRef.current,
      mode: modeRef.current,
      panelState: panelStateRef.current,
      searchIndex: searchIndexRef.current ?? undefined,
      externalEntries: externalEntriesRef.current ?? undefined,
      indexStatus: indexStatusRef.current,
      fuseStatus: fuseStatusRef.current,
      shouldWarmFuse: shouldWarmFuseRef.current,
      isSuggestionPanelDismissed: false,
      autoShownArchivedQuery: autoShownArchivedQueryRef.current,
      controls,
      suggestionAliasGroups,
      querySource: querySourceRef.current,
    })

    if (model.shouldResetAutoShownArchived) {
      autoShownArchivedQueryRef.current = null
    }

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

    const shouldAutoRevealArchived = !listFailed && model.shouldAutoShowArchived
    if (shouldAutoRevealArchived) {
      autoShownArchivedQueryRef.current = normalizeAutoShownArchivedQuery(queryRef.current)
      setArchivedVisible(true)
      requestArchivedCharactersVisibility(window, 'visible')
    }

    if (listFailed) {
      clearSearchProjection()
    }
    else {
      setSearchProjection({
        matchedPublicIds: shouldAutoRevealArchived
          ? null
          : model.matchedPublicIds,
        visibleSectionIds: shouldAutoRevealArchived
          ? null
          : model.visibleSectionIds,
        hasActiveSearch: shouldAutoRevealArchived
          ? false
          : model.hasActiveSearch,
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
    const showEmptyHint = !model.hasIndexError
      && !model.isDegradedFuseResult
      && !listFailed
      && model.hasQuery
      && model.indexStatus === 'ready'
      && model.visibleMatchedCount === 0
      && model.hiddenArchivedMatchedCount === 0

    setPanelView({
      shouldShowSuggestions: model.shouldShowSuggestionPanel && model.suggestionViewModels.length > 0,
      suggestionViewModels: model.suggestionViewModels,
      shouldShowHiddenArchivedNotice: model.shouldShowHiddenArchivedNotice,
      hiddenArchivedNoticeMessage: model.hiddenArchivedNoticeMessage,
      visibleStatusMessage: model.visibleStatusMessage,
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
    computePopularKeywords,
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

    const explicitTrigger = detail.triggerEl instanceof HTMLElement && !dialog.contains(detail.triggerEl)
      ? detail.triggerEl
      : null
    const activeEl = document.activeElement
    const fallbackTrigger = activeEl instanceof HTMLElement && !dialog.contains(activeEl)
      ? activeEl
      : null
    const resolvedOpener = explicitTrigger ?? fallbackTrigger
    if (resolvedOpener) {
      lastOpenerRef.current = resolvedOpener
    }

    // Split focus cleanly:
    // - `focusInput: false` (Index button / desktop spine 147) opens dialog & focuses dialog container (NO mobile keyboard pop!)
    // - `focusInput: true` (Find button / Cmd+K / `/`) opens dialog & focuses underline <input type="search">!
    const shouldFocusInput = detail.focusInput === true
    setDialogMode(shouldFocusInput
      ? 'find'
      : 'index')
    setInputText(queryRef.current)
    prepareSearchInteraction()
    clearDialogEntering()
    dialog.dataset.entering = 'true'
    openNativeModalDialog(dialog)
    enterTimerIdRef.current = window.setTimeout(() => {
      enterTimerIdRef.current = 0
      delete dialog.dataset.entering
    }, DIALOG_ENTER_STAGGER_WINDOW_MS)
    setSearchOpen(true)

    if (shouldFocusInput) {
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
      dialog.focus({ preventScroll: true })
    }
  }, [clearDialogEntering, closeDialog, prepareSearchInteraction])

  const handleInputChange = useCallback((nextValue: string) => {
    // During CJK IME composition, update only the local input draft so partial kana/pinyin
    // never triggers live filtering or commits `?q=` to the URL before `compositionend`.
    if (isComposingRef.current) {
      setInputText(nextValue)
      return
    }
    querySourceRef.current = 'input'
    prepareSearchInteraction()
    setInputQuery(nextValue)
    scheduleRecompute({ immediate: false })
  }, [
    prepareSearchInteraction,
    scheduleRecompute,
    setInputQuery,
  ])

  const handleClearInPanel = useCallback(() => {
    querySourceRef.current = 'input'
    setInputQuery('')
    getHomeNavigationTransaction().clearSearchQuery()
    scheduleRecompute({ immediate: true })
    inputRef.current?.focus({ preventScroll: true })
  }, [scheduleRecompute, setInputQuery])

  const handleClearExternal = useCallback(() => {
    querySourceRef.current = 'input'
    setInputQuery('')
    getHomeNavigationTransaction().clearSearchQuery()
    scheduleRecompute({ immediate: true })
  }, [scheduleRecompute, setInputQuery])

  const handleFormSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isComposingRef.current || compositionJustEndedRef.current)
      return
    const trimmed = (inputRef.current?.value ?? queryRef.current).trim()
    querySourceRef.current = 'input'
    setInputQuery(trimmed)
    if (!trimmed) {
      getHomeNavigationTransaction().clearSearchQuery()
    }
    scheduleRecompute({ immediate: true })
    closeDialog()
  }, [closeDialog, scheduleRecompute, setInputQuery])

  const handlePickTerm = useCallback((term: string, source: 'keyword' | 'input') => {
    prepareSearchInteraction()
    const nextValue = source === 'input'
      ? applySuggestionToQuery(queryRef.current, term).trim()
      : term
    querySourceRef.current = source
    setInputQuery(nextValue)
    if (source === 'keyword') {
      trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { from: 'all' })
    }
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
    prepareSearchInteraction()
    setInputQuery(finalized)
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
    }
  }, [closeDialog])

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
    else if (!hasFeaturedKeywords) {
      requestSearchIndex()
    }

    const onDialogClose = () => {
      clearDialogEntering()
      setSearchOpen(false)
      const opener = lastOpenerRef.current
      lastOpenerRef.current = null
      if (isFocusableVisible(opener, window)) {
        opener.focus({ preventScroll: true })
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
      lastObservedUrlRef.current = {
        pathname: window.location.pathname,
        search: window.location.search,
      }
      if (navEvent.reason === 'hash-only' || navEvent.preserveUncommittedInput) {
        return
      }
      if (navEvent.reason === 'popstate') {
        modeRef.current = navEvent.location.viewMode
        const nextUrlQuery = navEvent.location.query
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
      // Pure hash-only popstate (same pathname & search): preserve uncommitted search drafts.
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
      handlePickTerm(pendingKeyword, 'keyword')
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
    handlePickTerm,
    hasFeaturedKeywords,
    openDialog,
    prepareSearchInteraction,
    requestSearchIndex,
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

  return (
    <>
      <div
        ref={rootRef}
        id="commission-search"
        className="filter-band"
        data-active={showFilterBand
          ? 'true'
          : 'false'}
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
          {hasActiveFilter && (
            <button
              type="button"
              id="filter-q"
              style={{ fontFamily: 'var(--font-serif)', fontWeight: 500 }}
              onClick={event => openDialog({
                focusInput: true,
                focusCursor: 'select',
                triggerEl: event.currentTarget,
              })}
            >
              {activeQuery}
            </button>
          )}
          {filterCountLabel && (
            <span className="num" id="filter-count" style={{ color: 'var(--mist)' }}>
              {filterCountLabel}
            </span>
          )}
          {showHiddenArchivedInBand && (
            <button
              type="button"
              id="reveal-arch-btn"
              style={{ color: 'var(--water)', textDecoration: 'underline', textUnderlineOffset: '4px' }}
              onClick={handleRevealArchived}
            >
              {`${controls.formatHiddenArchivedResultsNotice(hiddenArchivedCount)} (${revealArchivedLabel})`}
            </button>
          )}
          {!hasActiveFilter && panelView.hasIndexError && (
            <span style={{ color: 'var(--mist)' }}>{controls.searchIndexLoadFailed}</span>
          )}
          {!hasActiveFilter && !panelView.hasIndexError && isListHydrationFailed && (
            <span style={{ color: 'var(--mist)' }}>{controls.listHydrationFailed}</span>
          )}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.75rem' }}>
          {panelView.hasIndexError && (
            <button
              type="button"
              style={{ color: 'var(--water)', minBlockSize: '36px' }}
              onClick={() => requestSearchIndex({ retry: true })}
            >
              {controls.retrySearchIndex}
            </button>
          )}
          {isListHydrationFailed && (
            <button
              type="button"
              style={{ color: 'var(--water)', minBlockSize: '36px' }}
              onClick={retryListHydration}
            >
              {controls.retrySearchIndex}
            </button>
          )}
          {hasActiveFilter && (
            <button
              type="button"
              id="clear-q-btn"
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
        dialogHeading={dialogMode === 'index'
          ? indexHeading
          : findHeading}
        closeLabel={closeLabel}
        clearLabel={clearLabel}
        popularLabel={popularLabel}
        charactersLabel={charactersLabel}
        artistsLabel={artistsLabel}
        syntaxTitle={syntaxTitle}
        syntaxExamples={syntaxExamples}
        revealArchivedLabel={revealArchivedLabel}
        controls={controls}
        inputText={inputText}
        liveMatchHint={liveMatchHint}
        panelView={panelView}
        isListHydrationFailed={isListHydrationFailed}
        popularKeywords={popularKeywords}
        characterItems={resolvedCharacterItems}
        artistItems={resolvedArtistItems}
        onRequestClose={closeDialog}
        onFormSubmit={handleFormSubmit}
        onInputChange={handleInputChange}
        onPrepareSearchInteraction={prepareSearchInteraction}
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        onInputKeyDown={handleInputKeyDown}
        onClearInPanel={handleClearInPanel}
        onPickTerm={handlePickTerm}
        onRevealArchived={handleRevealArchived}
        onRetryListHydration={retryListHydration}
        onRetrySearchIndex={() => requestSearchIndex({ retry: true })}
        onRetryFuseHydration={retryFuseHydration}
      />
    </>
  )
}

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
  SuggestionViewModel,
} from '@features/home/search/commissionSearchModel'
import type { SearchIndexStatus } from '@features/home/store/homeUiStore'
import type { KeywordBrowseGroup } from '@lib/home/keywordBrowseGroups'
import type { OpenCommissionSearchPanelDetail } from '@lib/navigation/jumpToCommissionSearch'
import type { SuggestionTokenOperator } from '@lib/search/index'
import type { CompositionEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react'
import { Badge } from '@commission-index/ui/badge'
import { Button } from '@commission-index/ui/button'
import { cn } from '@commission-index/ui/cn'
import {
  Combobox,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@commission-index/ui/combobox'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogPopup,
  DialogPortal,
  DialogViewport,
} from '@commission-index/ui/dialog'
import { Toggle } from '@commission-index/ui/toggle'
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
import { STYLES } from '@features/home/nav/hamburger/constants'
import { createSpotlightTransition } from '@features/home/search/browsePopoverClose'
import {
  buildPopularKeywordPoolFromEntries,
  getCachedHomeSearchEntries,
  isHomeSearchEntriesUnverifiedFallback,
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
  LOAD_ARCHIVED_COMMAND_VALUE,
  normalizeAutoShownArchivedQuery,
  startSearchIndexFuseHydration,
} from '@features/home/search/commissionSearchModel'
import { createSearchBarTransition } from '@features/home/search/searchBarTransition'
import {
  extractActivePositiveTerms,
  formatBrowseChipQuery,
  isAppleDesktopPlatform,
  isEditableElement,
  isFocusableVisible,
  isImeComposingKeyEvent,
  resolveOperatorBadge,
  shouldUseTapLikeFocus,
  toggleBrowseChipInQuery,
} from '@features/home/search/searchQueryHelpers'
import {
  clearSearchProjection,
  getHomeUiState,
  setArchivedVisible,
  setMobileMenuOpen,
  setSearchIndexStatus,
  setSearchOpen,
  setSearchProjection,
  setSearchQuery,
  subscribeHomeUiState,
  toCommissionViewMode,
  useHomeUiState,
} from '@features/home/store/homeUiStore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import { injectLazyStyleOnce } from '@lib/dom/injectLazyStyle'
import { getHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import {
  OPEN_COMMISSION_SEARCH_PANEL_EVENT,
  openCommissionSearchPanel,
} from '@lib/navigation/jumpToCommissionSearch'
import {
  applySuggestionToQuery,
  collapseAliasKeywordVariants,
  getPopularKeywordBatch,
  MAX_VISIBLE_POPULAR_KEYWORDS,
  normalizeQuery,
  normalizeQuotedTokenBoundary,
} from '@lib/search/index'
import { IconSearch, IconX } from '@tabler/icons-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import searchSpotlightCss from './searchSpotlight.css?inline'

// Inject Spotlight modal & mobile browse sheet CSS synchronously when this lazy island loads on the
// client so closed-modal rules (~10 KB) stay out of SSR <head> with zero extra RTT or FOUC.
if (typeof window !== 'undefined') {
  injectLazyStyleOnce('search-spotlight', searchSpotlightCss)
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

const subscribeNoop = () => () => {}

function getShortcutLabelClient() {
  return isAppleDesktopPlatform()
    ? '⌘K'
    : 'Ctrl K'
}

function getShortcutLabelServer() {
  return '⌘K'
}

const DESKTOP_PANEL_QUERY = '(min-width: 48rem)'
const RECOMPUTE_DEBOUNCE_MS = 100

const FOCUS_OUTLINE_CLASS
  = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400'

const BADGE_CLASS = [
  'shrink-0 rounded-sm border border-gray-300/90',
  'bg-gray-100/85 px-1 py-0.5 text-[10px] leading-none',
  'tracking-[0.06em] text-gray-600',
  'dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300',
].join(' ')

const SUGGESTION_ITEM_CLASS = [
  'relative flex cursor-pointer items-center rounded-lg px-3 py-2 text-sm text-gray-700 select-none',
  'hover:bg-gray-900/6 data-[highlighted]:bg-gray-900/6 data-[highlighted]:text-gray-900',
  'dark:text-gray-300 dark:hover:bg-white/10 dark:data-[highlighted]:bg-white/10 dark:data-[highlighted]:text-white',
].join(' ')

export interface KeywordBrowseSection {
  kind?: 'active' | 'archived'
  label: string
  groups: KeywordBrowseGroup[]
}

export interface KeywordBrowseArtists {
  label: string
  creators: string[]
}

export interface SearchSpotlightIslandProps {
  locale?: string
  viewMode?: CommissionViewMode
  featuredKeywords?: string[]
  suggestionAliasGroups?: SearchSuggestionAliasGroup[]
  keywordBrowseCharactersLabel?: string
  keywordBrowseSections?: KeywordBrowseSection[]
  keywordBrowseArtists?: KeywordBrowseArtists
}

type SpotlightSuggestionOption
  = | {
    kind: 'suggestion'
    id: string
    value: string
    vm: SuggestionViewModel
    badgeText: string | null
  }
  | {
    kind: 'load-archived'
    id: string
    value: typeof LOAD_ARCHIVED_COMMAND_VALUE
    message: string
    statusMessage: string
    label: string
  }

interface PanelViewSnapshot {
  showTypingMode: boolean
  shouldShowSuggestions: boolean
  suggestionViewModels: SuggestionViewModel[]
  suggestionIsExclusion: boolean
  suggestionOperator: SuggestionTokenOperator
  shouldShowHiddenArchivedNotice: boolean
  hiddenArchivedNoticeMessage: string
  visibleStatusMessage: string
  showEmptyHint: boolean
  hasIndexError: boolean
  hasFuseError: boolean
  canRetryFuse: boolean
  hasInputText: boolean
  hasQuery: boolean
  matchedCount: number | undefined
  activePositiveTerms: Set<string>
}

const EMPTY_PANEL_VIEW: PanelViewSnapshot = {
  showTypingMode: false,
  shouldShowSuggestions: false,
  suggestionViewModels: [],
  suggestionIsExclusion: false,
  suggestionOperator: null,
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

type FocusAction = 'none' | 'focus-end' | 'focus-select'
type PendingStripAnimation = { kind: 'expand' | 'contract', fromWidth: number } | null

export function SearchSpotlightIsland({
  locale,
  viewMode: initialViewMode = 'character',
  featuredKeywords = [],
  suggestionAliasGroups = [],
  keywordBrowseCharactersLabel,
  keywordBrowseSections = [],
  keywordBrowseArtists,
}: SearchSpotlightIslandProps) {
  const storeLocale = useHomeUiState(state => state.locale)
  const storeMessages = useHomeUiState(state => state.localeMessages)
  const activeLocale = storeMessages
    ? storeLocale
    : locale
  const controls = useMemo(() => resolveHomeSearchControls(activeLocale), [activeLocale])
  const activeBrowseCharactersLabel = storeMessages?.controls.browseCharacters ?? keywordBrowseCharactersLabel
  const activeBrowseSections = useMemo(
    () => storeMessages
      ? keywordBrowseSections.map(section => ({
          ...section,
          label: section.kind === 'archived'
            ? storeMessages.controls.archivedCharacters
            : section.kind === 'active'
              ? storeMessages.controls.activeCharacters
              : section.label,
        }))
      : keywordBrowseSections,
    [keywordBrowseSections, storeMessages],
  )
  const activeBrowseArtists = useMemo(
    () => keywordBrowseArtists
      ? (storeMessages
          ? { ...keywordBrowseArtists, label: storeMessages.controls.browseArtists }
          : keywordBrowseArtists)
      : undefined,
    [keywordBrowseArtists, storeMessages],
  )
  const featuredKeywordBatch = useMemo(
    () => computeFeaturedKeywordChips(featuredKeywords, suggestionAliasGroups),
    [featuredKeywords, suggestionAliasGroups],
  )
  const hasFeaturedKeywords = featuredKeywordBatch.length > 0
  const hasBrowseSections = activeBrowseSections.length > 0
    || Boolean(activeBrowseArtists && activeBrowseArtists.creators.length > 0)

  // Store subscriptions
  const storeAgeGateOpen = useHomeUiState(state => state.ageGateOpen)
  const listHydrationStatus = useHomeUiState(state => state.listHydrationStatus)
  const isListHydrationFailed = listHydrationStatus === 'failed'
  const ageGateOpenRef = useRef(storeAgeGateOpen)
  useIsomorphicLayoutEffect(() => {
    ageGateOpenRef.current = storeAgeGateOpen
  }, [storeAgeGateOpen])

  const shortcutLabel = useSyncExternalStore(
    subscribeNoop,
    getShortcutLabelClient,
    getShortcutLabelServer,
  )

  // UI render state
  const [dialogOpen, setDialogOpen] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const [inputText, setInputText] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [activeMatchedCount, setActiveMatchedCount] = useState<number | undefined>(undefined)
  const [popularKeywords, setPopularKeywords] = useState<string[]>(featuredKeywordBatch)
  const [panelView, setPanelView] = useState<PanelViewSnapshot>(EMPTY_PANEL_VIEW)

  // DOM refs
  const rootRef = useRef<HTMLElement | null>(null)
  const popularRowRef = useRef<HTMLDivElement | null>(null)
  const browseTriggerRef = useRef<HTMLButtonElement | null>(null)
  const keywordListRef = useRef<HTMLUListElement | null>(null)
  const activePillRef = useRef<HTMLDivElement | null>(null)
  const activeEditRef = useRef<HTMLButtonElement | null>(null)
  const clearBtnRef = useRef<HTMLButtonElement | null>(null)
  const popupRef = useRef<HTMLDivElement | null>(null)
  const backdropRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const liveRef = useRef<HTMLParagraphElement | null>(null)

  // Imperative animation & search controller refs
  const barTransitionRef = useRef<ReturnType<typeof createSearchBarTransition> | null>(null)
  const spotlightTransitionRef = useRef<ReturnType<typeof createSpotlightTransition> | null>(null)
  const comboboxItemsRef = useRef<SpotlightSuggestionOption[]>([])
  const fuseHydrationHandleRef = useRef<FuseHydrationHandle | null>(null)
  const usageTrackerRef = useRef(createSearchUsageTracker(trackRybbitEvent))

  const disposedRef = useRef(false)
  const dialogOpenRef = useRef(false)
  const isClosingRef = useRef(false)
  const queryRef = useRef('')
  const inputQueryRef = useRef<string | null>(null)
  const shouldWarmFuseRef = useRef(false)
  const isSuggestionPanelDismissedRef = useRef(false)
  const isTypingInPanelRef = useRef(false)
  const externalEntriesRef = useRef<CommissionSearchEntrySource[] | null>(null)
  const searchIndexRef = useRef<SearchIndex | null>(null)
  const querySourceRef = useRef<SearchQuerySource>('url_query')
  const popularKeywordPoolRef = useRef<string[] | null>(null)
  const lastMatchedCountRef = useRef<number | undefined>(undefined)
  const modeRef = useRef<CommissionViewMode>(initialViewMode)
  const panelStateRef = useRef<PanelLoadedState>({ archivedVisible: false })
  const initialSearchNotifiedRef = useRef(true)
  const indexStatusRef = useRef<SearchIndexStatus>('idle')
  const fuseStatusRef = useRef<FuseHydrationStatus>('idle')
  const autoShownArchivedQueryRef = useRef<string | null>(null)
  const lastAddressQueryRef = useRef('')
  const lastScheduledAddressQueryRef = useRef('')
  const lastKnownPathAndSearchRef = useRef({ pathname: '', search: '' })
  const hasPendingOwnSearchTimerRef = useRef(false)
  const hasPendingUnverifiedFallbackRef = useRef(false)
  const searchIndexRequestSeqRef = useRef(0)
  const lastAnnouncedStatusRef = useRef('')
  const highlightedOptionRef = useRef<SpotlightSuggestionOption | null>(null)

  // Timers & rAFs
  const recomputeRafIdRef = useRef(0)
  const recomputeTimerIdRef = useRef(0)
  const closeDeferRafIdRef = useRef(0)
  const immediateRecomputeRafIdRef = useRef(0)
  const isRecomputingRef = useRef(false)
  const isRerunRequestedRef = useRef(false)

  // Focus & animation handoff refs
  const lastOpenerRef = useRef<HTMLElement | null>(null)
  const pendingRestoreFocusRef = useRef(false)
  const pendingFocusActionRef = useRef<FocusAction>('none')
  const pendingOpenAnimRef = useRef(false)
  const pendingStripAnimRef = useRef<PendingStripAnimation>(null)
  const pendingFocusBrowseTriggerRef = useRef(false)

  // IME composition refs (Safari/WebKit keyCode 229 & same-turn Enter/Escape guard)
  const isComposingRef = useRef(false)
  const compositionJustEndedRef = useRef(false)
  const compositionEndTimerIdRef = useRef(0)

  // Keep refs to callbacks to avoid circular hook deps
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
      hasPendingOwnSearchTimerRef.current = false
      lastScheduledAddressQueryRef.current = nextQuery
      return
    }
    if (tx.hasPendingSearchQuery() && nextQuery === lastScheduledAddressQueryRef.current) {
      return
    }
    lastScheduledAddressQueryRef.current = nextQuery
    hasPendingOwnSearchTimerRef.current = true
    tx.scheduleSearchQuery(nextQuery)
  }, [])

  const setHtmlSearchPanelOpen = useCallback((open: boolean) => {
    if (typeof document === 'undefined')
      return
    if (open) {
      document.documentElement.dataset.searchPanelOpen = 'true'
    }
    else {
      delete document.documentElement.dataset.searchPanelOpen
    }
  }, [])

  const isAgeGateBlocking = useCallback(() => {
    if (ageGateOpenRef.current || getHomeUiState().ageGateOpen)
      return true
    if (typeof document !== 'undefined' && document.documentElement.dataset.ageGateOpen === 'true')
      return true
    return false
  }, [])

  const shouldAutoFocusOnPanelOpen = useCallback((explicitFocus?: boolean) => {
    if (!window.matchMedia?.(DESKTOP_PANEL_QUERY).matches || shouldUseTapLikeFocus())
      return explicitFocus === true
    return explicitFocus !== false
  }, [])

  const focusPanelInput = useCallback((selectAll: boolean) => {
    const input = inputRef.current
    if (!input)
      return
    input.focus({ preventScroll: true })
    if (selectAll && input.value) {
      input.select()
    }
    else {
      const cursor = input.value.length
      input.setSelectionRange(cursor, cursor)
    }
  }, [])

  const isPanelInnerFrozen = useCallback(() => {
    if (isClosingRef.current || spotlightTransitionRef.current?.isClosing())
      return true
    if (!dialogOpenRef.current)
      return true
    return false
  }, [])

  const setInputQuery = useCallback((value: string) => {
    inputQueryRef.current = value
    queryRef.current = value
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
            // Do not apply an unverified 404 fallback index while the catalog is still hydrating;
            // wait until listHydrationStatus === 'ready' so revalidateLoadedSearchEntries verifies it.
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

  const prepareSearchInteraction = useCallback(() => {
    shouldWarmFuseRef.current = true
    requestSearchIndex()
  }, [requestSearchIndex])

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

  const buildFreshPanelView = useCallback((overrides?: Partial<PanelViewSnapshot>): PanelViewSnapshot => {
    const rawValue = inputRef.current?.value ?? queryRef.current
    const hasInputText = rawValue.trim().length > 0
    const hasQuery = Boolean(normalizeQuery(queryRef.current))
    const showTypingMode = isTypingInPanelRef.current && hasInputText
    return {
      showTypingMode,
      shouldShowSuggestions: false,
      suggestionViewModels: [],
      suggestionIsExclusion: false,
      suggestionOperator: null,
      shouldShowHiddenArchivedNotice: false,
      hiddenArchivedNoticeMessage: '',
      visibleStatusMessage: '',
      showEmptyHint: false,
      hasIndexError: indexStatusRef.current === 'error',
      hasFuseError: fuseStatusRef.current === 'error',
      canRetryFuse: fuseStatusRef.current === 'error',
      hasInputText,
      hasQuery,
      matchedCount: lastMatchedCountRef.current,
      activePositiveTerms: extractActivePositiveTerms(queryRef.current),
      ...overrides,
    }
  }, [])

  const updateBarAndPanelUi = useCallback((matchedCount?: number) => {
    if (matchedCount !== undefined) {
      lastMatchedCountRef.current = matchedCount
      setActiveMatchedCount(matchedCount)
    }
    setActiveQuery(queryRef.current)

    if (!isPanelInnerFrozen()) {
      const rawValue = inputRef.current?.value ?? queryRef.current
      const hasInputText = rawValue.trim().length > 0
      const hasQuery = Boolean(normalizeQuery(queryRef.current))
      const showTypingMode = isTypingInPanelRef.current && hasInputText
      const activePositiveTerms = extractActivePositiveTerms(queryRef.current)
      setPanelView(prev => ({
        ...prev,
        showTypingMode,
        hasIndexError: indexStatusRef.current === 'error',
        hasInputText,
        hasQuery,
        matchedCount: lastMatchedCountRef.current,
        activePositiveTerms,
        shouldShowSuggestions: showTypingMode
          ? prev.shouldShowSuggestions
          : false,
        showEmptyHint: showTypingMode
          ? prev.showEmptyHint
          : false,
      }))
    }
  }, [isPanelInnerFrozen])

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
      updateBarAndPanelUi()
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
      isSuggestionPanelDismissed: isSuggestionPanelDismissedRef.current,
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

    // Publish pure search projection into homeUiStore (React <CommissionListView /> + nav islands consume it directly).
    // When list hydration failed, keep the store projection cleared so desktop/mobile nav links never disable visible SSR sections.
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
    lastMatchedCountRef.current = nextMatchedCount
    setActiveMatchedCount(nextMatchedCount)
    setActiveQuery(queryRef.current)

    if (!isPanelInnerFrozen()) {
      const rawValue = inputRef.current?.value ?? queryRef.current
      const hasInputText = rawValue.trim().length > 0
      const showTypingMode = isTypingInPanelRef.current && hasInputText
      const shouldShowSuggestions = model.shouldShowSuggestionPanel
        && (!hasBrowseSections || isTypingInPanelRef.current)
      const showEmptyHint = !model.hasIndexError
        && !model.isDegradedFuseResult
        && !listFailed
        && isTypingInPanelRef.current
        && model.hasQuery
        && model.indexStatus === 'ready'
        && !shouldShowSuggestions

      setPanelView({
        showTypingMode,
        shouldShowSuggestions,
        suggestionViewModels: shouldShowSuggestions
          ? model.suggestionViewModels
          : [],
        suggestionIsExclusion: model.suggestionIsExclusion,
        suggestionOperator: model.suggestionOperator,
        shouldShowHiddenArchivedNotice: shouldShowSuggestions && model.shouldShowHiddenArchivedNotice,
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
    }
  }, [
    computePopularKeywords,
    controls,
    hasBrowseSections,
    isPanelInnerFrozen,
    scheduleAddressSync,
    suggestionAliasGroups,
    updateBarAndPanelUi,
  ])

  const recomputeRef = useRef(recompute)
  useIsomorphicLayoutEffect(() => {
    recomputeRef.current = recompute
  }, [recompute])

  const requestImmediateRecompute = useCallback(() => {
    if (disposedRef.current)
      return
    if (isRecomputingRef.current) {
      isRerunRequestedRef.current = true
      return
    }
    if (immediateRecomputeRafIdRef.current || closeDeferRafIdRef.current)
      return

    const runImmediateRecompute = () => {
      immediateRecomputeRafIdRef.current = 0
      if (disposedRef.current)
        return
      isRecomputingRef.current = true
      try {
        recomputeRef.current()
        if (isRerunRequestedRef.current) {
          isRerunRequestedRef.current = false
          recomputeRef.current()
        }
      }
      finally {
        isRecomputingRef.current = false
      }
      if (isRerunRequestedRef.current) {
        isRerunRequestedRef.current = false
        requestImmediateRecompute()
      }
    }

    // Preserve Spotlight 1-rAF close guard so GPU frames commit cleanly before filtering cards underneath.
    if (
      isClosingRef.current
      || spotlightTransitionRef.current?.isClosing()
      || Boolean(pendingStripAnimRef.current)
      || Boolean(barTransitionRef.current?.isAnimating())
    ) {
      closeDeferRafIdRef.current = requestAnimationFrame(() => {
        closeDeferRafIdRef.current = 0
        if (disposedRef.current || immediateRecomputeRafIdRef.current)
          return
        immediateRecomputeRafIdRef.current = requestAnimationFrame(runImmediateRecompute)
      })
      return
    }
    immediateRecomputeRafIdRef.current = requestAnimationFrame(runImmediateRecompute)
  }, [])

  const scheduleRecompute = useCallback((options?: { immediate?: boolean }) => {
    if (disposedRef.current)
      return
    if (!recomputeRafIdRef.current && !immediateRecomputeRafIdRef.current) {
      recomputeRafIdRef.current = requestAnimationFrame(() => {
        recomputeRafIdRef.current = 0
        updateBarAndPanelUi()
      })
    }

    if (options?.immediate) {
      if (recomputeTimerIdRef.current) {
        clearTimeout(recomputeTimerIdRef.current)
        recomputeTimerIdRef.current = 0
      }
      if (recomputeRafIdRef.current) {
        cancelAnimationFrame(recomputeRafIdRef.current)
        recomputeRafIdRef.current = 0
      }
      requestImmediateRecompute()
    }
    else {
      if (recomputeTimerIdRef.current)
        clearTimeout(recomputeTimerIdRef.current)
      recomputeTimerIdRef.current = window.setTimeout(() => {
        recomputeTimerIdRef.current = 0
        requestImmediateRecompute()
      }, RECOMPUTE_DEBOUNCE_MS)
    }
  }, [requestImmediateRecompute, updateBarAndPanelUi])

  useIsomorphicLayoutEffect(() => {
    scheduleRecomputeRef.current = scheduleRecompute
  }, [scheduleRecompute])

  // ==================== Panel open / close ====================

  const closePanel = useCallback((options: { restoreFocus?: boolean } = {}) => {
    if (!dialogOpenRef.current || isClosingRef.current)
      return

    const popup = popupRef.current
    const active = document.activeElement
    const hadFocusInside = Boolean(popup && active instanceof HTMLElement && popup.contains(active))
    pendingRestoreFocusRef.current = Boolean(options.restoreFocus)
      && (hadFocusInside || active === document.body || active === null)

    isClosingRef.current = true
    setIsClosing(true)

    const finishClose = () => {
      isClosingRef.current = false
      dialogOpenRef.current = false
      isTypingInPanelRef.current = false
      isSuggestionPanelDismissedRef.current = true
      highlightedOptionRef.current = null
      // Keep `isClosing` (data-closing) + WAAPI fill:forwards intact until Base UI hides the popup
      // in onOpenChangeComplete(false) so neither desktop Spotlight nor mobile sheet flashes opacity: 1.
      setDialogOpen(false)
      setSearchOpen(false)
      setHtmlSearchPanelOpen(false)
    }

    if (spotlightTransitionRef.current) {
      spotlightTransitionRef.current.animateClose(popup, backdropRef.current, finishClose)
    }
    else {
      finishClose()
    }
  }, [setHtmlSearchPanelOpen])

  const openPanel = useCallback((detail: OpenCommissionSearchPanelDetail = {}) => {
    if (isAgeGateBlocking())
      return

    pendingStripAnimRef.current = null
    barTransitionRef.current?.cancel()

    const wasClosing = isClosingRef.current || Boolean(spotlightTransitionRef.current?.isClosing())
    if (detail.toggle && dialogOpenRef.current && !wasClosing) {
      closePanel({ restoreFocus: true })
      return
    }

    if (getHomeUiState().mobileMenuOpen) {
      setMobileMenuOpen(false)
    }

    prepareSearchInteraction()

    const alreadyOpen = dialogOpenRef.current && !wasClosing
    if (!wasClosing && !alreadyOpen) {
      const active = document.activeElement
      const popup = popupRef.current
      lastOpenerRef.current = active instanceof HTMLElement
        && active !== document.body
        && (!popup || !popup.contains(active))
        ? active
        : null
    }

    if (detail.showSuggestions && normalizeQuery(queryRef.current)) {
      isTypingInPanelRef.current = true
      isSuggestionPanelDismissedRef.current = false
    }
    else if (!alreadyOpen) {
      isTypingInPanelRef.current = false
      isSuggestionPanelDismissedRef.current = true
    }

    const wantFocus = shouldAutoFocusOnPanelOpen(detail.focusInput)
    const focusAction: FocusAction = wantFocus
      ? (detail.focusCursor === 'end'
          ? 'focus-end'
          : 'focus-select')
      : 'none'
    pendingFocusActionRef.current = focusAction

    const isAlreadyActivelyTyping = alreadyOpen && (document.activeElement === inputRef.current || isTypingInPanelRef.current)

    if (wasClosing) {
      // Mid-flight interruption/reversal: cancel close and reverse smoothly from live transform/opacity.
      isClosingRef.current = false
      setIsClosing(false)
      setHtmlSearchPanelOpen(true)
      setSearchOpen(true)
      setPanelView(buildFreshPanelView())
      spotlightTransitionRef.current?.animateOpen(popupRef.current, backdropRef.current)
      if (focusAction !== 'none' && !isAlreadyActivelyTyping) {
        focusPanelInput(focusAction === 'focus-select')
      }
      scheduleRecompute({ immediate: true })
      return
    }

    if (!alreadyOpen) {
      // Sync inner panel view BEFORE opening so frame 0 paints the exact right state with zero flash.
      dialogOpenRef.current = true
      isClosingRef.current = false
      pendingOpenAnimRef.current = true
      setIsClosing(false)
      setPanelView(buildFreshPanelView())
      setHtmlSearchPanelOpen(true)
      setSearchOpen(true)
      setDialogOpen(true)
    }
    else if (focusAction !== 'none' && !isAlreadyActivelyTyping) {
      focusPanelInput(focusAction === 'focus-select')
    }

    scheduleRecompute({ immediate: true })
  }, [
    buildFreshPanelView,
    closePanel,
    focusPanelInput,
    isAgeGateBlocking,
    prepareSearchInteraction,
    scheduleRecompute,
    setHtmlSearchPanelOpen,
    shouldAutoFocusOnPanelOpen,
  ])

  // ==================== Query mutation actions ====================

  const applySelectedQuery = useCallback((nextQuery: string) => {
    isSuggestionPanelDismissedRef.current = true
    highlightedOptionRef.current = null
    setInputQuery(nextQuery)
    setInputText(nextQuery)
    scheduleAddressSync(nextQuery)
    scheduleRecompute({ immediate: true })
  }, [scheduleAddressSync, scheduleRecompute, setInputQuery])

  const applySuggestion = useCallback((
    suggestion: string | null,
    options?: { keepPanelOpen?: boolean, restoreFocus?: boolean },
  ) => {
    if (!suggestion)
      return
    querySourceRef.current = 'input'
    const nextQuery = applySuggestionToQuery(queryRef.current, suggestion)

    if (options?.keepPanelOpen) {
      isTypingInPanelRef.current = true
      isSuggestionPanelDismissedRef.current = false
      setInputQuery(nextQuery)
      setInputText(nextQuery)
      scheduleAddressSync(nextQuery)
      requestAnimationFrame(() => {
        const input = inputRef.current
        if (!input)
          return
        const cursor = nextQuery.length
        input.setSelectionRange(cursor, cursor)
        if (!shouldUseTapLikeFocus()) {
          input.focus({ preventScroll: true })
        }
      })
      scheduleRecompute({ immediate: true })
      return
    }

    closePanel({ restoreFocus: options?.restoreFocus })
    applySelectedQuery(nextQuery)
  }, [
    applySelectedQuery,
    closePanel,
    scheduleAddressSync,
    scheduleRecompute,
    setInputQuery,
  ])

  const applyPopularKeyword = useCallback((keyword: string, from: 'row' | 'all', scope?: string) => {
    if (!keyword)
      return
    const nextQuery = formatBrowseChipQuery(keyword, scope)
    if (!nextQuery.trim())
      return

    trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { keyword, from })
    querySourceRef.current = 'keyword'
    isTypingInPanelRef.current = false
    prepareSearchInteraction()

    const shouldExpandBar = from === 'row'
      && !dialogOpenRef.current
      && !normalizeQuery(queryRef.current)
    const fromWidth = shouldExpandBar
      ? (browseTriggerRef.current?.getBoundingClientRect().width ?? 0)
      : 0
    if (shouldExpandBar && fromWidth > 0) {
      pendingStripAnimRef.current = { kind: 'expand', fromWidth }
    }

    applySelectedQuery(nextQuery)
  }, [applySelectedQuery, prepareSearchInteraction])

  const clearQuery = useCallback((options: {
    keepPanelOpen?: boolean
    focusInput?: boolean
    restoreFocus?: boolean
    focusBrowseTrigger?: boolean
  } = {}) => {
    const shouldContractBar = !options.keepPanelOpen
      && !dialogOpenRef.current
      && Boolean(normalizeQuery(queryRef.current))
    const fromWidth = shouldContractBar
      ? (activePillRef.current?.getBoundingClientRect().width ?? 0)
      : 0
    if (shouldContractBar && fromWidth > 0) {
      pendingStripAnimRef.current = { kind: 'contract', fromWidth }
    }
    if (options.focusBrowseTrigger) {
      pendingFocusBrowseTriggerRef.current = true
    }

    setInputQuery('')
    setInputText('')
    isTypingInPanelRef.current = false
    highlightedOptionRef.current = null
    hasPendingOwnSearchTimerRef.current = false
    lastScheduledAddressQueryRef.current = ''
    getHomeNavigationTransaction().clearSearchQuery()
    lastAddressQueryRef.current = getUrlQuerySnapshot()

    if (options.focusInput && !shouldUseTapLikeFocus()) {
      requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true })
      })
    }

    if (!options.keepPanelOpen) {
      closePanel({ restoreFocus: options.restoreFocus })
    }
    scheduleRecompute({ immediate: true })
  }, [
    closePanel,
    scheduleRecompute,
    setInputQuery,
  ])

  // ==================== Input, Combobox & Chip handlers ====================

  const syncInputQuery = useCallback((nextRawValue: string, options?: { immediate?: boolean }) => {
    prepareSearchInteraction()
    querySourceRef.current = 'input'
    const normalizedValue = normalizeQuotedTokenBoundary(nextRawValue)
    setInputQuery(normalizedValue)
    scheduleAddressSync(normalizedValue)
    isTypingInPanelRef.current = normalizedValue.trim().length > 0
    isSuggestionPanelDismissedRef.current = false
    scheduleRecompute(options)
  }, [
    prepareSearchInteraction,
    scheduleAddressSync,
    scheduleRecompute,
    setInputQuery,
  ])

  const handleInputChange = useCallback((nextValue: string) => {
    setInputText(nextValue)
    if (isComposingRef.current)
      return
    syncInputQuery(nextValue)
  }, [syncInputQuery])

  const clearCompositionEndTimer = useCallback(() => {
    if (compositionEndTimerIdRef.current) {
      clearTimeout(compositionEndTimerIdRef.current)
      compositionEndTimerIdRef.current = 0
    }
  }, [])

  const handleCompositionStart = useCallback(() => {
    isComposingRef.current = true
    compositionJustEndedRef.current = false
    clearCompositionEndTimer()
    prepareSearchInteraction()
  }, [clearCompositionEndTimer, prepareSearchInteraction])

  const handleCompositionEnd = useCallback((event: CompositionEvent<HTMLInputElement>) => {
    isComposingRef.current = false
    compositionJustEndedRef.current = true
    clearCompositionEndTimer()
    compositionEndTimerIdRef.current = window.setTimeout(() => {
      compositionEndTimerIdRef.current = 0
      compositionJustEndedRef.current = false
    }, 0)

    const nextValue = event.currentTarget.value
    setInputText(nextValue)
    const normalizedValue = normalizeQuotedTokenBoundary(nextValue)
    if (normalizedValue === queryRef.current)
      return
    syncInputQuery(nextValue, { immediate: true })
  }, [clearCompositionEndTimer, syncInputQuery])

  const handleComboboxSelect = useCallback((option: SpotlightSuggestionOption, restoreFocus: boolean) => {
    if (option.kind === 'load-archived') {
      setArchivedVisible(true)
      requestArchivedCharactersVisibility(window, 'visible')
      return
    }
    applySuggestion(option.value, { restoreFocus })
  }, [applySuggestion])

  const handleInputKeyDown = useCallback((
    event: ReactKeyboardEvent<HTMLInputElement> & { preventBaseUIHandler?: () => void },
  ) => {
    if (isComposingRef.current || isImeComposingKeyEvent(event.nativeEvent)) {
      event.preventBaseUIHandler?.()
      if (event.key === 'Escape') {
        event.stopPropagation()
        event.nativeEvent.stopImmediatePropagation?.()
      }
      return
    }

    if (compositionJustEndedRef.current && (event.key === 'Enter' || event.key === 'Escape')) {
      compositionJustEndedRef.current = false
      clearCompositionEndTimer()
      event.preventBaseUIHandler?.()
      if (event.key === 'Escape') {
        event.stopPropagation()
        event.nativeEvent.stopImmediatePropagation?.()
      }
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      event.nativeEvent.stopImmediatePropagation?.()
      closePanel({ restoreFocus: true })
      return
    }

    if (
      event.key === 'Tab'
      && !event.shiftKey
      && !event.altKey
      && !event.ctrlKey
      && !event.metaKey
    ) {
      const highlighted = highlightedOptionRef.current
        ?? (comboboxItemsRef.current[0]?.kind === 'suggestion'
          ? comboboxItemsRef.current[0]
          : null)
      if (panelView.shouldShowSuggestions && highlighted && highlighted.kind === 'suggestion') {
        event.preventDefault()
        applySuggestion(highlighted.value, { keepPanelOpen: true })
      }
      return
    }

    if (event.key === 'Enter') {
      if (panelView.shouldShowSuggestions && highlightedOptionRef.current !== null)
        return

      const fallbackFirst = panelView.shouldShowSuggestions
        ? comboboxItemsRef.current[0]
        : undefined
      if (fallbackFirst) {
        event.preventDefault()
        handleComboboxSelect(fallbackFirst, true)
        return
      }

      if (normalizeQuery(event.currentTarget.value)) {
        event.preventDefault()
        const nextQuery = normalizeQuotedTokenBoundary(event.currentTarget.value)
        querySourceRef.current = 'input'
        setInputQuery(nextQuery)
        setInputText(nextQuery)
        scheduleAddressSync(nextQuery)
        closePanel({ restoreFocus: true })
        scheduleRecompute({ immediate: true })
      }
    }
  }, [
    applySuggestion,
    clearCompositionEndTimer,
    closePanel,
    handleComboboxSelect,
    panelView.shouldShowSuggestions,
    scheduleAddressSync,
    scheduleRecompute,
    setInputQuery,
  ])

  const handleBrowseChipClick = useCallback((
    event: ReactMouseEvent<HTMLButtonElement>,
    term: string,
    scope?: string,
  ) => {
    // Desktop modifier-click stacks/toggles AND terms while keeping the panel open for multi-tag browsing.
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      const nextQuery = toggleBrowseChipInQuery(queryRef.current, term, scope)
      trackRybbitEvent(ANALYTICS_EVENTS.popularKeywordClicked, { keyword: term, from: 'all' })
      querySourceRef.current = 'keyword'
      isTypingInPanelRef.current = false
      prepareSearchInteraction()
      setInputQuery(nextQuery)
      setInputText(nextQuery)
      if (!nextQuery) {
        hasPendingOwnSearchTimerRef.current = false
        lastScheduledAddressQueryRef.current = ''
        getHomeNavigationTransaction().clearSearchQuery()
        lastAddressQueryRef.current = getUrlQuerySnapshot()
      }
      else {
        scheduleAddressSync(nextQuery)
      }
      if (shouldAutoFocusOnPanelOpen()) {
        requestAnimationFrame(() => focusPanelInput(false))
      }
      scheduleRecompute({ immediate: true })
      return
    }

    // Normal click: clicking the sole active chip clears it; otherwise replace & close immediately.
    const fromKeyboard = event.detail === 0
    const chipQuery = formatBrowseChipQuery(term, scope)
    if (normalizeQuery(queryRef.current).toLowerCase() === normalizeQuery(chipQuery).toLowerCase()) {
      clearQuery({ keepPanelOpen: false, focusInput: false, restoreFocus: fromKeyboard })
      return
    }

    closePanel({ restoreFocus: fromKeyboard })
    applyPopularKeyword(term, 'all', scope)
  }, [
    applyPopularKeyword,
    clearQuery,
    closePanel,
    focusPanelInput,
    prepareSearchInteraction,
    scheduleAddressSync,
    scheduleRecompute,
    setInputQuery,
    shouldAutoFocusOnPanelOpen,
  ])

  const handleDialogOpenChange = useCallback((
    nextOpen: boolean,
    eventDetails: { reason?: string },
  ) => {
    if (nextOpen) {
      openPanel({})
      return
    }
    const restoreFocus = eventDetails.reason !== 'outside-press'
    closePanel({ restoreFocus })
  }, [closePanel, openPanel])

  const handleDialogOpenChangeComplete = useCallback((nextOpen: boolean) => {
    if (nextOpen || dialogOpenRef.current)
      return
    setIsClosing(false)
    spotlightTransitionRef.current?.cancel(popupRef.current, backdropRef.current)
  }, [])

  // ==================== Layout effects for GPU animations & strip transitions ====================

  useIsomorphicLayoutEffect(() => {
    if (!dialogOpen) {
      if (popupRef.current?.hidden) {
        spotlightTransitionRef.current?.cancel(popupRef.current, backdropRef.current)
      }
      return
    }
    if (!pendingOpenAnimRef.current)
      return
    pendingOpenAnimRef.current = false

    spotlightTransitionRef.current?.animateOpen(popupRef.current, backdropRef.current)

    if (pendingFocusActionRef.current !== 'none') {
      focusPanelInput(pendingFocusActionRef.current === 'focus-select')
    }
  }, [dialogOpen, focusPanelInput])

  useIsomorphicLayoutEffect(() => {
    const pendingStrip = pendingStripAnimRef.current
    if (pendingStrip) {
      pendingStripAnimRef.current = null
      if (pendingStrip.kind === 'expand') {
        barTransitionRef.current?.animateExpandToActive(pendingStrip.fromWidth)
      }
      else {
        barTransitionRef.current?.animateContractToIdle(pendingStrip.fromWidth)
      }
    }

    if (pendingFocusBrowseTriggerRef.current) {
      pendingFocusBrowseTriggerRef.current = false
      if (isFocusableVisible(browseTriggerRef.current)) {
        browseTriggerRef.current.focus({ preventScroll: true })
      }
    }
  }, [activeQuery])

  // ==================== Mount lifecycle, global listeners & pre-hydration replay ====================

  useEffect(() => {
    disposedRef.current = false
    const root = rootRef.current
    if (root) {
      root.dataset.searchHydrated = 'true'
    }

    usageTrackerRef.current = createSearchUsageTracker(trackRybbitEvent)
    autoShownArchivedQueryRef.current = null
    lastAnnouncedStatusRef.current = ''

    barTransitionRef.current = createSearchBarTransition({
      popularRowEl: popularRowRef.current,
      browseTriggerEl: browseTriggerRef.current,
      keywordListEl: keywordListRef.current,
      activePillEl: activePillRef.current,
      activeEditEl: activeEditRef.current,
      clearBtnEl: clearBtnRef.current,
    })

    spotlightTransitionRef.current = createSpotlightTransition({
      deferCleanup: true,
    })

    modeRef.current = readCommissionViewMode(window)
    panelStateRef.current = {
      archivedVisible: isArchivedCharactersVisible() || getHomeUiState().archivedVisible,
    }

    const initialUrlQuery = getUrlQuerySnapshot()
    lastAddressQueryRef.current = initialUrlQuery
    lastScheduledAddressQueryRef.current = initialUrlQuery
    lastKnownPathAndSearchRef.current = {
      pathname: window.location.pathname,
      search: window.location.search,
    }
    initialSearchNotifiedRef.current = !normalizeQuery(initialUrlQuery)
    if (initialUrlQuery) {
      queryRef.current = initialUrlQuery
      inputQueryRef.current = null
      querySourceRef.current = 'url_query'
      shouldWarmFuseRef.current = true
      setSearchQuery(initialUrlQuery)
    }

    const cached = getCachedHomeSearchEntries()
    if (cached) {
      const hasCatalogContainer = Boolean(
        document.getElementById(COMMISSION_LIST_ROOT_ID)?.dataset.catalogVersion,
      )
      const currentListStatus = getHomeUiState().listHydrationStatus
      if (isHomeSearchEntriesUnverifiedFallback() && hasCatalogContainer && currentListStatus !== 'ready') {
        hasPendingUnverifiedFallbackRef.current = true
        updateIndexStatus('loading')
      }
      else {
        externalEntriesRef.current = cached
        searchIndexRef.current = buildSearchIndex(cached)
        fuseStatusRef.current = 'idle'
        updateIndexStatus('ready')
        if (currentListStatus === 'ready') {
          void revalidateLoadedSearchEntries()
        }
      }
    }

    if (initialUrlQuery || !hasFeaturedKeywords) {
      requestSearchIndex()
    }

    // Store subscription for external searchOpen / searchQuery / viewMode / archivedVisible / listHydrationStatus changes.
    // Track lastStoreSearchOpen and lastStoreViewMode so unrelated store updates (e.g. setSearchProjection)
    // never re-trigger openPanel or clobber a view mode update delivered via DOM events.
    let lastStoreSearchOpen = getHomeUiState().searchOpen
    let lastStoreViewMode = getHomeUiState().viewMode
    let lastListHydrationStatus = getHomeUiState().listHydrationStatus
    const unsubStore = subscribeHomeUiState(() => {
      if (disposedRef.current)
        return
      const state = getHomeUiState()
      const searchOpenChanged = state.searchOpen !== lastStoreSearchOpen
      const viewModeChanged = state.viewMode !== lastStoreViewMode
      const hydrationStatusChanged = state.listHydrationStatus !== lastListHydrationStatus
      lastStoreSearchOpen = state.searchOpen
      lastStoreViewMode = state.viewMode
      lastListHydrationStatus = state.listHydrationStatus
      let shouldRecompute = hydrationStatusChanged

      if (hydrationStatusChanged && state.listHydrationStatus === 'failed') {
        clearSearchProjection()
      }
      if (hydrationStatusChanged && state.listHydrationStatus === 'ready') {
        void revalidateLoadedSearchEntries()
      }

      if (viewModeChanged) {
        const nextMode = toCommissionViewMode(state.viewMode)
        if (nextMode !== modeRef.current) {
          modeRef.current = nextMode
          shouldRecompute = true
        }
      }
      if (state.archivedVisible !== panelStateRef.current.archivedVisible) {
        panelStateRef.current = {
          archivedVisible: state.archivedVisible,
        }
        shouldRecompute = true
      }
      // Handle external search filter clear (e.g. "Clear filter to view" button on hidden hash target).
      if (state.searchQuery === '' && queryRef.current !== '') {
        inputQueryRef.current = ''
        queryRef.current = ''
        setInputText('')
        setActiveQuery('')
        isTypingInPanelRef.current = false
        shouldRecompute = true
      }

      if (searchOpenChanged && state.searchOpen && (!dialogOpenRef.current || isClosingRef.current)) {
        openPanel({})
      }
      else if (searchOpenChanged && !state.searchOpen && dialogOpenRef.current && !isClosingRef.current) {
        closePanel({ restoreFocus: false })
      }
      else if (shouldRecompute) {
        scheduleRecomputeRef.current({ immediate: true })
      }
    })

    // Unified popstate reconciliation: unconditionally reset uncommitted input when
    // preserveUncommittedInput is false (even if target ?q= matches lastAddressQueryRef, e.g.
    // /?q=A -> /timeline/?q=A -> type B -> Back within 300ms), while preserving uncommitted input
    // on hash-only popstate.
    let navTxHandledPopState = false
    const applyPopStateAddressQuery = (addressQuery: string, preserveUncommittedInput: boolean) => {
      if (preserveUncommittedInput)
        return
      if (addressQuery)
        prepareSearchInteraction()
      hasPendingOwnSearchTimerRef.current = false
      getHomeNavigationTransaction().cancelPendingSearchQuery()
      lastAddressQueryRef.current = addressQuery
      lastScheduledAddressQueryRef.current = addressQuery
      inputQueryRef.current = null
      queryRef.current = addressQuery
      querySourceRef.current = 'url_query'
      setInputText(addressQuery)
      setActiveQuery(addressQuery)
      setSearchQuery(addressQuery)
      scheduleRecomputeRef.current({ immediate: true })
    }

    // Unified navigation transaction subscription (popstate, view switch, search input/clear, locale, hash-only).
    const unsubNavTx = getHomeNavigationTransaction().subscribe((navEvent) => {
      if (disposedRef.current)
        return
      lastKnownPathAndSearchRef.current = {
        pathname: window.location.pathname,
        search: window.location.search,
      }
      if (
        navEvent.reason === 'search-input'
        || navEvent.reason === 'search-clear'
        || navEvent.reason === 'view'
        || navEvent.reason === 'locale'
      ) {
        lastAddressQueryRef.current = navEvent.location.query
        if (navEvent.reason === 'search-input' || navEvent.reason === 'search-clear') {
          hasPendingOwnSearchTimerRef.current = false
          lastScheduledAddressQueryRef.current = navEvent.location.query
        }
      }
      if (navEvent.viewChanged) {
        modeRef.current = navEvent.location.viewMode
      }
      if (navEvent.reason === 'popstate' || navEvent.reason === 'hash-only') {
        navTxHandledPopState = true
        queueMicrotask(() => {
          navTxHandledPopState = false
        })
        if (navEvent.reason === 'popstate') {
          applyPopStateAddressQuery(navEvent.location.query, navEvent.preserveUncommittedInput)
          if (navEvent.preserveUncommittedInput && navEvent.viewChanged) {
            scheduleRecomputeRef.current({ immediate: true })
          }
        }
      }
      else if (navEvent.viewChanged) {
        scheduleRecomputeRef.current({ immediate: true })
      }
    })

    // Event listeners
    const onOpenSearchPanelEvent = (event: Event) => {
      const detail = (event as CustomEvent<OpenCommissionSearchPanelDetail>).detail ?? {}
      event.preventDefault()
      openPanel(detail)
    }

    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isImeComposingKeyEvent(event))
        return
      if (isAgeGateBlocking())
        return

      const isModK = (event.metaKey || event.ctrlKey)
        && !event.altKey
        && !event.shiftKey
        && event.key.toLowerCase() === 'k'
      if (isModK) {
        event.preventDefault()
        openCommissionSearchPanel({ toggle: true })
        return
      }

      const isSlash = event.key === '/'
        && !event.metaKey
        && !event.ctrlKey
        && !event.altKey
        && !isEditableElement(event.target)
      if (isSlash) {
        event.preventDefault()
        openCommissionSearchPanel()
      }
    }

    // Fallback bridge for external mobile floating capsule trigger (`[data-mobile-keyword-trigger="true"]`)
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || (dialogOpenRef.current && !isClosingRef.current))
        return
      const target = event.target instanceof Element
        ? event.target.closest('[data-mobile-keyword-trigger="true"]')
        : null
      if (!target)
        return
      openPanel({})
    }

    const onArchivedVisibilityChange = (event: Event) => {
      const detail = event instanceof CustomEvent && event.detail && typeof event.detail === 'object'
        ? (event.detail as { visibility?: unknown })
        : null
      const nextArchivedVisible
        = detail?.visibility === 'visible'
          ? true
          : detail?.visibility === 'hidden'
            ? false
            : isArchivedCharactersVisible()
      if (panelStateRef.current.archivedVisible === nextArchivedVisible)
        return
      panelStateRef.current = {
        archivedVisible: nextArchivedVisible,
      }
      scheduleRecomputeRef.current({ immediate: true })
    }

    const onPopState = () => {
      if (navTxHandledPopState)
        return
      const nextPath = window.location.pathname
      const nextSearch = window.location.search
      const isHashOnly = nextPath === lastKnownPathAndSearchRef.current.pathname
        && nextSearch === lastKnownPathAndSearchRef.current.search
      lastKnownPathAndSearchRef.current = {
        pathname: nextPath,
        search: nextSearch,
      }
      modeRef.current = readCommissionViewMode(window)
      applyPopStateAddressQuery(getUrlQuerySnapshot(), isHashOnly)
    }

    const onViewModeChange = () => {
      const nextMode = readCommissionViewMode(window)
      if (modeRef.current === nextMode)
        return
      modeRef.current = nextMode
      scheduleRecomputeRef.current({ immediate: true })
    }

    window.addEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpenSearchPanelEvent)
    window.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onArchivedVisibilityChange)
    window.addEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, onViewModeChange)
    window.addEventListener('popstate', onPopState)
    document.addEventListener('keydown', onGlobalKeyDown)
    document.addEventListener('click', onDocumentClick)

    const cleanupTimersAndAnimations = () => {
      if (recomputeRafIdRef.current) {
        cancelAnimationFrame(recomputeRafIdRef.current)
        recomputeRafIdRef.current = 0
      }
      if (closeDeferRafIdRef.current) {
        cancelAnimationFrame(closeDeferRafIdRef.current)
        closeDeferRafIdRef.current = 0
      }
      if (immediateRecomputeRafIdRef.current) {
        cancelAnimationFrame(immediateRecomputeRafIdRef.current)
        immediateRecomputeRafIdRef.current = 0
      }
      if (recomputeTimerIdRef.current) {
        clearTimeout(recomputeTimerIdRef.current)
        recomputeTimerIdRef.current = 0
      }
      if (hasPendingOwnSearchTimerRef.current) {
        hasPendingOwnSearchTimerRef.current = false
        getHomeNavigationTransaction().cancelPendingSearchQuery()
      }
      fuseHydrationHandleRef.current?.cancel()
      fuseHydrationHandleRef.current = null
      clearCompositionEndTimer()
      pendingStripAnimRef.current = null
      barTransitionRef.current?.cancel()
      spotlightTransitionRef.current?.dispose(popupRef.current, backdropRef.current)
      setHtmlSearchPanelOpen(false)
    }

    // Replay pre-hydration interactions captured by CommissionSearchIsland.astro inline script.
    // Stored on `document.documentElement.dataset` (outside the React root) to avoid React hydration
    // mismatches; still drains legacy `data-pending-*` attributes on the island nodes if present.
    const htmlDataset = document.documentElement.dataset
    const keywordList = keywordListRef.current
    const pendingKeyword = htmlDataset.searchPendingKeyword || keywordList?.dataset.pendingKeyword
    const pendingOpenRaw = htmlDataset.searchPendingOpen || root?.dataset.pendingOpen
    const storeOpenAtMount = getHomeUiState().searchOpen
    const hasPendingKeyword = Boolean(pendingKeyword)
    const hasPendingOpen = Boolean(pendingOpenRaw) || storeOpenAtMount

    delete htmlDataset.searchPendingKeyword
    delete htmlDataset.searchPendingOpen
    if (keywordList?.dataset.pendingKeyword) {
      delete keywordList.dataset.pendingKeyword
    }
    if (root?.dataset.pendingOpen) {
      delete root.dataset.pendingOpen
    }

    if (hasPendingKeyword || hasPendingOpen) {
      queueMicrotask(() => {
        if (disposedRef.current)
          return
        if (hasPendingKeyword && pendingKeyword) {
          applyPopularKeyword(pendingKeyword, 'row')
        }
        if (pendingOpenRaw) {
          try {
            const parsed = JSON.parse(pendingOpenRaw) as OpenCommissionSearchPanelDetail
            openPanel({ ...parsed, toggle: false })
          }
          catch {
            openPanel({})
          }
        }
        else if (storeOpenAtMount) {
          openPanel({})
        }
      })
    }
    else {
      scheduleRecomputeRef.current({ immediate: true })
    }

    return () => {
      disposedRef.current = true
      unsubStore()
      unsubNavTx()
      window.removeEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onOpenSearchPanelEvent)
      window.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onArchivedVisibilityChange)
      window.removeEventListener(COMMISSION_VIEW_MODE_CHANGE_EVENT, onViewModeChange)
      window.removeEventListener('popstate', onPopState)
      document.removeEventListener('keydown', onGlobalKeyDown)
      document.removeEventListener('click', onDocumentClick)
      cleanupTimersAndAnimations()
    }
  }, [
    applyPopularKeyword,
    clearCompositionEndTimer,
    closePanel,
    hasFeaturedKeywords,
    isAgeGateBlocking,
    openPanel,
    prepareSearchInteraction,
    requestSearchIndex,
    revalidateLoadedSearchEntries,
    setHtmlSearchPanelOpen,
    updateIndexStatus,
  ])

  // Re-localize active search status/hidden-archived copy when locale changes in place.
  useEffect(() => {
    if (!storeMessages || !queryRef.current)
      return
    scheduleRecomputeRef.current({ immediate: true })
  }, [storeMessages])

  // ==================== Derived render values ====================

  const trimmedQuery = activeQuery.trim()
  const hasActiveQuery = Boolean(normalizeQuery(activeQuery))
  const activeCountLabel = !isListHydrationFailed && activeMatchedCount !== undefined
    ? controls.formatMatchCount(activeMatchedCount)
    : ''
  const showPanelCount = !isListHydrationFailed && panelView.hasQuery && panelView.matchedCount !== undefined
  const panelCountLabel = showPanelCount
    ? controls.formatMatchCount(panelView.matchedCount!)
    : ''
  const footerHintText = panelView.showTypingMode
    ? controls.searchTypingHint
    : controls.searchBrowseHint

  const operatorBadgeText = useMemo(
    () => resolveOperatorBadge(panelView.suggestionIsExclusion, panelView.suggestionOperator),
    [panelView.suggestionIsExclusion, panelView.suggestionOperator],
  )

  const comboboxItems = useMemo<SpotlightSuggestionOption[]>(() => {
    if (!panelView.shouldShowSuggestions)
      return []
    const items: SpotlightSuggestionOption[] = panelView.suggestionViewModels.map((vm, index) => ({
      kind: 'suggestion',
      id: `search-suggestion-${index}`,
      value: vm.term,
      vm,
      badgeText: operatorBadgeText,
    }))
    if (panelView.shouldShowHiddenArchivedNotice) {
      items.push({
        kind: 'load-archived',
        id: `search-suggestion-${items.length}`,
        value: LOAD_ARCHIVED_COMMAND_VALUE,
        message: panelView.hiddenArchivedNoticeMessage,
        statusMessage: panelView.visibleStatusMessage,
        label: controls.loadArchivedCharacters,
      })
    }
    return items
  }, [
    controls.loadArchivedCharacters,
    operatorBadgeText,
    panelView.hiddenArchivedNoticeMessage,
    panelView.shouldShowHiddenArchivedNotice,
    panelView.shouldShowSuggestions,
    panelView.suggestionViewModels,
    panelView.visibleStatusMessage,
  ])

  useIsomorphicLayoutEffect(() => {
    comboboxItemsRef.current = comboboxItems
  }, [comboboxItems])

  return (
    <section
      ref={rootRef}
      id="commission-search"
      data-search-island="true"
      className="mt-4 mb-6 md:mt-4 md:mb-8 lg:mt-6 lg:mb-10"
      data-locale={activeLocale}
    >
      {/* Idle discovery row: compact rounded-lg Spotlight trigger + rounded-full featured tag pills. */}
      <div
        ref={popularRowRef}
        id="search-popular-keywords"
        className={cn(
          'flex min-h-8.5 w-full items-center gap-2 text-xs text-gray-500 dark:text-gray-400',
          hasActiveQuery && 'hidden',
        )}
      >
        <div className="flex shrink-0">
          <Button
            ref={browseTriggerRef}
            id="search-browse-trigger"
            type="button"
            variant="secondary"
            size="sm"
            className="font-normal text-gray-600 dark:text-gray-400"
            onPointerDown={prepareSearchInteraction}
            onFocus={prepareSearchInteraction}
            onClick={() => {
              const isDesktop = window.matchMedia?.(DESKTOP_PANEL_QUERY).matches ?? false
              openPanel(isDesktop
                ? { toggle: true }
                : {})
            }}
          >
            <IconSearch className="size-3.5 shrink-0 text-gray-500 dark:text-gray-400" stroke={1.8} aria-hidden="true" />
            <span className="hidden md:inline">{controls.searchAndTagsLabel}</span>
            <span className="md:hidden">{controls.browseKeywordsTitle}</span>
            <kbd
              data-search-shortcut-hint=""
              className="ml-0.5 hidden rounded-sm border border-gray-300/80 bg-white/70 px-1 py-px font-mono text-2xs/3.5 font-normal text-gray-500 lg:inline-flex dark:border-gray-700 dark:bg-black/30 dark:text-gray-400"
            >
              {shortcutLabel}
            </kbd>
          </Button>
        </div>

        <ul
          ref={keywordListRef}
          id="search-keyword-list"
          className={cn(
            '-my-1 -ml-1 flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto py-1 pr-6 pl-1 motion-safe:transition-[visibility,opacity] motion-safe:duration-200 motion-safe:ease-out',
            popularKeywords.length === 0 && 'invisible opacity-0',
          )}
        >
          {popularKeywords.map((keyword, index) => (
            <li
              key={keyword}
              className={index >= 4
                ? 'shrink-0 hidden lg:block'
                : 'shrink-0'}
            >
              <Badge
                variant="chip"
                className="h-8 px-3 pointer-coarse:min-h-11"
                render={(
                  <button
                    type="button"
                    data-keyword={keyword}
                    onPointerDown={prepareSearchInteraction}
                    onClick={() => applyPopularKeyword(keyword, 'row')}
                  />
                )}
              >
                {keyword}
              </Badge>
            </li>
          ))}
        </ul>
      </div>

      {/* Active search bar: full-width restrained rounded-lg bar; contracts right-to-left back to the trigger on clear. */}
      <div
        id="search-active-bar"
        className={cn(
          'min-h-8.5 w-full items-center',
          hasActiveQuery
            ? 'flex'
            : 'hidden',
        )}
      >
        <div
          ref={activePillRef}
          data-search-active-pill="true"
          className="flex h-8 w-full items-center rounded-lg border border-gray-300/90 bg-gray-900/5 text-gray-900 transition-colors pointer-coarse:min-h-11 has-[#search-active-edit:hover]:border-gray-400 has-[#search-active-edit:hover]:bg-gray-900/8 has-[#search-active-edit:focus-visible]:outline-2 has-[#search-active-edit:focus-visible]:outline-offset-2 has-[#search-active-edit:focus-visible]:outline-gray-500 dark:border-gray-600/80 dark:bg-white/8 dark:text-gray-100 dark:has-[#search-active-edit:hover]:border-gray-500 dark:has-[#search-active-edit:hover]:bg-white/12 dark:has-[#search-active-edit:focus-visible]:outline-gray-400"
        >
          <Button
            ref={activeEditRef}
            id="search-active-edit"
            type="button"
            variant="unstyled"
            size="none"
            aria-label={controls.searchCommissions}
            aria-describedby="search-active-query-text search-active-count"
            className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-l-lg pr-2 pl-3 text-left text-caption font-medium focus-visible:outline-hidden md:cursor-text"
            onClick={() => openPanel({ focusCursor: 'end' })}
          >
            <IconSearch
              className="size-3.5 shrink-0 text-gray-500 dark:text-gray-400"
              stroke={1.8}
              aria-hidden="true"
            />
            <span id="search-active-query-text" className="min-w-0 flex-1 truncate">
              {trimmedQuery}
            </span>
            <span
              id="search-active-count"
              className="shrink-0 text-xs font-normal text-gray-500 tabular-nums dark:text-gray-400"
            >
              {activeCountLabel}
            </span>
          </Button>
          <Button
            ref={clearBtnRef}
            id="search-clear"
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!hasActiveQuery}
            aria-label={controls.clearSearch}
            className="mr-0.5 text-gray-500 hover:bg-transparent hover:opacity-70 focus-visible:outline-offset-0 pointer-coarse:size-11 dark:text-gray-400 dark:hover:bg-transparent"
            onClick={(event) => {
              clearQuery({
                keepPanelOpen: false,
                focusInput: false,
                focusBrowseTrigger: event.detail === 0,
              })
            }}
          >
            <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {isListHydrationFailed && hasActiveQuery && (
        <div
          data-search-list-hydration-error="true"
          role="status"
          className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-gray-200/80 bg-gray-100/60 px-3 py-2 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300"
        >
          <span>{controls.listHydrationFailed}</span>
          <Button
            type="button"
            variant="unstyled"
            size="none"
            data-search-list-hydration-retry="true"
            data-link-style="true"
            onClick={retryListHydration}
            className={cn(
              'shrink-0 font-medium text-gray-800 hover:opacity-70 dark:text-gray-100',
              FOCUS_OUTLINE_CLASS,
            )}
          >
            {controls.retrySearchIndex}
          </Button>
        </div>
      )}

      {/* Unified Search + Tags Spotlight (>= 48rem) & full-screen frosted mobile sheet (< 48rem) */}
      <Dialog
        open={dialogOpen}
        modal={true}
        onOpenChange={handleDialogOpenChange}
        onOpenChangeComplete={handleDialogOpenChangeComplete}
      >
        <DialogPortal keepMounted>
          <DialogBackdrop
            ref={backdropRef}
            variant="spotlight"
            data-search-backdrop="true"
            data-closing={isClosing
              ? ''
              : undefined}
            className="z-85"
          />
          <DialogViewport
            variant="spotlight"
            className="pointer-events-none z-85"
          >
            <DialogPopup
              ref={popupRef}
              id="search-browse-popover"
              variant="spotlight"
              aria-label={controls.searchAndTagsLabel}
              data-closing={isClosing
                ? ''
                : undefined}
              initialFocus={() => (
                pendingFocusActionRef.current === 'none'
                  ? false
                  : inputRef.current
              )}
              finalFocus={() => {
                if (!pendingRestoreFocusRef.current)
                  return false
                const opener = lastOpenerRef.current
                if (isFocusableVisible(opener))
                  return opener
                const fallback = normalizeQuery(queryRef.current)
                  ? activeEditRef.current
                  : browseTriggerRef.current
                return isFocusableVisible(fallback)
                  ? fallback
                  : false
              }}
              className="pointer-events-auto m-auto w-(--search-browse-width) flex-col overflow-hidden p-0 [&:not([hidden])]:flex"
            >
              <Combobox<SpotlightSuggestionOption>
                id="search-suggestion"
                inline
                open={panelView.shouldShowSuggestions}
                items={comboboxItems}
                filter={null}
                autoHighlight
                highlightItemOnHover={false}
                inputValue={inputText}
                value={null as SpotlightSuggestionOption | null}
                itemToStringLabel={item => item?.value ?? ''}
                itemToStringValue={item => item?.value ?? ''}
                isItemEqualToValue={(a, b) => a?.value === b?.value}
                onInputValueChange={(nextValue, details) => {
                  if (details.reason !== 'input-change')
                    return
                  handleInputChange(nextValue)
                }}
                onValueChange={(item, details) => {
                  if (!item)
                    return
                  const fromKeyboard = details.event instanceof KeyboardEvent
                  handleComboboxSelect(item, fromKeyboard)
                }}
                onItemHighlighted={(item) => {
                  highlightedOptionRef.current = item ?? null
                }}
              >
                {/* On mobile this surface owns the full-screen frosted backdrop and 220ms opacity fade so
                    [data-browse-close] stays opaque from frame 0 during its 6rem <-> 2.5rem capsule morph. */}
                <div data-browse-surface="true" className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {/* Borderless search header aligned to the 24px (px-6) chip wall & footer rail */}
                  <div
                    data-search-panel-header="true"
                    className="flex shrink-0 items-center gap-2.5 border-b border-gray-200/75 px-6 max-md:gap-3 max-md:pt-14 max-md:pb-4 md:h-12 md:py-0 dark:border-gray-800/90"
                  >
                    <IconSearch
                      aria-hidden="true"
                      stroke={1.8}
                      className="size-4 shrink-0 text-gray-400 max-md:size-5 dark:text-gray-500"
                    />
                    <label htmlFor="commission-search-input" className="sr-only">
                      {controls.searchCommissions}
                    </label>
                    <ComboboxInput
                      ref={inputRef}
                      id="commission-search-input"
                      variant="plain"
                      type="text"
                      placeholder={controls.searchInputPlaceholder}
                      autoComplete="off"
                      aria-label={controls.searchCommissions}
                      aria-controls="search-suggestion-list"
                      aria-expanded={panelView.shouldShowSuggestions}
                      aria-autocomplete="list"
                      className="h-auto min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent p-0 text-[0.9375rem]/[1.375rem] font-medium tracking-[-0.01em] text-gray-900 placeholder:font-normal placeholder:text-gray-500 focus-visible:outline-hidden max-md:text-base/6 sm:text-[0.9375rem]/[1.375rem] pointer-coarse:min-h-11 dark:text-gray-100 dark:placeholder:text-gray-400"
                      onPointerDown={prepareSearchInteraction}
                      onFocus={prepareSearchInteraction}
                      onCompositionStart={handleCompositionStart}
                      onCompositionEnd={handleCompositionEnd}
                      onKeyDown={handleInputKeyDown}
                    />
                    <span
                      id="search-panel-count"
                      className={cn(
                        'shrink-0 text-xs text-gray-500 tabular-nums dark:text-gray-400',
                        !showPanelCount && 'hidden',
                      )}
                    >
                      {panelCountLabel}
                    </span>
                    <Button
                      id="search-panel-clear"
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={!panelView.hasInputText}
                      aria-label={controls.clearSearch}
                      className={cn(
                        'text-gray-500 hover:bg-transparent hover:opacity-70 pointer-coarse:size-11 dark:text-gray-400 dark:hover:bg-transparent',
                        !panelView.hasInputText && 'hidden',
                      )}
                      onClick={() => clearQuery({ keepPanelOpen: true, focusInput: true })}
                    >
                      <IconX className="size-4.5" stroke={1.8} aria-hidden="true" />
                    </Button>
                    <kbd
                      data-search-esc-hint=""
                      className={cn(
                        'hidden shrink-0 items-center rounded-sm border border-gray-300/80 bg-gray-100/70 px-1.5 py-0.5 font-mono text-2xs/3.5 text-gray-500 dark:border-gray-700 dark:bg-white/6 dark:text-gray-400',
                        !panelView.hasInputText && 'md:inline-flex',
                      )}
                    >
                      ESC
                    </kbd>
                  </div>

                  {/* Scrollable body: switches seamlessly between live typing suggestions and the character/artist chip field */}
                  <div data-search-panel-body="true" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {isListHydrationFailed && (
                      <div
                        data-search-list-hydration-error="true"
                        role="status"
                        className="flex items-center justify-between gap-3 border-b border-gray-200/75 px-6 py-2.5 text-xs text-gray-600 dark:border-gray-800/90 dark:text-gray-300"
                      >
                        <span>{controls.listHydrationFailed}</span>
                        <Button
                          type="button"
                          variant="unstyled"
                          size="none"
                          data-search-list-hydration-retry="true"
                          data-link-style="true"
                          onClick={retryListHydration}
                          className={cn(
                            'shrink-0 font-medium text-gray-800 underline-offset-2 hover:opacity-70 dark:text-gray-100',
                            FOCUS_OUTLINE_CLASS,
                          )}
                        >
                          {controls.retrySearchIndex}
                        </Button>
                      </div>
                    )}

                    {panelView.hasIndexError && (
                      <div
                        data-search-index-error="true"
                        role="status"
                        className="flex items-center justify-between gap-3 border-b border-gray-200/75 px-6 py-2.5 text-xs text-gray-600 dark:border-gray-800/90 dark:text-gray-300"
                      >
                        <span>{controls.searchIndexLoadFailed}</span>
                        <Button
                          type="button"
                          variant="unstyled"
                          size="none"
                          data-search-index-retry="true"
                          data-link-style="true"
                          onClick={() => requestSearchIndex({ retry: true })}
                          className={cn(
                            'shrink-0 font-medium text-gray-800 underline-offset-2 hover:opacity-70 dark:text-gray-100',
                            FOCUS_OUTLINE_CLASS,
                          )}
                        >
                          {controls.retrySearchIndex}
                        </Button>
                      </div>
                    )}

                    {!panelView.hasIndexError && panelView.hasFuseError && panelView.canRetryFuse && (
                      <div
                        data-search-fuse-error="true"
                        role="status"
                        className="flex items-center justify-between gap-3 border-b border-gray-200/75 px-6 py-2.5 text-xs text-gray-600 dark:border-gray-800/90 dark:text-gray-300"
                      >
                        <span>{controls.fuseSearchDegraded}</span>
                        <Button
                          type="button"
                          variant="unstyled"
                          size="none"
                          data-search-fuse-retry="true"
                          data-link-style="true"
                          onClick={retryFuseHydration}
                          className={cn(
                            'shrink-0 font-medium text-gray-800 underline-offset-2 hover:opacity-70 dark:text-gray-100',
                            FOCUS_OUTLINE_CLASS,
                          )}
                        >
                          {controls.retrySearchIndex}
                        </Button>
                      </div>
                    )}

                    <ComboboxList
                      id="search-suggestion-list"
                      render={<ul />}
                      className={cn(
                        'max-h-none space-y-0.5 overflow-visible px-3 py-2.5 max-md:px-4 max-md:pb-14',
                        !panelView.shouldShowSuggestions && 'hidden',
                      )}
                    >
                      {comboboxItems.map((option, index) => {
                        if (option.kind === 'load-archived') {
                          return (
                            <li
                              key={option.id}
                              role="presentation"
                              className="mt-1 border-t border-gray-200/80 pt-1 dark:border-gray-700/80"
                            >
                              <ComboboxItem
                                value={option}
                                index={index}
                                showIndicator={false}
                                data-value={LOAD_ARCHIVED_COMMAND_VALUE}
                                className={SUGGESTION_ITEM_CLASS}
                              >
                                <span className="flex w-full items-start gap-3 whitespace-normal">
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-xs/4 wrap-break-word whitespace-normal">
                                      {option.message}
                                    </span>
                                    <span className="mt-0.5 block text-2xs/4 text-gray-500 dark:text-gray-400">
                                      {option.statusMessage}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-2xs/4 text-gray-500 dark:text-gray-400">
                                    {option.label}
                                  </span>
                                </span>
                              </ComboboxItem>
                            </li>
                          )
                        }

                        return (
                          <ComboboxItem
                            key={option.id}
                            render={<li />}
                            value={option}
                            index={index}
                            showIndicator={false}
                            data-value={option.value}
                            className={SUGGESTION_ITEM_CLASS}
                          >
                            <span className="flex w-full items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className="w-3.5 shrink-0 text-center text-xs text-gray-400 dark:text-gray-500"
                              >
                                →
                              </span>
                              <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                                <span className="flex min-w-0 items-baseline gap-1.5 truncate">
                                  {option.badgeText && (
                                    <span className={BADGE_CLASS}>{option.badgeText}</span>
                                  )}
                                  <span className="truncate font-medium">{option.vm.term}</span>
                                  {option.vm.relatedTerms.length > 0 && (
                                    <span className="truncate text-xs text-gray-500 dark:text-gray-400">
                                      (
                                      {option.vm.relatedTerms.join(' / ')}
                                      )
                                    </span>
                                  )}
                                </span>
                                <span className="flex shrink-0 items-baseline gap-2 font-mono text-2xs/4 text-gray-500 tabular-nums dark:text-gray-400">
                                  <span className="hidden sm:inline">
                                    {controls.sourcePrefix}
                                    {' '}
                                    {option.vm.sourcesLabel}
                                  </span>
                                  <span>{option.vm.matchCountLabel}</span>
                                </span>
                              </span>
                            </span>
                          </ComboboxItem>
                        )
                      })}
                    </ComboboxList>

                    <p
                      id="search-panel-empty-hint"
                      className={cn(
                        'px-6 py-6 text-sm text-gray-500 dark:text-gray-400',
                        !panelView.showEmptyHint && 'hidden',
                      )}
                    >
                      {panelView.showEmptyHint
                        ? panelView.visibleStatusMessage
                        : ''}
                    </p>

                    {hasBrowseSections && (
                      <div
                        data-browse-sections="true"
                        className={cn(
                          'px-6 pt-4.5 pb-5 max-md:px-6 max-md:pt-5 max-md:pb-14',
                          panelView.showTypingMode && 'hidden',
                        )}
                      >
                        {activeBrowseSections.length > 0 && (
                          <div data-browse-column="true">
                            {activeBrowseCharactersLabel && (
                              <h2 data-browse-heading="true">{activeBrowseCharactersLabel}</h2>
                            )}
                            {activeBrowseSections.map(section => (
                              <section key={section.kind ?? section.label}>
                                {activeBrowseCharactersLabel
                                  ? <h3 className="sr-only">{section.label}</h3>
                                  : <h2 className="sr-only">{section.label}</h2>}
                                <ul>
                                  {section.groups.map((group) => {
                                    const charLower = group.character.trim().toLowerCase()
                                    const isCharActive = panelView.activePositiveTerms.has(charLower)
                                    const isNameOnly = group.coCharacters.length + group.keywords.length === 0
                                    return (
                                      <li
                                        key={group.character}
                                        data-browse-group="true"
                                        data-browse-name-only={isNameOnly
                                          ? 'true'
                                          : undefined}
                                      >
                                        <Toggle
                                          type="button"
                                          variant="unstyled"
                                          size="none"
                                          pressed={Boolean(isCharActive)}
                                          data-browse-term={group.character}
                                          data-browse-name="true"
                                          data-browse-active={isCharActive
                                            ? 'true'
                                            : undefined}
                                          className={FOCUS_OUTLINE_CLASS}
                                          onClick={event => handleBrowseChipClick(event, group.character)}
                                        >
                                          {group.character}
                                        </Toggle>
                                        {!isNameOnly && (
                                          <ul>
                                            {group.coCharacters.map((coCharacter) => {
                                              const coLower = coCharacter.trim().toLowerCase()
                                              const isCoActive = panelView.activePositiveTerms.has(charLower)
                                                && panelView.activePositiveTerms.has(coLower)
                                              return (
                                                <li key={coCharacter}>
                                                  <Toggle
                                                    type="button"
                                                    variant="unstyled"
                                                    size="none"
                                                    pressed={Boolean(isCoActive)}
                                                    data-browse-term={coCharacter}
                                                    data-browse-scope={group.character}
                                                    aria-label={`${group.character} ${coCharacter}`}
                                                    data-browse-keyword="true"
                                                    data-browse-active={isCoActive
                                                      ? 'true'
                                                      : undefined}
                                                    className={FOCUS_OUTLINE_CLASS}
                                                    onClick={event => handleBrowseChipClick(event, coCharacter, group.character)}
                                                  >
                                                    <span aria-hidden="true">w/</span>
                                                    {' '}
                                                    {coCharacter}
                                                  </Toggle>
                                                </li>
                                              )
                                            })}
                                            {group.keywords.map((keyword) => {
                                              const kwLower = keyword.trim().toLowerCase()
                                              const isKwActive = panelView.activePositiveTerms.has(kwLower)
                                              return (
                                                <li key={keyword}>
                                                  <Toggle
                                                    type="button"
                                                    variant="unstyled"
                                                    size="none"
                                                    pressed={Boolean(isKwActive)}
                                                    data-browse-term={keyword}
                                                    data-browse-keyword="true"
                                                    data-browse-active={isKwActive
                                                      ? 'true'
                                                      : undefined}
                                                    className={FOCUS_OUTLINE_CLASS}
                                                    onClick={event => handleBrowseChipClick(event, keyword)}
                                                  >
                                                    {keyword}
                                                  </Toggle>
                                                </li>
                                              )
                                            })}
                                          </ul>
                                        )}
                                      </li>
                                    )
                                  })}
                                </ul>
                              </section>
                            ))}
                          </div>
                        )}
                        {activeBrowseArtists && activeBrowseArtists.creators.length > 0 && (
                          <div data-browse-column="true">
                            <h2 data-browse-heading="true">{activeBrowseArtists.label}</h2>
                            <ul data-browse-artists="true">
                              {activeBrowseArtists.creators.map((creator) => {
                                const creatorLower = creator.trim().toLowerCase()
                                const isCreatorActive = panelView.activePositiveTerms.has(creatorLower)
                                return (
                                  <li key={creator}>
                                    <Toggle
                                      type="button"
                                      variant="unstyled"
                                      size="none"
                                      pressed={Boolean(isCreatorActive)}
                                      data-browse-term={creator}
                                      data-browse-keyword="true"
                                      data-browse-active={isCreatorActive
                                        ? 'true'
                                        : undefined}
                                      className={FOCUS_OUTLINE_CLASS}
                                      onClick={event => handleBrowseChipClick(event, creator)}
                                    >
                                      {creator}
                                    </Toggle>
                                  </li>
                                )
                              })}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Sticky bottom tap shield absorbs stray taps over the masked-out fade zone around the mobile close button
                        without blocking native touch scrolling inside [data-search-panel-body]. */}
                    <div
                      aria-hidden="true"
                      data-browse-bottom-shield="true"
                      className="sticky bottom-0 z-10 h-[max(3.5rem,calc(env(safe-area-inset-bottom)+2.25rem))] w-full shrink-0 md:hidden"
                    />
                  </div>

                  {/* Desktop quiet footer */}
                  <div
                    data-search-panel-footer="true"
                    className="hidden shrink-0 items-center justify-between gap-3 border-t border-gray-200/75 px-6 py-2.5 font-mono text-2xs text-gray-500 md:flex dark:border-gray-800/90 dark:text-gray-400"
                  >
                    <span>{controls.searchSyntaxHint}</span>
                    <span data-search-footer-hint="">{footerHintText}</span>
                  </div>
                </div>

                {/* Mobile centered close button sharing the 6rem <-> 2.5rem capsule morph & -45deg -> 0deg X bloom. */}
                <div className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 md:hidden">
                  <DialogClose
                    type="button"
                    data-browse-close="true"
                    aria-label={controls.closeSearchPanel}
                    className={STYLES.floatingButton}
                  >
                    <IconX
                      data-browse-close-icon="true"
                      className="size-5"
                      stroke={1.8}
                      aria-hidden="true"
                    />
                  </DialogClose>
                </div>
              </Combobox>
            </DialogPopup>
          </DialogViewport>
        </DialogPortal>
      </Dialog>

      {/* Live region for screen reader announcements */}
      <p ref={liveRef} id="search-live-region" aria-live="polite" className="sr-only" />
    </section>
  )
}

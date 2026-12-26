import type { AdminBootstrapData, AdminCommissionSearchRow, CharacterRow, CommissionRow } from '@commission-index/domain'
import type { ReactNode } from 'react'
import type { DiscardGuard } from '../components/edit/CommissionSheetDrawer'
import type { AdminOverviewPayload } from '../lib/adminApi'
import { Alert, AlertDescription } from '@commission-index/ui/alert'
import { Button } from '@commission-index/ui/button'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@commission-index/ui/collapsible'
import { Spinner } from '@commission-index/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@commission-index/ui/tabs'
import { IconChevronDown, IconPencil } from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { AdminBootstrapStatus } from '../components/AdminBootstrapStatus'
import { commissionEditDrawerLoader } from '../components/edit/commissionEditDrawerLoader'
import { FloatingNotice } from '../components/FloatingNotice'
import { useBootstrapFreshness } from '../hooks/useBootstrapFreshness'
import { useHasOpened } from '../hooks/useHasOpened'
import { useWebsiteRebuildStatus } from '../hooks/useWebsiteRebuildStatus'
import { AdminAnalyticsNotConfiguredError, fetchAdminInterest, fetchAdminLinkClicks, fetchAdminOverviewPayload, getAdminApiBaseUrl, readCachedAdminJson } from '../lib/adminApi'
import { cn } from '../lib/cn'
import { compareCommissionsByDate, formatCommissionPublicId, getCommissionAccessibleLabel, getCommissionTitle, toCommissionRow } from '../lib/commissionPresentation'
import { subscribeToDataUpdates } from '../lib/dataUpdateSignal'
import { rankPopularCommissions } from '../lib/popularCommissions'
import { getCommissionSourceImageUrl, readPreviewImageVersion, subscribePreviewImageVersion } from '../lib/sourceImagePreview'
import { rankUnpublishedInterest } from '../lib/unpublishedInterest'
import { dismissWebsiteRebuildNotice, queueWebsiteRebuild } from '../lib/websiteRebuild'

const emptyCharacters: CharacterRow[] = []
const emptySearchRows: AdminCommissionSearchRow[] = []

const focusOutlineClass
  = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400'

interface EditSession {
  commission: CommissionRow
  seq: number
}

interface OverviewState {
  errorMessage: string | null
  isLoading: boolean
  payload: AdminOverviewPayload | null
  partialPayload: Partial<AdminOverviewPayload>
}

type OverviewAction
  = { type: 'loading' }
    | { type: 'partial', partial: Partial<AdminOverviewPayload> }
    | { type: 'loaded', payload: AdminOverviewPayload }
    | { type: 'failed', message: string }

function createInitialOverviewState(): OverviewState {
  const payload = readCachedAdminJson<AdminOverviewPayload>('/api/admin/overview')
  return {
    payload,
    partialPayload: payload ?? {},
    errorMessage: null,
    isLoading: payload === null,
  }
}

function overviewReducer(state: OverviewState, action: OverviewAction): OverviewState {
  switch (action.type) {
    case 'loading': return state.isLoading && state.errorMessage === null
      ? state
      : { ...state, isLoading: true, errorMessage: null }
    case 'partial': return {
      ...state,
      partialPayload: {
        ...state.partialPayload,
        ...action.partial,
      },
    }
    case 'loaded': return {
      payload: action.payload,
      partialPayload: action.payload,
      isLoading: false,
      errorMessage: null,
    }
    case 'failed': return { ...state, errorMessage: action.message, isLoading: false }
  }
}

type AnalyticsStatus = 'loading' | 'ready' | 'not-connected' | 'error'

interface AnalyticsState<T> {
  status: AnalyticsStatus
  payload: T | null
}

type AnalyticsAction<T>
  = { type: 'loading' }
    | { type: 'loaded', payload: T }
    | { type: 'failed', status: 'not-connected' | 'error' }

function analyticsReducer<T>(state: AnalyticsState<T>, action: AnalyticsAction<T>): AnalyticsState<T> {
  switch (action.type) {
    // A cached ranking stays visible while it refreshes in the background.
    case 'loading': return state.payload
      ? state
      : { ...state, status: 'loading' }
    case 'loaded': return { status: 'ready', payload: action.payload }
    case 'failed': return { ...state, status: action.status }
  }
}

// Independent of the overview payload: a missing analytics key or a Rybbit outage must not fail the page.
function useAnalyticsFeed<T>(
  pathname: string,
  load: (options: { signal: AbortSignal, preferPreloaded: boolean, bypassCache: boolean }) => Promise<T>,
  reloadToken: number,
) {
  const [state, dispatch] = useReducer(analyticsReducer<T>, pathname, (cachePath): AnalyticsState<T> => {
    const payload = readCachedAdminJson<T>(cachePath)
    return {
      status: payload ? 'ready' : 'loading',
      payload,
    }
  })
  const [retryToken, setRetryToken] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const isInitialLoad = reloadToken === 0 && retryToken === 0
    dispatch({ type: 'loading' })
    void load({
      signal: controller.signal,
      preferPreloaded: isInitialLoad,
      bypassCache: !isInitialLoad,
    })
      .then((payload) => {
        if (!controller.signal.aborted)
          dispatch({ type: 'loaded', payload })
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          dispatch({
            type: 'failed',
            status: error instanceof AdminAnalyticsNotConfiguredError
              ? 'not-connected'
              : 'error',
          })
        }
      })
    return () => controller.abort()
  }, [load, reloadToken, retryToken])

  const retry = useCallback(() => setRetryToken(value => value + 1), [])
  return [state, retry] as const
}

const placeholderStyles = 'rounded-xl border border-dashed border-gray-300 px-4 py-8 text-sm leading-relaxed text-gray-500 dark:border-gray-700 dark:text-gray-400'
const galleryStyles = 'grid gap-x-5 gap-y-6 @min-[34rem]/workspace:grid-cols-2 @min-[62rem]/workspace:grid-cols-3'
// Six cards fill the one-, two- and three-column grids evenly.
const rankingLimit = 6

type RankingKey = 'latest' | 'wanted' | 'popular'

const rankingTabs: Array<{ key: RankingKey, label: string }> = [
  { key: 'latest', label: 'Latest' },
  { key: 'wanted', label: 'Most wanted' },
  { key: 'popular', label: 'Popular' },
]

export function AdminOverviewPage() {
  const [state, dispatch] = useReducer(overviewReducer, undefined, createInitialOverviewState)
  const [overviewReloadToken, setOverviewReloadToken] = useState(0)
  const [analyticsReloadToken, setAnalyticsReloadToken] = useState(0)
  const [editSession, setEditSession] = useState<EditSession | null>(null)
  const [pendingCommissionId, setPendingCommissionId] = useState<number | null>(null)
  const [loadError, setLoadError] = useState<{ item: AdminCommissionSearchRow, message: string, retryable: boolean } | null>(null)
  const [chunkError, setChunkError] = useState<{ item: AdminCommissionSearchRow, message: string } | null>(null)
  const editingCommission = editSession?.commission ?? null
  const activeSessionSeq = editSession?.seq ?? null
  const hasOpenedEditDrawer = useHasOpened(editSession !== null)
  const {
    hasPending,
    isDispatching,
    message: rebuildMessage,
    status: visibleRebuildStatus,
  } = useWebsiteRebuildStatus()
  const [activeRanking, setActiveRanking] = useState<RankingKey>('latest')
  const openRequestSeqRef = useRef(0)
  const editSessionSeqRef = useRef(0)
  const activeEditSessionSeqRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const drawerDiscardGuardRef = useRef<DiscardGuard | null>(null)
  const activeRankingRef = useRef<RankingKey>(activeRanking)
  const pendingCommissionIdRef = useRef<number | null>(null)
  const isOverviewLoadingRef = useRef(state.isLoading)
  const lastOpenedRef = useRef<{ commissionId: number, tab: RankingKey } | null>(null)
  const pendingFocusRestoreRef = useRef<{ commissionId: number, tab: RankingKey } | null>(null)
  const triggerOverviewReload = useCallback(() => {
    isOverviewLoadingRef.current = true
    dispatch({ type: 'loading' })
    setOverviewReloadToken(value => value + 1)
  }, [])
  const {
    beginEffectRequest,
    ensureFreshBootstrap,
    getLatestFreshBootstrap,
    isCurrentVersion,
    markFailed,
    markFresh,
    scheduleReload: scheduleOverviewReload,
  } = useBootstrapFreshness(triggerOverviewReload)
  const reloadOverview = useCallback(() => {
    void scheduleOverviewReload()
  }, [scheduleOverviewReload])
  const reloadAll = useCallback(() => {
    void scheduleOverviewReload()
    setAnalyticsReloadToken(value => value + 1)
  }, [scheduleOverviewReload])
  const [interest, retryInterest] = useAnalyticsFeed('/api/admin/interest', fetchAdminInterest, analyticsReloadToken)
  const [linkClicks, retryLinkClicks] = useAnalyticsFeed('/api/admin/link-clicks', fetchAdminLinkClicks, analyticsReloadToken)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      openRequestSeqRef.current += 1
      activeEditSessionSeqRef.current = null
      pendingCommissionIdRef.current = null
    }
  }, [])

  useEffect(() => {
    activeRankingRef.current = activeRanking
  }, [activeRanking])

  useEffect(() => {
    isOverviewLoadingRef.current = state.isLoading
  }, [state.isLoading])

  useEffect(() => {
    const controller = new AbortController()
    let isDisposed = false
    const version = beginEffectRequest()
    dispatch({ type: 'loading' })
    void fetchAdminOverviewPayload({
      signal: controller.signal,
      preferPreloaded: overviewReloadToken === 0,
      onBootstrapError: (error) => {
        if (isDisposed || controller.signal.aborted || !isCurrentVersion(version)) {
          return
        }
        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }
        markFailed(version)
      },
      onPartial: (partial) => {
        if (isDisposed || controller.signal.aborted || !isCurrentVersion(version)) {
          return
        }
        dispatch({ type: 'partial', partial })
        if (partial.bootstrap) {
          markFresh(version, partial.bootstrap)
        }
      },
    })
      .then((payload) => {
        if (isDisposed || controller.signal.aborted || !isCurrentVersion(version)) {
          return
        }
        dispatch({ type: 'loaded', payload })
        markFresh(version, payload.bootstrap)
      })
      .catch((error) => {
        if (isDisposed || controller.signal.aborted || !isCurrentVersion(version)) {
          return
        }
        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }
        dispatch({
          type: 'failed',
          message: error instanceof Error
            ? error.message
            : 'Could not load overview.',
        })
        markFailed(version)
      })
    return () => {
      isDisposed = true
      controller.abort()
    }
  }, [
    beginEffectRequest,
    isCurrentVersion,
    markFailed,
    markFresh,
    overviewReloadToken,
  ])

  const { payload, partialPayload } = state
  const resolvedBootstrap = partialPayload.bootstrap ?? payload?.bootstrap ?? null
  const resolvedAliases = partialPayload.aliases ?? payload?.aliases ?? null
  const resolvedSuggestion = partialPayload.suggestion ?? payload?.suggestion ?? null
  const resolvedHealth = partialPayload.health ?? payload?.health ?? null
  const characters = resolvedBootstrap?.characters
  const metrics = useMemo(() => {
    const count = (value: number | undefined) => value === undefined
      ? '—'
      : String(value)
    return [
      {
        label: 'Commissions',
        value: count(characters?.reduce((total, row) => total + row.commissionCount, 0)),
        detail: 'Indexed works',
      },
      {
        label: 'Characters',
        value: count(characters?.length),
        detail: `${count(characters?.filter(row => row.status === 'active').length)} active · ${count(characters?.filter(row => row.status !== 'active').length)} archived`,
      },
      {
        label: 'Aliases',
        value: resolvedAliases
          ? String(resolvedAliases.characterAliases.length + resolvedAliases.creatorAliases.length + resolvedAliases.keywordAliases.length)
          : '—',
        // A fixed caption: one that changed length when data arrived would move the Publish card below it.
        detail: 'Character, creator & keyword',
      },
      {
        label: 'Featured keywords',
        value: count(resolvedSuggestion?.featuredKeywords.length),
        detail: 'Shown as search suggestions',
      },
    ]
  }, [characters, resolvedAliases, resolvedSuggestion])
  const searchRows = resolvedBootstrap?.commissionSearchRows ?? null
  const latest = useMemo(
    () => searchRows?.toSorted(compareCommissionsByDate).slice(0, rankingLimit) ?? [],
    [searchRows],
  )
  const mostWanted = useMemo(
    () => searchRows && interest.payload
      ? rankUnpublishedInterest(searchRows, interest.payload.counts, rankingLimit)
      : [],
    [interest.payload, searchRows],
  )
  const popular = useMemo(
    () => searchRows && linkClicks.payload
      ? rankPopularCommissions(searchRows, linkClicks.payload.clicks, interest.payload?.counts ?? {}, rankingLimit)
      : [],
    [interest.payload, linkClicks.payload, searchRows],
  )
  const activePanelRows = useMemo(() => {
    if (activeRanking === 'latest') {
      return latest
    }
    if (activeRanking === 'wanted') {
      return mostWanted.map(entry => entry.row)
    }
    return popular.map(entry => entry.row)
  }, [
    activeRanking,
    latest,
    mostWanted,
    popular,
  ])
  const overviewLoading = !payload && state.isLoading

  const cancelPendingOpen = useCallback(() => {
    openRequestSeqRef.current += 1
    pendingCommissionIdRef.current = null
    setPendingCommissionId(null)
    setLoadError(null)
    setChunkError(null)
  }, [])

  const handleSelectRanking = useCallback((tab: RankingKey) => {
    if (tab === activeRankingRef.current) {
      return
    }
    activeRankingRef.current = tab
    cancelPendingOpen()
    pendingFocusRestoreRef.current = null
    setActiveRanking(tab)
  }, [cancelPendingOpen])

  const prefetchEditDrawer = useCallback(() => {
    void commissionEditDrawerLoader.load().catch(() => {})
  }, [])

  const openEditSession = useCallback((commission: CommissionRow) => {
    lastOpenedRef.current = { commissionId: commission.id, tab: activeRankingRef.current }
    const sessionSeq = editSessionSeqRef.current + 1
    editSessionSeqRef.current = sessionSeq
    activeEditSessionSeqRef.current = sessionSeq
    setChunkError(null)
    setEditSession({ commission, seq: sessionSeq })
  }, [])

  const selectCommission = useCallback((item: AdminCommissionSearchRow, forceRefresh = false) => {
    setLoadError(null)
    setChunkError(null)
    pendingFocusRestoreRef.current = null

    const finishWithBootstrap = (
      target: AdminCommissionSearchRow,
      freshBootstrap: AdminBootstrapData | null,
      seq: number,
    ) => {
      if (!mountedRef.current || openRequestSeqRef.current !== seq) {
        return
      }
      pendingCommissionIdRef.current = null
      setPendingCommissionId(null)

      if (!freshBootstrap) {
        setLoadError({
          item: target,
          message: 'Could not load the latest commission. Try again before editing.',
          retryable: true,
        })
        return
      }

      const freshRow = freshBootstrap.commissionSearchRows.find(row => row.id === target.id)
      if (!freshRow) {
        setLoadError({
          item: target,
          message: 'This commission is no longer available.',
          retryable: false,
        })
        return
      }

      openEditSession(toCommissionRow(freshRow))
    }

    const awaitFreshOrOpen = (target: AdminCommissionSearchRow, force: boolean) => {
      const refreshPromise = ensureFreshBootstrap(force)

      if (!refreshPromise && !force) {
        cancelPendingOpen()
        const latestBootstrap = getLatestFreshBootstrap()
        const freshRow = latestBootstrap
          ? latestBootstrap.commissionSearchRows.find(row => row.id === target.id)
          : target
        if (!freshRow) {
          setLoadError({
            item: target,
            message: 'This commission is no longer available.',
            retryable: false,
          })
          return
        }

        if (commissionEditDrawerLoader.cache.Component) {
          openEditSession(toCommissionRow(freshRow))
          return
        }

        activeEditSessionSeqRef.current = null
        setEditSession(null)
        const seq = openRequestSeqRef.current + 1
        openRequestSeqRef.current = seq
        pendingCommissionIdRef.current = freshRow.id
        setPendingCommissionId(freshRow.id)

        void commissionEditDrawerLoader.load().then(
          () => {
            if (!mountedRef.current || openRequestSeqRef.current !== seq) {
              return
            }
            // Re-check bootstrap freshness in case a data update arrived while the drawer chunk was downloading.
            awaitFreshOrOpen(freshRow, false)
          },
          (error: unknown) => {
            if (!mountedRef.current || openRequestSeqRef.current !== seq) {
              return
            }
            pendingCommissionIdRef.current = null
            setPendingCommissionId(null)
            setChunkError({
              item: freshRow,
              message: error instanceof Error
                ? error.message
                : 'Could not load the commission editor. Try again.',
            })
          },
        )
        return
      }

      if (!refreshPromise) {
        cancelPendingOpen()
        setLoadError({
          item: target,
          message: 'Could not load the latest commission. Try again before editing.',
          retryable: true,
        })
        return
      }

      activeEditSessionSeqRef.current = null
      setEditSession(null)
      const seq = openRequestSeqRef.current + 1
      openRequestSeqRef.current = seq
      pendingCommissionIdRef.current = target.id
      setPendingCommissionId(target.id)
      prefetchEditDrawer()

      void refreshPromise.then((freshBootstrap) => {
        if (!mountedRef.current || openRequestSeqRef.current !== seq) {
          return
        }
        if (!freshBootstrap) {
          finishWithBootstrap(target, null, seq)
          return
        }
        const freshRow = freshBootstrap.commissionSearchRows.find(row => row.id === target.id)
        if (!freshRow || commissionEditDrawerLoader.cache.Component) {
          finishWithBootstrap(target, freshBootstrap, seq)
          return
        }
        awaitFreshOrOpen(freshRow, false)
      })
    }

    awaitFreshOrOpen(item, forceRefresh)
  }, [
    cancelPendingOpen,
    ensureFreshBootstrap,
    getLatestFreshBootstrap,
    openEditSession,
    prefetchEditDrawer,
  ])

  useEffect(() => subscribeToDataUpdates(reloadOverview), [reloadOverview])

  const handleOpenCommission = useCallback((item: AdminCommissionSearchRow, forceRefresh = false) => {
    if (!forceRefresh && (editingCommission?.id === item.id || pendingCommissionIdRef.current === item.id)) {
      return
    }
    const startOpen = () => {
      selectCommission(item, forceRefresh)
    }
    const guard = drawerDiscardGuardRef.current
    if (editingCommission !== null && guard) {
      guard(startOpen)
      return
    }
    startOpen()
  }, [editingCommission, selectCommission])

  const handleCloseDrawer = useCallback(() => {
    cancelPendingOpen()
    activeEditSessionSeqRef.current = null
    setEditSession(null)
  }, [cancelPendingOpen])

  const handleDrawerSaveSuccessForSession = useCallback((sessionSeq: number | null, updated: CommissionRow) => {
    if (sessionSeq !== null && activeEditSessionSeqRef.current === sessionSeq) {
      setEditSession(current => current && current.seq === sessionSeq && current.commission.id === updated.id
        ? { ...current, commission: updated }
        : current)
    }
    reloadOverview()
  }, [reloadOverview])

  const handleDrawerDeleteForSession = useCallback((sessionSeq: number | null) => {
    if (sessionSeq !== null && activeEditSessionSeqRef.current === sessionSeq) {
      cancelPendingOpen()
      activeEditSessionSeqRef.current = null
      setEditSession(null)
    }
    reloadOverview()
  }, [cancelPendingOpen, reloadOverview])

  const handleDrawerSaveSuccess = useCallback((updated: CommissionRow) => {
    handleDrawerSaveSuccessForSession(activeSessionSeq, updated)
  }, [activeSessionSeq, handleDrawerSaveSuccessForSession])

  const handleDrawerDelete = useCallback(() => {
    handleDrawerDeleteForSession(activeSessionSeq)
  }, [activeSessionSeq, handleDrawerDeleteForSession])

  const handleDrawerCloseAutoFocus = useCallback((event: Event) => {
    if (pendingCommissionIdRef.current !== null) {
      return
    }
    const target = lastOpenedRef.current
    if (!target) {
      return
    }
    event.preventDefault()
    const panel = document.getElementById(`overview-panel-${target.tab}`)
    const card = panel?.querySelector<HTMLButtonElement>(
      `button[data-overview-commission-id="${target.commissionId}"]`,
    )
    if (card) {
      card.focus()
      // Keep watching while an overview reload is in flight (e.g. immediately after delete/save)
      // in case the card disappears when the fresh payload arrives.
      pendingFocusRestoreRef.current = isOverviewLoadingRef.current
        ? target
        : null
      return
    }
    document.getElementById(`overview-tab-${target.tab}`)?.focus()
    pendingFocusRestoreRef.current = null
  }, [])

  useEffect(() => {
    if (editingCommission !== null || pendingFocusRestoreRef.current === null) {
      return
    }
    const pending = pendingFocusRestoreRef.current
    const stillVisible = activePanelRows.some(row => row.id === pending.commissionId)
    if (!stillVisible) {
      const active = document.activeElement
      if (!active || active === document.body || active === document.documentElement) {
        document.getElementById(`overview-tab-${pending.tab}`)?.focus()
      }
      pendingFocusRestoreRef.current = null
    }
    else if (!state.isLoading) {
      pendingFocusRestoreRef.current = null
    }
  }, [
    activePanelRows,
    editingCommission,
    state.isLoading,
  ])

  const renderItems = (items: Array<{ row: AdminCommissionSearchRow, metrics?: ListMetric[] }>, isVisiblePanel: boolean) => (
    <ol className={galleryStyles}>
      {items.map(({ row, metrics: itemMetrics }, index) => (
        <CommissionCard
          key={row.id}
          item={row}
          metrics={itemMetrics}
          isLoading={pendingCommissionId === row.id}
          isSelected={editingCommission?.id === row.id}
          onEdit={handleOpenCommission}
          onPrefetch={prefetchEditDrawer}
          isVisiblePanel={isVisiblePanel}
          priority={isVisiblePanel && index < 3}
        />
      ))}
    </ol>
  )

  const panels: Record<RankingKey, { busy: boolean, caption: string | null, content: ReactNode }> = {
    latest: {
      busy: overviewLoading,
      caption: 'Newest by delivery date',
      content: latest.length > 0
        ? renderItems(latest.map(row => ({ row })), activeRanking === 'latest')
        : (
            <p className={placeholderStyles}>
              {resolvedBootstrap
                ? 'No commissions yet.'
                : state.isLoading ? 'Loading commissions…' : 'Commissions are unavailable. Retry loading the overview.'}
            </p>
          ),
    },
    wanted: {
      busy: interest.status === 'loading' || overviewLoading,
      caption: interest.payload
        ? `Votes since ${interest.payload.since}`
        : null,
      content: mostWanted.length > 0
        ? renderItems(mostWanted.map(entry => ({
            row: entry.row,
            metrics: [
              { label: 'vote', value: entry.votes },
            ],
          })), activeRanking === 'wanted')
        : <AnalyticsPlaceholder status={interest.status} hasOverview={resolvedBootstrap !== null} overviewLoading={overviewLoading} noun="votes" onRetry={retryInterest} />,
    },
    popular: {
      busy: linkClicks.status === 'loading' || overviewLoading,
      caption: linkClicks.payload
        ? `Link clicks since ${linkClicks.payload.since}`
        : null,
      content: popular.length > 0
        ? renderItems(popular.map(entry => ({
            row: entry.row,
            metrics: [
              { label: 'click', value: entry.clicks },
              // Votes stay unknown, not zero, while the vote feed is unavailable.
              {
                label: 'vote',
                value: interest.payload ? entry.votes : null,
              },
            ],
          })), activeRanking === 'popular')
        : <AnalyticsPlaceholder status={linkClicks.status} hasOverview={resolvedBootstrap !== null} overviewLoading={overviewLoading} noun="link clicks" onRetry={retryLinkClicks} />,
    },
  }

  const EditDrawer = commissionEditDrawerLoader.cache.Component

  return (
    <div className="grid min-w-0 items-start gap-7 @min-[50rem]/workspace:grid-cols-[minmax(0,1fr)_17rem] @min-[50rem]/workspace:grid-rows-[auto_1fr] @min-[50rem]/workspace:gap-x-8">
      <AdminBootstrapStatus errorMessage={state.errorMessage} isLoading={state.isLoading} hasPayload={payload !== null} onRetry={reloadAll} />
      {(visibleRebuildStatus === 'success' || visibleRebuildStatus === 'error' || visibleRebuildStatus === 'unconfirmed') && (
        <FloatingNotice
          placement={visibleRebuildStatus === 'success'
            ? 'toast'
            : 'default'}
          tone={visibleRebuildStatus === 'unconfirmed'
            ? 'error'
            : visibleRebuildStatus}
          onDismiss={dismissWebsiteRebuildNotice}
        >
          {rebuildMessage}
        </FloatingNotice>
      )}
      {loadError && (
        <FloatingNotice tone="error" onDismiss={() => setLoadError(null)}>
          <p className="text-inherit">{loadError.message}</p>
          {loadError.retryable && (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => handleOpenCommission(loadError.item, true)}
              className="mt-2 text-inherit decoration-current/60 pointer-coarse:min-h-11"
            >
              Retry opening commission
            </Button>
          )}
        </FloatingNotice>
      )}
      {!loadError && chunkError && (
        <FloatingNotice tone="error" onDismiss={() => setChunkError(null)}>
          <p className="text-inherit">{chunkError.message}</p>
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={() => handleOpenCommission(chunkError.item)}
            className="mt-2 text-inherit decoration-current/60 pointer-coarse:min-h-11"
          >
            Try again
          </Button>
        </FloatingNotice>
      )}

      <section aria-label="Collection summary" aria-busy={overviewLoading} className="min-w-0 @min-[50rem]/workspace:col-start-1">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 @min-[34rem]/workspace:grid-cols-4">
          {metrics.map(metric => (
            <div key={metric.label} className="min-w-0">
              <dt className="text-caption text-gray-500 dark:text-gray-400">{metric.label}</dt>
              <dd className="mt-1 text-lg/6 font-medium tabular-nums text-gray-900 dark:text-gray-100">{metric.value}</dd>
              <dd className="mt-0.5 text-caption leading-snug tabular-nums text-gray-500 dark:text-gray-400">{metric.detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="overview-publish" className="min-w-0 space-y-4 rounded-xl border border-gray-200 bg-card p-4 sm:p-6 @min-[50rem]/workspace:col-start-2 @min-[50rem]/workspace:row-span-2 @min-[50rem]/workspace:row-start-1 dark:border-gray-800">
        <div className="flex min-w-0 flex-col items-start gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 id="overview-publish" className="text-base font-semibold text-gray-900 dark:text-gray-100">Publish website</h2>
            <p className="text-sm leading-relaxed text-gray-500 dark:text-gray-400">Rebuild the public site from saved content.</p>
            {(visibleRebuildStatus === 'pending' || visibleRebuildStatus === 'success' || visibleRebuildStatus === 'error' || visibleRebuildStatus === 'unconfirmed') && (
              <p
                role={visibleRebuildStatus === 'error' || visibleRebuildStatus === 'unconfirmed'
                  ? 'alert'
                  : 'status'}
                className="text-caption text-gray-600 dark:text-gray-400"
              >
                {rebuildMessage ?? (visibleRebuildStatus === 'pending'
                  ? 'Waiting for the public site to confirm the update.'
                  : null)}
              </p>
            )}
          </div>
          <Button type="button" variant="secondary" onClick={() => void queueWebsiteRebuild()} disabled={isDispatching} className="w-full">
            {isDispatching ? 'Queueing…' : 'Rebuild website'}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-4 text-caption dark:border-gray-800">
          <p className={hasPending ? 'text-amber-700 dark:text-amber-300' : 'text-gray-500 dark:text-gray-400'}>{hasPending ? 'Saved changes are waiting to be published.' : 'You can rebuild at any time.'}</p>
          <Collapsible className="w-full">
            <CollapsibleTrigger className="group inline-flex items-center gap-1.5 rounded text-gray-500 transition-colors hover:text-gray-700 pointer-coarse:min-h-11 dark:text-gray-400 dark:hover:text-gray-200">
              <span>Connection details</span>
              <IconChevronDown
                className="size-3.5 shrink-0 transition-transform duration-150 group-aria-expanded:rotate-180 motion-reduce:transition-none"
                stroke={1.8}
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsiblePanel keepMounted>
              <dl className="mt-3 space-y-2 break-words text-gray-600 dark:text-gray-300">
                <div className="flex flex-wrap gap-x-2">
                  <dt>Connection:</dt>
                  <dd>
                    {state.errorMessage
                      ? 'Could not refresh data'
                      : resolvedHealth
                        ? resolvedHealth.status === 'ok'
                          ? 'Connected'
                          : 'Unavailable'
                        : state.isLoading ? 'Checking…' : 'Unavailable'}
                  </dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt>API origin:</dt>
                  <dd className="min-w-0 break-all tabular-nums">{getAdminApiBaseUrl() || 'same-origin'}</dd>
                </div>
                {resolvedHealth?.message && (
                  <div>
                    <dt className="sr-only">Health response</dt>
                    <dd>{resolvedHealth.message}</dd>
                  </div>
                )}
              </dl>
              <Button type="button" variant="secondary" size="sm" onClick={reloadAll} disabled={state.isLoading} className="mt-3 min-w-28">
                {state.isLoading ? 'Checking…' : 'Refresh data'}
              </Button>
            </CollapsiblePanel>
          </Collapsible>
        </div>
      </section>

      <section aria-labelledby="overview-commissions" className="min-w-0 @min-[50rem]/workspace:col-start-1">
        <Tabs
          value={activeRanking}
          onValueChange={value => handleSelectRanking(value as RankingKey)}
          className="gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <h2 id="overview-commissions" className="text-base font-semibold text-gray-900 dark:text-gray-100">Commissions</h2>
            <TabsList
              variant="line"
              activateOnFocus
              aria-label="Commission lists"
              className="w-auto max-w-full border-b border-gray-200 dark:border-gray-800"
            >
              {rankingTabs.map(tab => (
                <TabsTrigger
                  key={tab.key}
                  id={`overview-tab-${tab.key}`}
                  value={tab.key}
                  className="px-2.5 sm:px-3.5"
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {/* Panels stay mounted so a feed's state survives switching tabs. */}
          {rankingTabs.map(tab => (
            <TabsContent
              key={tab.key}
              id={`overview-panel-${tab.key}`}
              value={tab.key}
              keepMounted
              aria-busy={panels[tab.key].busy}
              className="min-w-0 space-y-3"
            >
              {panels[tab.key].caption && <p className="text-caption tabular-nums text-gray-500 dark:text-gray-400">{panels[tab.key].caption}</p>}
              {panels[tab.key].content}
            </TabsContent>
          ))}
        </Tabs>
      </section>

      {hasOpenedEditDrawer && EditDrawer && (
        <EditDrawer
          open={editSession !== null}
          commission={editingCommission}
          characters={characters ?? emptyCharacters}
          commissionSearchRows={searchRows ?? emptySearchRows}
          discardGuardRef={drawerDiscardGuardRef}
          onClose={handleCloseDrawer}
          onCloseAutoFocus={handleDrawerCloseAutoFocus}
          onDelete={handleDrawerDelete}
          onSaveSuccess={handleDrawerSaveSuccess}
        />
      )}
    </div>
  )
}

function AnalyticsPlaceholder({ status, hasOverview, overviewLoading, noun, onRetry }: {
  status: AnalyticsStatus
  hasOverview: boolean
  overviewLoading: boolean
  noun: string
  onRetry: () => void
}) {
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1)
  if (status === 'error') {
    return (
      <Alert
        variant="destructive"
        className="flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm"
      >
        <AlertDescription className="text-sm leading-relaxed opacity-100">
          {`Could not load visitor ${noun}.`}
        </AlertDescription>
        <Button type="button" variant="secondary" size="sm" onClick={onRetry} className="min-w-28">
          Try again
        </Button>
      </Alert>
    )
  }
  return (
    <p className={placeholderStyles}>
      {status === 'not-connected'
        ? `Visitor analytics is not connected. ${Noun} appear once the worker has a Rybbit API key.`
        : status === 'loading' || overviewLoading
          ? `Loading ${noun}…`
          : hasOverview
            ? `No ${noun} yet.`
            : `${Noun} are unavailable. Retry loading the overview.`}
    </p>
  )
}

interface ListMetric {
  label: string
  value: number | null
}

// Standalone elevated surface card: the whole button opens the inline edit drawer; the right icon signals edit/loading/selected state.
function CommissionCard({
  item,
  metrics = [],
  isLoading = false,
  isSelected = false,
  onEdit,
  onPrefetch,
  isVisiblePanel = true,
  priority = false,
}: {
  item: AdminCommissionSearchRow
  metrics?: ListMetric[]
  isLoading?: boolean
  isSelected?: boolean
  onEdit: (item: AdminCommissionSearchRow) => void
  onPrefetch: () => void
  isVisiblePanel?: boolean
  priority?: boolean
}) {
  const title = getCommissionTitle(item)
  const [imageVersion, setImageVersion] = useState(() => readPreviewImageVersion(item.id))

  useEffect(() => subscribePreviewImageVersion(item.id, setImageVersion), [item.id])

  return (
    <li className="min-w-0">
      <button
        type="button"
        data-overview-commission-id={item.id}
        aria-busy={isLoading || undefined}
        onClick={() => onEdit(item)}
        onMouseEnter={onPrefetch}
        onFocus={onPrefetch}
        aria-label={`Edit ${getCommissionAccessibleLabel(item)}`}
        className={cn(
          'group flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors duration-150',
          focusOutlineClass,
          isSelected
            ? 'border-blue-500 dark:border-blue-400'
            : isLoading
              ? 'cursor-progress border-gray-400 dark:border-gray-600'
              : 'border-gray-200 hover:border-gray-400 dark:border-gray-800 dark:hover:border-gray-600',
        )}
      >
        <img
          src={getCommissionSourceImageUrl(item.id, imageVersion, item.sourceImageHash)}
          alt=""
          loading={isVisiblePanel ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : undefined}
          width={1280}
          height={525}
          className="block aspect-1280/525 w-full border-b border-gray-200 bg-gray-100 object-cover dark:border-gray-800 dark:bg-gray-800"
        />
        <span className="flex w-full min-w-0 flex-1 flex-col gap-1 px-3.5 py-3">
          <span className="flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100" title={title}>{title}</span>
            {isLoading
              ? <Spinner className="text-gray-500 dark:text-gray-400" />
              : (
                  <IconPencil
                    className={cn(
                      'size-4 shrink-0',
                      isSelected
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-gray-400 transition-colors group-hover:text-gray-900 group-focus-visible:text-gray-900 dark:text-gray-500 dark:group-hover:text-gray-100 dark:group-focus-visible:text-gray-100',
                    )}
                    stroke={1.8}
                    aria-hidden="true"
                  />
                )}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-caption text-gray-500 dark:text-gray-400">
            <span className="min-w-0 truncate">{item.characterName}</span>
            <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 tabular-nums">
              {metrics.map(metric => (
                <span key={metric.label}>
                  <span className="font-medium text-gray-900 dark:text-gray-100">{metric.value ?? '—'}</span>
                  {` ${metric.value === 1
                    ? metric.label
                    : `${metric.label}s`}`}
                </span>
              ))}
              <span className="whitespace-nowrap" title={item.publicId}>{`#${formatCommissionPublicId(item.publicId)}`}</span>
            </span>
          </span>
        </span>
      </button>
    </li>
  )
}

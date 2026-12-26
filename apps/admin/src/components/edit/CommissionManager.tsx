import type {
  AdminBootstrapData,
  AdminCommissionSearchRow,
  CharacterRow,
  CommissionRow,
  CreatorAliasRow,
} from '@commission-index/domain'
import type { DiscardGuard } from './CommissionSheetDrawer'
import { parseCommissionLinksJson } from '@commission-index/domain'
import { Button } from '@commission-index/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@commission-index/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@commission-index/ui/select'
import { Skeleton } from '@commission-index/ui/skeleton'
import { IconArchiveFilled, IconDots, IconPlus, IconReplace, IconUserPlus, IconUsers } from '@tabler/icons-react'
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useAdminCommissionSearch } from '../../hooks/useAdminCommissionSearch'
import { useHasOpened } from '../../hooks/useHasOpened'
import { compareCommissionsByDate } from '../../lib/commissionPresentation'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import { createLazyComponentLoader, useLazyComponent } from '../../lib/lazyComponent'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { FloatingNotice } from '../FloatingNotice'
import { SearchInput } from '../SearchInput'
import {
  commissionEditDrawerCache,
  loadCommissionEditDrawer,
  subscribeCommissionEditDrawer,
} from './commissionEditDrawerLoader'
import { CommissionThumbnailGrid, CommissionThumbnailGridSkeleton } from './CommissionThumbnailGrid'
import { SortableDivider } from './SortableDivider'

const characterManagerDialogLoader = createLazyComponentLoader(() =>
  import('./CharacterManagerDialog').then(m => m.CharacterManagerDialog),
)
const commissionCreateDrawerLoader = createLazyComponentLoader(() =>
  import('../create/CommissionCreateDrawer').then(m => m.CommissionCreateDrawer),
)
const commissionEditDrawerLoader = {
  cache: commissionEditDrawerCache,
  load: loadCommissionEditDrawer,
  subscribe: subscribeCommissionEditDrawer,
}
const keywordReplaceDialogLoader = createLazyComponentLoader(() =>
  import('./KeywordReplaceDialog').then(m => m.KeywordReplaceDialog),
)

type CommissionDrawerState
  = | { mode: 'closed' }
    | { mode: 'create', initialCharacterId: number | null, sessionId: number }
    | { mode: 'edit', commission: CommissionRow }

interface SelectionErrorState {
  commission: CommissionRow
  reason: 'missing' | 'refresh-failed'
}

interface CommissionManagerProps {
  bootstrapState?: 'loading' | 'ready' | 'unavailable'
  characters: CharacterRow[]
  commissionSearchRows: AdminCommissionSearchRow[]
  creatorAliases: CreatorAliasRow[]
  ensureFreshBootstrap?: (force?: boolean) => Promise<AdminBootstrapData | null> | null
  isCharacterDataStale?: boolean
  isRefreshing?: boolean
  onRefresh?: () => void
}

function toCommissionRow(row: AdminCommissionSearchRow): CommissionRow {
  return {
    ...row,
    links: parseCommissionLinksJson(row.links),
  }
}

function CharacterSectionSkeleton({ thumbnailCount }: { thumbnailCount: number }) {
  return (
    <div data-character-skeleton="true" className="space-y-3">
      <div className="flex items-center justify-between gap-3 border-b border-gray-200 pb-2 dark:border-gray-800">
        <div className="flex min-w-0 items-center gap-2">
          <Skeleton animated className="h-6 w-32 rounded" />
          <Skeleton animated className="h-4 w-16 rounded" />
        </div>
        <span className="size-9 shrink-0 pointer-coarse:size-11" />
      </div>
      <CommissionThumbnailGridSkeleton count={thumbnailCount} />
    </div>
  )
}

export function CommissionManager({
  bootstrapState = 'ready',
  characters,
  commissionSearchRows,
  creatorAliases,
  ensureFreshBootstrap,
  isCharacterDataStale = false,
  isRefreshing = false,
  onRefresh,
}: CommissionManagerProps) {
  const isInitialLoading = bootstrapState === 'loading'
  const isInitialError = bootstrapState === 'unavailable'
  const [drawer, setDrawer] = useState<CommissionDrawerState>({ mode: 'closed' })
  const createSessionRef = useRef(0)
  const [pendingCommissionId, setPendingCommissionId] = useState<number | null>(null)
  const pendingCommissionIdRef = useRef<number | null>(null)
  const [selectionError, setSelectionError] = useState<SelectionErrorState | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [isSearchActive, setIsSearchActive] = useState(false)
  const [characterFilter, setCharacterFilter] = useState('all')
  const [isCharacterManagerOpen, setIsCharacterManagerOpen] = useState(false)
  const [characterManagerLaunch, setCharacterManagerLaunch] = useState<{
    autoFocusCreate: boolean
    source: 'empty' | 'toolbar'
  }>({ autoFocusCreate: false, source: 'toolbar' })
  const [isKeywordReplaceOpen, setIsKeywordReplaceOpen] = useState(false)
  const hasOpenedCharacterManager = useHasOpened(isCharacterManagerOpen)
  const hasOpenedKeywordReplace = useHasOpened(isKeywordReplaceOpen)
  const hasOpenedCreateDrawer = useHasOpened(drawer.mode === 'create')
  const hasOpenedEditDrawer = useHasOpened(drawer.mode === 'edit')
  const characterManagerLoad = useLazyComponent(characterManagerDialogLoader, isCharacterManagerOpen)
  const keywordReplaceLoad = useLazyComponent(keywordReplaceDialogLoader, isKeywordReplaceOpen)
  const createDrawerLoad = useLazyComponent(
    commissionCreateDrawerLoader,
    drawer.mode === 'create',
    drawer.mode === 'create'
      ? drawer.sessionId
      : 0,
  )
  const editDrawerLoad = useLazyComponent(
    commissionEditDrawerLoader,
    drawer.mode === 'edit',
    drawer.mode === 'edit'
      ? drawer.commission.id
      : 0,
  )
  const activeDialogLoadError = isCharacterManagerOpen && characterManagerLoad.error
    ? {
        label: 'character manager',
        retry: characterManagerLoad.retry,
        dismiss: () => {
          characterManagerLoad.clearError()
          setIsCharacterManagerOpen(false)
        },
      }
    : isKeywordReplaceOpen && keywordReplaceLoad.error
      ? {
          label: 'keyword replacer',
          retry: keywordReplaceLoad.retry,
          dismiss: () => {
            keywordReplaceLoad.clearError()
            setIsKeywordReplaceOpen(false)
          },
        }
      : drawer.mode === 'create' && createDrawerLoad.error
        ? {
            label: 'new commission form',
            retry: createDrawerLoad.retry,
            dismiss: () => {
              createDrawerLoad.clearError()
              setDrawer({ mode: 'closed' })
            },
          }
        : drawer.mode === 'edit' && editDrawerLoad.error
          ? {
              label: 'commission editor',
              retry: editDrawerLoad.retry,
              dismiss: () => {
                editDrawerLoad.clearError()
                setDrawer({ mode: 'closed' })
              },
            }
          : null
  const toolbarMoreButtonRef = useRef<HTMLButtonElement | null>(null)
  const skipToolbarMenuFocusRef = useRef(false)
  const emptyCreateCharacterButtonRef = useRef<HTMLButtonElement | null>(null)
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const drawerDiscardGuardRef = useRef<DiscardGuard | null>(null)

  const orderedCharacters = useMemo(() => {
    const active = characters
      .filter(character => character.status === 'active')
      .toSorted((left, right) => left.sortOrder - right.sortOrder)
    const archived = characters
      .filter(character => character.status !== 'active')
      .toSorted((left, right) => left.sortOrder - right.sortOrder)
    return [
      ...active,
      ...archived,
    ]
  }, [characters])

  const activeCharacters = useMemo(
    () => orderedCharacters.filter(character => character.status === 'active'),
    [orderedCharacters],
  )
  const archivedCharacters = useMemo(
    () => orderedCharacters.filter(character => character.status !== 'active'),
    [orderedCharacters],
  )

  const {
    currentSearchRows,
    hasAppliedSearchQuery,
    matchedCommissionIds,
    updateSearchRow,
  } = useAdminCommissionSearch({
    commissionSearchRows,
    creatorAliases,
    query: deferredSearchQuery,
    enabled: isSearchActive,
  })

  const commissionsByCharacter = useMemo(() => {
    const grouped = new Map<number, CommissionRow[]>()
    for (const row of currentSearchRows) {
      const commission = toCommissionRow(row)
      const list = grouped.get(row.characterId)
      if (list) {
        list.push(commission)
      }
      else {
        grouped.set(row.characterId, [commission])
      }
    }
    for (const [characterId, rows] of grouped) {
      grouped.set(characterId, rows.toSorted(compareCommissionsByDate))
    }
    return grouped
  }, [currentSearchRows])

  const getCharacterCommissionCount = useCallback(
    (characterId: number) => commissionsByCharacter.get(characterId)?.length ?? 0,
    [commissionsByCharacter],
  )

  const activeCommissionCount = useMemo(
    () => activeCharacters.reduce((sum, character) => sum + getCharacterCommissionCount(character.id), 0),
    [activeCharacters, getCharacterCommissionCount],
  )
  const archivedCommissionCount = useMemo(
    () => archivedCharacters.reduce((sum, character) => sum + getCharacterCommissionCount(character.id), 0),
    [archivedCharacters, getCharacterCommissionCount],
  )
  const totalCommissionCount = activeCommissionCount + archivedCommissionCount

  const effectiveCharacterFilter = useMemo(() => {
    if (characterFilter === 'all') {
      return 'all'
    }
    if (characterFilter === 'active') {
      return activeCharacters.length > 0
        ? 'active'
        : 'all'
    }
    if (characterFilter === 'archived') {
      return archivedCharacters.length > 0
        ? 'archived'
        : 'all'
    }
    if (characterFilter.startsWith('character:')) {
      const id = Number(characterFilter.slice('character:'.length))
      if (orderedCharacters.some(character => character.id === id)) {
        return characterFilter
      }
      return 'all'
    }
    return 'all'
  }, [
    activeCharacters.length,
    archivedCharacters.length,
    characterFilter,
    orderedCharacters,
  ])

  if (!isInitialLoading && !isInitialError && characterFilter !== effectiveCharacterFilter) {
    setCharacterFilter(effectiveCharacterFilter)
  }

  const selectedFilterCharacterId = effectiveCharacterFilter.startsWith('character:')
    ? Number(effectiveCharacterFilter.slice('character:'.length))
    : null

  const scopedCharacters = useMemo(() => {
    if (effectiveCharacterFilter === 'all') {
      return orderedCharacters
    }
    if (effectiveCharacterFilter === 'active') {
      return activeCharacters
    }
    if (effectiveCharacterFilter === 'archived') {
      return archivedCharacters
    }
    if (selectedFilterCharacterId !== null) {
      return orderedCharacters.filter(character => character.id === selectedFilterCharacterId)
    }
    return orderedCharacters
  }, [
    activeCharacters,
    archivedCharacters,
    effectiveCharacterFilter,
    orderedCharacters,
    selectedFilterCharacterId,
  ])

  const visibleSections = useMemo(() => {
    return scopedCharacters.flatMap((character) => {
      const allCommissions = commissionsByCharacter.get(character.id) ?? []
      const visibleCommissions = hasAppliedSearchQuery
        ? allCommissions.filter(commission => matchedCommissionIds.has(commission.id))
        : allCommissions

      if (hasAppliedSearchQuery && visibleCommissions.length === 0) {
        return []
      }

      return [
        { character, visibleCommissions },
      ]
    })
  }, [
    commissionsByCharacter,
    hasAppliedSearchQuery,
    matchedCommissionIds,
    scopedCharacters,
  ])

  const visibleActiveSections = useMemo(
    () => visibleSections.filter(section => section.character.status === 'active'),
    [visibleSections],
  )
  const visibleArchivedSections = useMemo(
    () => visibleSections.filter(section => section.character.status !== 'active'),
    [visibleSections],
  )
  const visibleMatchedCount = useMemo(
    () => visibleSections.reduce((sum, section) => sum + section.visibleCommissions.length, 0),
    [visibleSections],
  )

  const clearPendingSelection = useCallback(() => {
    pendingCommissionIdRef.current = null
    setPendingCommissionId(null)
  }, [])

  useEffect(() => {
    return () => {
      pendingCommissionIdRef.current = null
    }
  }, [])

  const handleSearchChange = (value: string) => {
    setSearchQuery(value)
    clearPendingSelection()
    setSelectionError(null)
  }

  const handleCharacterFilterChange = (value: string) => {
    setCharacterFilter(value)
    clearPendingSelection()
    setSelectionError(null)
  }

  const openCharacterManager = useCallback((autoFocusCreate: boolean, source: 'empty' | 'toolbar') => {
    clearPendingSelection()
    setSelectionError(null)
    setCharacterManagerLaunch({ autoFocusCreate, source })
    setIsCharacterManagerOpen(true)
    if (isCharacterDataStale) {
      void ensureFreshBootstrap?.()
    }
  }, [
    clearPendingSelection,
    ensureFreshBootstrap,
    isCharacterDataStale,
  ])

  const handleRetryCharacterRefresh = useCallback(() => {
    void ensureFreshBootstrap?.(true)
  }, [ensureFreshBootstrap])

  const openKeywordReplace = useCallback(() => {
    clearPendingSelection()
    setSelectionError(null)
    setIsKeywordReplaceOpen(true)
  }, [clearPendingSelection])

  const prefetchToolbarDialogs = useCallback(() => {
    void characterManagerDialogLoader.load().catch(() => {})
    void keywordReplaceDialogLoader.load().catch(() => {})
  }, [])

  const prefetchEditDrawer = useCallback(() => {
    void commissionEditDrawerLoader.load().catch(() => {})
  }, [])

  const openCreateDrawer = useCallback((initialCharacterId: number | null) => {
    clearPendingSelection()
    setSelectionError(null)
    createSessionRef.current += 1
    setDrawer({
      mode: 'create',
      initialCharacterId,
      sessionId: createSessionRef.current,
    })
  }, [clearPendingSelection])

  const requestOpenCreateDrawer = useCallback((initialCharacterId: number | null) => {
    const guard = drawerDiscardGuardRef.current
    if (guard && drawer.mode !== 'closed') {
      guard(() => openCreateDrawer(initialCharacterId))
      return
    }
    openCreateDrawer(initialCharacterId)
  }, [drawer.mode, openCreateDrawer])

  const selectCommission = useCallback((commission: CommissionRow, forceRefresh = false) => {
    setSelectionError(null)
    const refreshPromise = ensureFreshBootstrap?.(forceRefresh) ?? null

    if (!refreshPromise && !isRefreshing && !forceRefresh) {
      clearPendingSelection()
      setDrawer({ mode: 'edit', commission })
      return
    }

    if (!refreshPromise) {
      clearPendingSelection()
      setSelectionError({ commission, reason: 'refresh-failed' })
      return
    }

    pendingCommissionIdRef.current = commission.id
    setPendingCommissionId(commission.id)

    void refreshPromise.then((freshBootstrap) => {
      if (pendingCommissionIdRef.current !== commission.id) {
        return
      }
      clearPendingSelection()

      if (!freshBootstrap) {
        setSelectionError({ commission, reason: 'refresh-failed' })
        return
      }

      const freshRow = freshBootstrap.commissionSearchRows.find(row => row.id === commission.id)
      if (!freshRow) {
        setSelectionError({ commission, reason: 'missing' })
        return
      }

      setDrawer({
        mode: 'edit',
        commission: toCommissionRow(freshRow),
      })
    })
  }, [
    clearPendingSelection,
    ensureFreshBootstrap,
    isRefreshing,
  ])

  // Switching records unmounts the open form, so a dirty draft must be confirmed first.
  const editDrawerError = editDrawerLoad.error
  const retryEditDrawerLoad = editDrawerLoad.retry
  const requestSelectCommission = useCallback((commission: CommissionRow, forceRefresh = false) => {
    if (!forceRefresh && drawer.mode === 'edit' && drawer.commission.id === commission.id) {
      clearPendingSelection()
      if (editDrawerError) {
        retryEditDrawerLoad()
      }
      return
    }

    const select = () => selectCommission(commission, forceRefresh)
    const guard = drawerDiscardGuardRef.current
    if (
      guard
      && (drawer.mode === 'create' || (drawer.mode === 'edit' && drawer.commission.id !== commission.id))
    ) {
      guard(select)
      return
    }
    select()
  }, [
    clearPendingSelection,
    drawer,
    editDrawerError,
    retryEditDrawerLoad,
    selectCommission,
  ])

  const handleSelectCommission = useCallback((commission: CommissionRow) => {
    requestSelectCommission(commission)
  }, [requestSelectCommission])

  const handleCloseDrawer = useCallback(() => {
    clearPendingSelection()
    setSelectionError(null)
    setDrawer({ mode: 'closed' })
  }, [clearPendingSelection])

  const handleKeywordReplaceComplete = useCallback(() => {
    notifyDataUpdate()
    markPendingRebuild()
    onRefresh?.()
  }, [onRefresh])

  const handleDrawerDelete = useCallback(() => {
    if (drawer.mode !== 'edit') {
      return
    }
    const target = drawer.commission
    updateSearchRow(target.id, null)
    setDrawer({ mode: 'closed' })
    onRefresh?.()
  }, [drawer, onRefresh, updateSearchRow])

  const handleDrawerSaveSuccess = useCallback((updated: CommissionRow) => {
    updateSearchRow(updated.id, updated)
    // 保存响应不得重新打开用户已关闭的抽屉，或切换回上一条作品。
    setDrawer(current => current.mode === 'edit' && current.commission.id === updated.id
      ? { mode: 'edit', commission: updated }
      : current)
    onRefresh?.()
  }, [onRefresh, updateSearchRow])

  const handleCommissionCreated = useCallback((_characterId: number, sessionId: number) => {
    setDrawer(current => current.mode === 'create' && current.sessionId === sessionId
      ? { mode: 'closed' }
      : current)
    onRefresh?.()
  }, [onRefresh])

  const isToolbarBusy = isInitialLoading || isInitialError
  const isFilterDisabled = isToolbarBusy || orderedCharacters.length === 0
  const characterFilterItems = useMemo(() => {
    const items: Record<string, string> = {
      all: isFilterDisabled
        ? 'All characters'
        : `All characters (${totalCommissionCount})`,
      active: `Active only (${activeCommissionCount})`,
      archived: `Archived only (${archivedCommissionCount})`,
    }
    for (const character of orderedCharacters) {
      items[`character:${character.id}`] = `${character.name} (${getCharacterCommissionCount(character.id)})`
    }
    return items
  }, [
    activeCommissionCount,
    archivedCommissionCount,
    getCharacterCommissionCount,
    isFilterDisabled,
    orderedCharacters,
    totalCommissionCount,
  ])
  const selectedEditCommission = drawer.mode === 'edit'
    ? drawer.commission
    : null

  const renderCharacterSection = ({
    character,
    visibleCommissions,
  }: {
    character: CharacterRow
    visibleCommissions: CommissionRow[]
  }) => {
    const isActive = character.status === 'active'
    const sectionId = `admin-character-${character.id}`
    const headingId = `${sectionId}-heading`
    const statusId = `${sectionId}-status`
    const statusLabel = isActive ? 'Active' : 'Archived'
    const visibleCount = visibleCommissions.length

    return (
      <section
        key={character.id}
        id={sectionId}
        data-character-id={character.id}
        data-character-section="true"
        data-character-status={isActive ? 'active' : 'archived'}
        data-total-commissions={character.commissionCount}
        aria-labelledby={headingId}
        aria-describedby={statusId}
        className="space-y-3"
      >
        <header className="flex items-center justify-between gap-3 border-b border-gray-200 pb-2 dark:border-gray-800">
          <div className="flex min-w-0 items-center gap-2">
            <h2
              id={headingId}
              aria-describedby={statusId}
              className={`min-w-0 truncate text-base font-semibold ${isActive
                ? 'text-gray-900 dark:text-gray-100'
                : 'text-gray-500 dark:text-gray-400'}`}
            >
              {character.name}
            </h2>
            {!isActive && (
              <IconArchiveFilled
                data-character-status-icon="true"
                role="img"
                aria-label={statusLabel}
                title={statusLabel}
                stroke={1.8}
                className="size-4 shrink-0 text-gray-500 dark:text-gray-400"
              />
            )}
            <span
              id={statusId}
              data-character-status-label="true"
              className="sr-only"
            >
              {statusLabel}
            </span>
            <span className="shrink-0 text-caption tabular-nums text-gray-500 dark:text-gray-400">
              {visibleCount}
              {' '}
              {visibleCount === 1
                ? 'entry'
                : 'entries'}
            </span>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onMouseEnter={() => void commissionCreateDrawerLoader.load().catch(() => {})}
            onFocus={() => void commissionCreateDrawerLoader.load().catch(() => {})}
            onClick={() => requestOpenCreateDrawer(character.id)}
            aria-label={`Add entry for ${character.name}`}
            title="Add entry"
          >
            <IconPlus className="size-4" stroke={1.8} aria-hidden="true" />
          </Button>
        </header>

        <div onPointerEnter={prefetchEditDrawer} onFocus={prefetchEditDrawer}>
          <CommissionThumbnailGrid
            commissions={visibleCommissions}
            selectedCommissionId={selectedEditCommission?.characterId === character.id
              ? selectedEditCommission.id
              : null}
            onSelect={handleSelectCommission}
            isExpanded
          />
        </div>
      </section>
    )
  }

  return (
    <section className="space-y-5">
      {pendingCommissionId !== null && !selectionError && (
        <FloatingNotice>Loading commission…</FloatingNotice>
      )}
      {activeDialogLoadError && (
        <FloatingNotice tone="error" onDismiss={activeDialogLoadError.dismiss}>
          <p className="text-inherit">
            {`Could not load the ${activeDialogLoadError.label}. Try again.`}
          </p>
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={activeDialogLoadError.retry}
            className="mt-2 text-inherit decoration-current/60 pointer-coarse:min-h-11"
          >
            Try again
          </Button>
        </FloatingNotice>
      )}
      {selectionError && (
        <FloatingNotice tone="error" onDismiss={() => setSelectionError(null)}>
          {selectionError.reason === 'missing'
            ? <p className="text-inherit">This commission is no longer available.</p>
            : (
                <>
                  <p className="text-inherit">Could not load the latest commission. Try again before editing.</p>
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => requestSelectCommission(selectionError.commission, true)}
                    className="mt-2 text-current pointer-coarse:min-h-11"
                  >
                    Retry opening commission
                  </Button>
                </>
              )}
        </FloatingNotice>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            aria-label="Search commissions"
            value={searchQuery}
            onFocus={() => setIsSearchActive(true)}
            onValueChange={handleSearchChange}
            placeholder="Search commissions"
            showIcon
            onClear={() => handleSearchChange('')}
            clearLabel="Clear search"
            resultCount={hasAppliedSearchQuery
              ? visibleMatchedCount
              : null}
            resultCountSrSuffix=" matching commission entries"
            wrapperClassName="relative min-w-0 basis-full @min-[48rem]/workspace:flex-1 @min-[48rem]/workspace:basis-0"
          />

          <Select
            items={characterFilterItems}
            value={isFilterDisabled ? 'all' : effectiveCharacterFilter}
            onValueChange={(value) => {
              if (value) {
                handleCharacterFilterChange(value)
              }
            }}
            disabled={isFilterDisabled}
          >
            <SelectTrigger
              aria-label="Filter by character"
              aria-busy={isInitialLoading}
              className="basis-full @min-[30rem]/workspace:flex-1 @min-[48rem]/workspace:w-56 @min-[48rem]/workspace:flex-none"
            >
              <SelectValue placeholder="All characters" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">
                  {isFilterDisabled
                    ? 'All characters'
                    : `All characters (${totalCommissionCount})`}
                </SelectItem>
                {activeCharacters.length > 0 && (
                  <SelectItem value="active">
                    {`Active only (${activeCommissionCount})`}
                  </SelectItem>
                )}
                {archivedCharacters.length > 0 && (
                  <SelectItem value="archived">
                    {`Archived only (${archivedCommissionCount})`}
                  </SelectItem>
                )}
              </SelectGroup>
              {activeCharacters.length > 0 && (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>Active</SelectLabel>
                    {activeCharacters.map(character => (
                      <SelectItem key={character.id} value={`character:${character.id}`}>
                        {`${character.name} (${getCharacterCommissionCount(character.id)})`}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </>
              )}
              {archivedCharacters.length > 0 && (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>Archived</SelectLabel>
                    {archivedCharacters.map(character => (
                      <SelectItem key={character.id} value={`character:${character.id}`}>
                        {`${character.name} (${getCharacterCommissionCount(character.id)})`}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </>
              )}
            </SelectContent>
          </Select>

          <Button
            type="button"
            onMouseEnter={() => void commissionCreateDrawerLoader.load().catch(() => {})}
            onFocus={() => void commissionCreateDrawerLoader.load().catch(() => {})}
            onClick={() => requestOpenCreateDrawer(selectedFilterCharacterId)}
            disabled={isToolbarBusy || orderedCharacters.length === 0}
            className="shrink-0"
          >
            <IconPlus className="size-4" stroke={1.8} aria-hidden="true" />
            <span>New entry</span>
          </Button>

          <div
            className="shrink-0"
            onMouseEnter={prefetchToolbarDialogs}
            onFocus={prefetchToolbarDialogs}
          >
            <DropdownMenu>
              <DropdownMenuTrigger
                render={(
                  <Button
                    ref={toolbarMoreButtonRef}
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={isToolbarBusy}
                    aria-label="More actions"
                  />
                )}
              >
                <IconDots className="size-4" stroke={1.8} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={6}
                className="min-w-48"
                aria-label="Collection actions"
                finalFocus={() => {
                  if (skipToolbarMenuFocusRef.current) {
                    skipToolbarMenuFocusRef.current = false
                    return false
                  }
                  return true
                }}
              >
                <DropdownMenuItem
                  onClick={() => {
                    skipToolbarMenuFocusRef.current = true
                    openCharacterManager(false, 'toolbar')
                  }}
                >
                  <IconUsers className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />
                  <span>Characters</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    skipToolbarMenuFocusRef.current = true
                    openKeywordReplace()
                  }}
                >
                  <IconReplace className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />
                  <span>Replace keywords</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <p className="text-caption leading-5 text-gray-500 dark:text-gray-400">
          Active characters appear first on the public site. Archived characters are folded by default.
        </p>
      </div>

      {isInitialLoading
        ? (
            <div aria-hidden="true" className="@container/thumbnails space-y-8">
              <CharacterSectionSkeleton thumbnailCount={5} />
              <CharacterSectionSkeleton thumbnailCount={3} />
            </div>
          )
        : isInitialError
          ? (
              <div className="flex min-h-60 items-center justify-center rounded-lg border border-dashed border-gray-300 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                Commission list is unavailable.
              </div>
            )
          : orderedCharacters.length === 0
            ? (
                <div className="flex flex-col items-start gap-4 rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                      No characters yet.
                    </p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Add a character first to organize and upload commissions.
                    </p>
                  </div>
                  <Button
                    ref={emptyCreateCharacterButtonRef}
                    type="button"
                    onMouseEnter={() => void characterManagerDialogLoader.load().catch(() => {})}
                    onFocus={() => void characterManagerDialogLoader.load().catch(() => {})}
                    onClick={() => openCharacterManager(true, 'empty')}
                  >
                    <IconUserPlus className="size-4" stroke={1.8} aria-hidden="true" />
                    <span>New character</span>
                  </Button>
                </div>
              )
            : hasAppliedSearchQuery && visibleSections.length === 0
              ? (
                  <div className="flex flex-wrap items-center gap-3 py-4 text-sm text-gray-500 dark:text-gray-400">
                    <p>No commissions match the current query.</p>
                    {effectiveCharacterFilter !== 'all' && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => handleCharacterFilterChange('all')}
                      >
                        Show all characters
                      </Button>
                    )}
                  </div>
                )
              : (
                  <div className="@container/thumbnails space-y-8">
                    {visibleActiveSections.map(renderCharacterSection)}
                    {visibleActiveSections.length > 0 && visibleArchivedSections.length > 0 && (
                      <SortableDivider archivedCount={visibleArchivedSections.length} />
                    )}
                    {visibleArchivedSections.map(renderCharacterSection)}
                  </div>
                )}

      {(() => {
        const CharacterManagerDialog = characterManagerDialogLoader.cache.Component
        if (!hasOpenedCharacterManager || !characterManagerLoad.isLoaded || !CharacterManagerDialog) {
          return null
        }
        return (
          <CharacterManagerDialog
            open={isCharacterManagerOpen}
            onOpenChange={setIsCharacterManagerOpen}
            characters={orderedCharacters}
            autoFocusCreate={characterManagerLaunch.autoFocusCreate}
            isDataStale={isCharacterDataStale}
            onDataChanged={onRefresh}
            onRetryRefresh={handleRetryCharacterRefresh}
            returnFocusRef={characterManagerLaunch.source === 'empty'
              ? emptyCreateCharacterButtonRef
              : toolbarMoreButtonRef}
            fallbackReturnFocusRef={toolbarMoreButtonRef}
          />
        )
      })()}

      {(() => {
        const KeywordReplaceDialog = keywordReplaceDialogLoader.cache.Component
        if (!hasOpenedKeywordReplace || !keywordReplaceLoad.isLoaded || !KeywordReplaceDialog) {
          return null
        }
        return (
          <KeywordReplaceDialog
            open={isKeywordReplaceOpen}
            onOpenChange={setIsKeywordReplaceOpen}
            commissionSearchRows={currentSearchRows}
            onComplete={handleKeywordReplaceComplete}
            returnFocusRef={toolbarMoreButtonRef}
          />
        )
      })()}

      {(() => {
        const CommissionCreateDrawer = commissionCreateDrawerLoader.cache.Component
        if (!hasOpenedCreateDrawer || !createDrawerLoad.isLoaded || !CommissionCreateDrawer) {
          return null
        }
        return (
          <CommissionCreateDrawer
            open={drawer.mode === 'create'}
            bootstrapState={bootstrapState}
            characters={orderedCharacters}
            commissionSearchRows={currentSearchRows}
            creatorAliases={creatorAliases}
            discardGuardRef={drawerDiscardGuardRef}
            initialCharacterId={drawer.mode === 'create'
              ? drawer.initialCharacterId
              : null}
            sessionId={drawer.mode === 'create'
              ? drawer.sessionId
              : 0}
            onClose={handleCloseDrawer}
            onCreated={handleCommissionCreated}
          />
        )
      })()}

      {(() => {
        const CommissionEditDrawer = commissionEditDrawerLoader.cache.Component
        if (!hasOpenedEditDrawer || !editDrawerLoad.isLoaded || !CommissionEditDrawer) {
          return null
        }
        return (
          <CommissionEditDrawer
            open={drawer.mode === 'edit'}
            commission={selectedEditCommission}
            characters={orderedCharacters}
            commissionSearchRows={currentSearchRows}
            discardGuardRef={drawerDiscardGuardRef}
            onClose={handleCloseDrawer}
            onDelete={handleDrawerDelete}
            onSaveSuccess={handleDrawerSaveSuccess}
          />
        )
      })()}
    </section>
  )
}

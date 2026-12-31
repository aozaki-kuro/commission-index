import type {
  AdminBootstrapData,
  AdminCommissionSearchRow,
  CharacterRow,
  CreatorAliasRow,
  FrostPalette,
  HomeOpeningPlateAdminData,
} from '@commission-index/domain'
import { Alert, AlertDescription, AlertTitle } from '@commission-index/ui/alert'
import { Badge } from '@commission-index/ui/badge'
import { Button } from '@commission-index/ui/button'
import { FieldSet } from '@commission-index/ui/field'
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
import { Toggle } from '@commission-index/ui/toggle'
import { ToggleGroup } from '@commission-index/ui/toggle-group'
import {
  IconAlertTriangle,
  IconArrowDown,
  IconArrowUp,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconEye,
  IconEyeOff,
  IconPhoto,
  IconRotate,
  IconX,
} from '@tabler/icons-react'
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useAdminCommissionSearch } from '../../hooks/useAdminCommissionSearch'
import { arrayMove } from '../../hooks/useNativeDragReorder'
import { useToast } from '../../hooks/useToast'
import { saveHomeOpeningPlate } from '../../lib/adminActions'
import { readCachedAdminJson, writeCachedAdminJson } from '../../lib/adminApi'
import { cn, focusOutlineClass } from '../../lib/cn'
import {
  compareCommissionsByDate,
  formatCommissionPublicId,
  getCommissionAccessibleLabel,
  getCommissionTitle,
} from '../../lib/commissionPresentation'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import {
  areCommissionIdListsEqual,
  buildHomeOpeningPlateAdminData,
  buildOpeningPlateVeilStyle,
  extractOpeningPlateCommissionIds,
  isEligibleOpeningPlate,
  MAX_OPENING_PLATE_POOL_SIZE,
  resolveAutoOpeningPlate,
  resolveOpeningPlateState,
  sampleFrostPaletteWithCorsFallback,
} from '../../lib/openingPlate'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import {
  getCommissionSourceImageUrl,
  readPreviewImageVersion,
  subscribePreviewImageVersion,
} from '../../lib/sourceImagePreview'
import { FloatingNotice } from '../FloatingNotice'
import { SearchInput } from '../SearchInput'

interface OpeningPlateDashboardProps {
  characters: CharacterRow[]
  commissionSearchRows: AdminCommissionSearchRow[]
  creatorAliases: CreatorAliasRow[]
  homeOpeningPlate: HomeOpeningPlateAdminData | null
  isReady?: boolean
  isLoading?: boolean
  onSaved?: (homeOpeningPlate: HomeOpeningPlateAdminData) => void
}

type PreviewViewport = 'desktop' | 'mobile'
type PreviewVisibility = 'unlocked' | 'veil'
type MoveDirection = 'up' | 'down'

const viewportSpecs: Record<PreviewViewport, { label: string, dimensions: string, maxWidthClass: string }> = {
  desktop: {
    label: 'Desktop',
    dimensions: '640×262.5',
    maxWidthClass: 'max-w-[640px]',
  },
  mobile: {
    label: 'Mobile',
    dimensions: '390×160',
    maxWidthClass: 'max-w-[390px]',
  },
}

interface PreviewStageProps {
  activeSlotIndex: number
  commission: AdminCommissionSearchRow | null
  effectiveCommissions: readonly AdminCommissionSearchRow[]
  isLoading: boolean
  isReady: boolean
  onSelectSlot: (commissionId: number) => void
  viewport: PreviewViewport
  visibility: PreviewVisibility
}

const MAX_FROST_PALETTE_CACHE_ENTRIES = 32
const frostPaletteCache = new Map<string, FrostPalette>()

function cacheFrostPalette(src: string, palette: FrostPalette) {
  if (frostPaletteCache.has(src)) {
    frostPaletteCache.delete(src)
  }
  frostPaletteCache.set(src, palette)
  if (frostPaletteCache.size > MAX_FROST_PALETTE_CACHE_ENTRIES) {
    const oldestKey = frostPaletteCache.keys().next().value
    if (oldestKey !== undefined) {
      frostPaletteCache.delete(oldestKey)
    }
  }
}

function OpeningPlatePreviewStage({
  activeSlotIndex,
  commission,
  effectiveCommissions,
  isLoading,
  isReady,
  onSelectSlot,
  viewport,
  visibility,
}: PreviewStageProps) {
  const [imageVersion, setImageVersion] = useState(() => (commission
    ? readPreviewImageVersion(commission.id, commission.sourceImageHash)
    : 0))
  const [lastCommissionKey, setLastCommissionKey] = useState<string>(
    commission
      ? `${commission.id}:${commission.sourceImageHash ?? ''}`
      : '',
  )
  const [errorSrc, setErrorSrc] = useState<string | null>(null)
  const [sampledState, setSampledState] = useState<{ src: string, palette: FrostPalette | null }>({
    src: '',
    palette: null,
  })
  const imageRef = useRef<HTMLImageElement | null>(null)
  const sampleAbortRef = useRef<AbortController | null>(null)

  const currentCommissionKey = commission
    ? `${commission.id}:${commission.sourceImageHash ?? ''}`
    : ''
  if (currentCommissionKey !== lastCommissionKey) {
    setLastCommissionKey(currentCommissionKey)
    setImageVersion(commission
      ? readPreviewImageVersion(commission.id, commission.sourceImageHash)
      : 0)
    setErrorSrc(null)
  }

  useEffect(() => {
    if (!commission) {
      return
    }
    return subscribePreviewImageVersion(commission.id, (version) => {
      setErrorSrc(null)
      setImageVersion(version)
    })
  }, [commission])

  const previewSrc = commission
    ? getCommissionSourceImageUrl(commission.id, imageVersion, commission.sourceImageHash)
    : null
  const isVeil = visibility === 'veil'

  const triggerPaletteSampling = useCallback((img: HTMLImageElement, src: string) => {
    if (frostPaletteCache.has(src)) {
      return
    }
    sampleAbortRef.current?.abort()
    const controller = new AbortController()
    sampleAbortRef.current = controller
    void sampleFrostPaletteWithCorsFallback(img, controller.signal).then((palette) => {
      if (controller.signal.aborted) {
        return
      }
      if (palette) {
        cacheFrostPalette(src, palette)
      }
      setSampledState({ src, palette })
    })
  }, [])

  useEffect(() => {
    return () => {
      sampleAbortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!isVeil || !previewSrc) {
      sampleAbortRef.current?.abort()
      return
    }
    if (frostPaletteCache.has(previewSrc)) {
      return
    }
    const img = imageRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      triggerPaletteSampling(img, previewSrc)
    }
  }, [isVeil, previewSrc, triggerPaletteSampling])

  const frostPalette = previewSrc
    ? (sampledState.src === previewSrc
        ? sampledState.palette
        : (isVeil
            ? (frostPaletteCache.get(previewSrc) ?? null)
            : null))
    : null
  const veilStyle = useMemo(() => buildOpeningPlateVeilStyle(frostPalette), [frostPalette])
  const spec = viewportSpecs[viewport]
  const showImageError = previewSrc !== null && errorSrc === previewSrc

  const renderPreviewContent = () => {
    if (!isReady) {
      if (isLoading) {
        return <Skeleton animated className="size-full rounded-none" />
      }
      return (
        <div className="flex size-full items-center justify-center p-4 text-center text-caption text-gray-500 dark:text-gray-400">
          Opening plate preview is unavailable.
        </div>
      )
    }

    if (!commission || !previewSrc) {
      return (
        <div className="flex size-full flex-col items-center justify-center gap-1.5 p-4 text-center text-caption text-gray-500 dark:text-gray-400">
          <IconPhoto className="size-5 opacity-70" stroke={1.8} aria-hidden="true" />
          <span>No eligible visible work with a source image.</span>
        </div>
      )
    }

    if (showImageError) {
      return (
        <div className="flex size-full items-center justify-center p-4 text-center text-caption text-gray-500 dark:text-gray-400">
          Preview image unavailable
        </div>
      )
    }

    return (
      <>
        <img
          ref={imageRef}
          src={previewSrc}
          alt={`Opening plate preview for ${getCommissionAccessibleLabel(commission)}`}
          className={cn(
            'size-full object-cover transition-opacity duration-200 motion-reduce:transition-none',
            isVeil ? 'opacity-0' : 'opacity-100',
          )}
          onLoad={(event) => {
            setErrorSrc(null)
            if (isVeil) {
              triggerPaletteSampling(event.currentTarget, previewSrc)
            }
          }}
          onError={() => {
            setErrorSrc(previewSrc)
            setSampledState({ src: previewSrc, palette: null })
          }}
        />
        <div
          data-opening-plate-veil="true"
          data-veil-active={isVeil ? 'true' : 'false'}
          data-frost-palette={frostPalette
            ? frostPalette.join(',')
            : 'fallback'}
          style={veilStyle}
          aria-hidden="true"
          className={cn(
            'opening-plate-veil pointer-events-none absolute inset-0 transition-opacity duration-200 motion-reduce:transition-none',
            isVeil ? 'opacity-100' : 'opacity-0',
          )}
        />
      </>
    )
  }

  const activeSlotKey = activeSlotIndex >= 0
    ? String(activeSlotIndex)
    : ''
  const previewSlotAttr = activeSlotIndex >= 0
    ? String(activeSlotIndex + 1)
    : undefined

  return (
    <div
      data-opening-plate-preview="true"
      data-preview-viewport={viewport}
      data-preview-visibility={visibility}
      data-preview-slot={previewSlotAttr}
      className="min-w-0 rounded-xl border border-gray-200/90 bg-gray-50/80 p-3 sm:p-4 dark:border-gray-800 dark:bg-white/3"
    >
      {effectiveCommissions.length >= 2 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-gray-200/80 pb-2.5 dark:border-gray-800/80">
          <span className="text-caption tabular-nums text-gray-600 dark:text-gray-300">
            {`Slot ${activeSlotIndex + 1} of ${effectiveCommissions.length}`}
            {activeSlotIndex === 0 && ' · Default'}
          </span>
          <ToggleGroup
            variant="segmented"
            size="sm"
            aria-label="Preview pool slot"
            value={[activeSlotKey]}
            onValueChange={(next) => {
              const selected = next[0]
              if (selected === undefined) {
                return
              }
              const index = Number(selected)
              const target = effectiveCommissions[index]
              if (target) {
                onSelectSlot(target.id)
              }
            }}
          >
            {effectiveCommissions.map((item, index) => (
              <Toggle
                key={item.id}
                value={String(index)}
                data-opening-plate-preview-slot={index + 1}
                aria-label={`Preview slot ${index + 1}: ${getCommissionTitle(item)}`}
                className="min-w-7 tabular-nums"
              >
                {index + 1}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-caption text-gray-500 dark:text-gray-400">
        <span className="tabular-nums">
          {spec.label}
          {' · '}
          {spec.dimensions}
        </span>
        <span className="tabular-nums">
          {isVeil
            ? frostPalette
              ? `18+ ambient veil (${frostPalette.join(' ')})`
              : '18+ ambient veil'
            : 'Unlocked artwork'}
        </span>
      </div>

      <div className={cn('mx-auto w-full transition-[max-width] duration-200 motion-reduce:transition-none', spec.maxWidthClass)}>
        <div className="relative aspect-1280/525 w-full overflow-hidden rounded-md border border-gray-200/80 bg-[#eef0f5] dark:border-gray-800 dark:bg-[#1c202c]">
          {renderPreviewContent()}
        </div>

        {commission && (
          <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-caption">
            <span className="min-w-0 truncate font-medium text-gray-800 dark:text-gray-200">
              {commission.characterName}
              {' · '}
              <span className="tabular-nums">{getCommissionTitle(commission)}</span>
            </span>
            <span className="shrink-0 tabular-nums text-gray-500 dark:text-gray-400">
              #
              {formatCommissionPublicId(commission.publicId)}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

function CandidateRowThumbnail({
  commission,
  compact = false,
}: {
  commission: AdminCommissionSearchRow
  compact?: boolean
}) {
  const [errorSrc, setErrorSrc] = useState<string | null>(null)
  const src = getCommissionSourceImageUrl(commission.id, 0, commission.sourceImageHash)

  return (
    <div
      className={cn(
        'aspect-1280/525 shrink-0 overflow-hidden rounded bg-gray-100 dark:bg-gray-800',
        compact
          ? 'hidden w-14 sm:block'
          : 'w-20',
      )}
    >
      {errorSrc === src
        ? (
            <div className="flex size-full items-center justify-center text-2xs text-gray-500 dark:text-gray-400">
              No img
            </div>
          )
        : (
            <img
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
              onError={() => setErrorSrc(src)}
            />
          )}
    </div>
  )
}

interface OpeningPlateCandidateItemProps {
  row: AdminCommissionSearchRow
  poolSlotIndex: number | undefined
  isAddDisabled: boolean
  isAutoFallback: boolean
  isArchived: boolean
  disabled: boolean
  onToggle: (commissionId: number) => void
}

function OpeningPlateCandidateItemBase({
  row,
  poolSlotIndex,
  isAddDisabled,
  isAutoFallback,
  isArchived,
  disabled,
  onToggle,
}: OpeningPlateCandidateItemProps) {
  const isSelected = poolSlotIndex !== undefined

  return (
    <div role="listitem">
      <button
        type="button"
        data-opening-plate-candidate={row.id}
        data-opening-plate-slot={isSelected
          ? String(poolSlotIndex + 1)
          : undefined}
        aria-pressed={isSelected}
        disabled={disabled || isAddDisabled}
        onClick={() => onToggle(row.id)}
        className={cn(
          'flex w-full min-w-0 items-center gap-3 overflow-hidden px-2.5 py-2 text-left transition-colors pointer-coarse:min-h-11',
          focusOutlineClass,
          isSelected
            ? 'bg-gray-900/6 text-gray-950 dark:bg-white/10 dark:text-gray-100'
            : isAddDisabled
              ? 'cursor-not-allowed bg-transparent text-gray-500 opacity-50 dark:text-gray-500'
              : 'bg-transparent text-gray-800 hover:bg-gray-900/4 dark:text-gray-200 dark:hover:bg-white/5',
        )}
      >
        <CandidateRowThumbnail commission={row} />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block truncate text-sm font-medium tabular-nums">
            {getCommissionTitle(row)}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-gray-500 dark:text-gray-400">
            <span className="truncate">
              {row.characterName}
              {isArchived ? ' (Archived)' : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0 tabular-nums">
              #
              {formatCommissionPublicId(row.publicId)}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {isSelected && (
            <Badge
              variant="default"
              data-opening-plate-candidate-slot={poolSlotIndex + 1}
              className="min-w-6 justify-center text-2xs tabular-nums"
            >
              {poolSlotIndex + 1}
            </Badge>
          )}
          {!isSelected && isAutoFallback && (
            <Badge variant="secondary" className="text-2xs">
              Auto
            </Badge>
          )}
        </span>
      </button>
    </div>
  )
}

const OpeningPlateCandidateItem = memo(OpeningPlateCandidateItemBase)

export function OpeningPlateDashboard({
  characters,
  commissionSearchRows,
  creatorAliases,
  homeOpeningPlate,
  isReady = true,
  isLoading = false,
  onSaved,
}: OpeningPlateDashboardProps) {
  const toast = useToast()
  const propCommissionIds = useMemo(
    () => extractOpeningPlateCommissionIds(homeOpeningPlate),
    [homeOpeningPlate],
  )
  const propIdsKey = propCommissionIds.join(',')

  // Authoritative override from the latest successful PUT so UI never snaps back to stale props while bootstrap refreshes or if refresh fails.
  const [savedOverride, setSavedOverride] = useState<{
    propSourceKey: string
    commissionIds: number[]
  } | null>(null)
  if (savedOverride !== null && savedOverride.propSourceKey !== propIdsKey) {
    setSavedOverride(null)
  }
  const savedCommissionIds = savedOverride !== null && savedOverride.propSourceKey === propIdsKey
    ? savedOverride.commissionIds
    : propCommissionIds
  const savedIdsKey = savedCommissionIds.join(',')

  const [draftState, setDraftState] = useState<{
    sourceKey: string
    commissionIds: number[]
    dirty: boolean
  }>(() => ({
    sourceKey: savedIdsKey,
    commissionIds: savedCommissionIds,
    dirty: false,
  }))

  // Preserve unsaved local pool edits across background bootstrap refreshes, and clear dirty when remote catches up to the exact ordered draft.
  if (draftState.sourceKey !== savedIdsKey) {
    setDraftState((previous) => {
      const nextIds = previous.dirty
        ? previous.commissionIds
        : savedCommissionIds
      return {
        sourceKey: savedIdsKey,
        commissionIds: nextIds,
        dirty: previous.dirty && !areCommissionIdListsEqual(previous.commissionIds, savedCommissionIds),
      }
    })
  }

  const [previewViewport, setPreviewViewport] = useState<PreviewViewport>('desktop')
  const [previewVisibility, setPreviewVisibility] = useState<PreviewVisibility>('unlocked')
  const [previewCommissionId, setPreviewCommissionId] = useState<number | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [isSearchActive, setIsSearchActive] = useState(false)
  const [characterFilter, setCharacterFilter] = useState('all')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [orderAnnouncement, setOrderAnnouncement] = useState('')
  const [isSaving, startSave] = useTransition()
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const poolListRef = useRef<HTMLDivElement | null>(null)
  const pendingMoveFocusRef = useRef<{ commissionId: number, direction: MoveDirection } | null>(null)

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

  const characterStatusById = useMemo(
    () => new Map(characters.map(character => [character.id, character.status] as const)),
    [characters],
  )

  const rowById = useMemo(
    () => new Map(commissionSearchRows.map(row => [row.id, row] as const)),
    [commissionSearchRows],
  )

  const eligibleRows = useMemo(
    () => commissionSearchRows.filter(isEligibleOpeningPlate).toSorted(compareCommissionsByDate),
    [commissionSearchRows],
  )

  const excludedCount = commissionSearchRows.length - eligibleRows.length

  const {
    hasAppliedSearchQuery,
    matchedCommissionIds,
  } = useAdminCommissionSearch({
    commissionSearchRows: eligibleRows,
    creatorAliases,
    query: deferredSearchQuery,
    enabled: isSearchActive,
  })

  const eligibleCountByCharacter = useMemo(() => {
    const counts = new Map<number, number>()
    for (const row of eligibleRows) {
      counts.set(row.characterId, (counts.get(row.characterId) ?? 0) + 1)
    }
    return counts
  }, [eligibleRows])

  const activeCharacters = useMemo(
    () => orderedCharacters.filter(character => character.status === 'active'),
    [orderedCharacters],
  )
  const archivedCharacters = useMemo(
    () => orderedCharacters.filter(character => character.status !== 'active'),
    [orderedCharacters],
  )

  const activeEligibleCount = useMemo(
    () => activeCharacters.reduce((sum, character) => sum + (eligibleCountByCharacter.get(character.id) ?? 0), 0),
    [activeCharacters, eligibleCountByCharacter],
  )
  const archivedEligibleCount = useMemo(
    () => archivedCharacters.reduce((sum, character) => sum + (eligibleCountByCharacter.get(character.id) ?? 0), 0),
    [archivedCharacters, eligibleCountByCharacter],
  )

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
    }
    return 'all'
  }, [
    activeCharacters.length,
    archivedCharacters.length,
    characterFilter,
    orderedCharacters,
  ])

  if (isReady && characterFilter !== effectiveCharacterFilter) {
    setCharacterFilter(effectiveCharacterFilter)
  }

  const characterFilterItems = useMemo(() => {
    const items: Record<string, string> = {
      all: isReady
        ? `All characters (${eligibleRows.length})`
        : 'All characters',
      active: `Active only (${activeEligibleCount})`,
      archived: `Archived only (${archivedEligibleCount})`,
    }
    for (const character of orderedCharacters) {
      items[`character:${character.id}`] = `${character.name} (${eligibleCountByCharacter.get(character.id) ?? 0})`
    }
    return items
  }, [
    activeEligibleCount,
    archivedEligibleCount,
    eligibleCountByCharacter,
    eligibleRows.length,
    isReady,
    orderedCharacters,
  ])

  const filteredCandidates = useMemo(() => {
    let scoped = eligibleRows
    if (effectiveCharacterFilter === 'active') {
      scoped = scoped.filter(row => characterStatusById.get(row.characterId) === 'active')
    }
    else if (effectiveCharacterFilter === 'archived') {
      scoped = scoped.filter(row => characterStatusById.get(row.characterId) !== 'active')
    }
    else if (effectiveCharacterFilter.startsWith('character:')) {
      const id = Number(effectiveCharacterFilter.slice('character:'.length))
      scoped = scoped.filter(row => row.characterId === id)
    }

    if (hasAppliedSearchQuery) {
      scoped = scoped.filter(row => matchedCommissionIds.has(row.id))
    }

    return scoped
  }, [
    characterStatusById,
    effectiveCharacterFilter,
    eligibleRows,
    hasAppliedSearchQuery,
    matchedCommissionIds,
  ])

  const autoCommission = useMemo(
    () => resolveAutoOpeningPlate(commissionSearchRows, orderedCharacters),
    [commissionSearchRows, orderedCharacters],
  )

  const precomputedPlateContext = useMemo(
    () => ({ autoCommission, rowById }),
    [autoCommission, rowById],
  )

  const savedPlateState = useMemo(
    () => resolveOpeningPlateState(commissionSearchRows, savedCommissionIds, orderedCharacters, precomputedPlateContext),
    [
      commissionSearchRows,
      orderedCharacters,
      precomputedPlateContext,
      savedCommissionIds,
    ],
  )

  const draftPlateState = useMemo(
    () => resolveOpeningPlateState(commissionSearchRows, draftState.commissionIds, orderedCharacters, precomputedPlateContext),
    [
      commissionSearchRows,
      draftState.commissionIds,
      orderedCharacters,
      precomputedPlateContext,
    ],
  )

  const draftCommissionIds = draftState.commissionIds
  const draftSlotById = useMemo(
    () => new Map(draftCommissionIds.map((id, index) => [id, index] as const)),
    [draftCommissionIds],
  )
  const effectiveCommissions = draftPlateState.effectiveCommissions
  const activePreviewIndex = useMemo(() => {
    if (effectiveCommissions.length === 0) {
      return -1
    }
    if (previewCommissionId !== null) {
      const found = effectiveCommissions.findIndex(item => item.id === previewCommissionId)
      if (found !== -1) {
        return found
      }
    }
    return 0
  }, [effectiveCommissions, previewCommissionId])
  const activePreviewCommission = activePreviewIndex >= 0
    ? (effectiveCommissions[activePreviewIndex] ?? null)
    : null

  useLayoutEffect(() => {
    const pending = pendingMoveFocusRef.current
    if (!pending) {
      return
    }
    pendingMoveFocusRef.current = null
    const controls = [
      ...poolListRef.current?.querySelectorAll<HTMLButtonElement>('button[data-pool-move-direction]') ?? [],
    ].filter(control => Number(control.dataset.poolMoveId) === pending.commissionId && !control.disabled)
    const target = controls.find(control => control.dataset.poolMoveDirection === pending.direction) ?? controls[0]
    target?.focus()
  }, [draftCommissionIds])

  const isDirty = !areCommissionIdListsEqual(draftCommissionIds, savedCommissionIds)
  const isPoolFull = draftCommissionIds.length >= MAX_OPENING_PLATE_POOL_SIZE
  const hasStaleDraft = isReady && draftPlateState.ineligibleIds.length > 0
  const disabled = !isReady || isSaving

  const updateDraftIds = (nextIds: number[]) => {
    setSaveError(null)
    setDraftState(previous => ({
      ...previous,
      commissionIds: nextIds,
      dirty: !areCommissionIdListsEqual(nextIds, savedCommissionIds),
    }))
  }

  const persistOpeningPlate = (nextCommissionIds: number[]) => {
    const expectedCommissionIds = [...savedCommissionIds]
    setSaveError(null)
    startSave(() => {
      return saveHomeOpeningPlate(nextCommissionIds, { expectedCommissionIds })
        .then((result) => {
          if (result.status === 'success') {
            const nextData: HomeOpeningPlateAdminData = result.homeOpeningPlate ?? buildHomeOpeningPlateAdminData(
              nextCommissionIds,
              nextCommissionIds.length === 0
                ? null
                : new Date().toISOString(),
            )
            const persistedIds = extractOpeningPlateCommissionIds(nextData)
            const cached = readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')
            if (cached) {
              writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', {
                ...cached,
                homeOpeningPlate: nextData,
              })
            }
            setSavedOverride({
              propSourceKey: propIdsKey,
              commissionIds: persistedIds,
            })
            setDraftState({
              sourceKey: persistedIds.join(','),
              commissionIds: persistedIds,
              dirty: false,
            })
            notifyDataUpdate()
            markPendingRebuild()
            onSaved?.(nextData)
            toast.push({
              id: 'save-home-opening-plate',
              tone: 'success',
              message: persistedIds.length === 0
                ? 'Opening plate reset to automatic.'
                : persistedIds.length === 1
                  ? 'Opening plate saved.'
                  : `Opening plate pool saved (${persistedIds.length} works).`,
              durationMs: 2500,
            })
            return
          }
          if (result.conflict && result.homeOpeningPlate) {
            const latestIds = extractOpeningPlateCommissionIds(result.homeOpeningPlate)
            const cached = readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')
            if (cached) {
              writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', {
                ...cached,
                homeOpeningPlate: result.homeOpeningPlate,
              })
            }
            setSavedOverride({
              propSourceKey: propIdsKey,
              commissionIds: latestIds,
            })
            setDraftState({
              sourceKey: latestIds.join(','),
              commissionIds: latestIds,
              dirty: false,
            })
            onSaved?.(result.homeOpeningPlate)
          }
          setSaveError(result.message ?? 'Unable to save opening plate.')
        })
        .catch(() => {
          setSaveError('Unable to save opening plate.')
        })
    })
  }

  const draftCommissionIdsRef = useRef(draftCommissionIds)
  const savedCommissionIdsRef = useRef(savedCommissionIds)
  useLayoutEffect(() => {
    draftCommissionIdsRef.current = draftCommissionIds
    savedCommissionIdsRef.current = savedCommissionIds
  }, [draftCommissionIds, savedCommissionIds])

  const handleToggleCandidate = useCallback((commissionId: number) => {
    const currentDraftIds = draftCommissionIdsRef.current
    const existingIndex = currentDraftIds.indexOf(commissionId)
    if (existingIndex !== -1) {
      const nextIds = currentDraftIds.filter(id => id !== commissionId)
      setSaveError(null)
      setDraftState(previous => ({
        ...previous,
        commissionIds: nextIds,
        dirty: !areCommissionIdListsEqual(nextIds, savedCommissionIdsRef.current),
      }))
      return
    }
    if (currentDraftIds.length >= MAX_OPENING_PLATE_POOL_SIZE) {
      return
    }
    const nextIds = [...currentDraftIds, commissionId]
    setPreviewCommissionId(commissionId)
    setSaveError(null)
    setDraftState(previous => ({
      ...previous,
      commissionIds: nextIds,
      dirty: !areCommissionIdListsEqual(nextIds, savedCommissionIdsRef.current),
    }))
  }, [])

  const handleMovePoolItem = (
    commissionId: number,
    index: number,
    direction: MoveDirection,
    button: HTMLButtonElement,
  ) => {
    const toIndex = direction === 'up'
      ? index - 1
      : index + 1
    if (toIndex < 0 || toIndex >= draftCommissionIds.length) {
      return
    }
    if (button === document.activeElement) {
      pendingMoveFocusRef.current = { commissionId, direction }
    }
    const row = rowById.get(commissionId)
    const label = row
      ? getCommissionTitle(row)
      : `Artwork #${commissionId}`
    setPreviewCommissionId(commissionId)
    updateDraftIds(arrayMove(draftCommissionIds, index, toIndex))
    setOrderAnnouncement(`${label} moved to slot ${toIndex + 1} of ${draftCommissionIds.length}.`)
  }

  const handleRemovePoolItem = (commissionId: number) => {
    const row = rowById.get(commissionId)
    const label = row
      ? getCommissionTitle(row)
      : `Artwork #${commissionId}`
    updateDraftIds(draftCommissionIds.filter(id => id !== commissionId))
    setOrderAnnouncement(`${label} removed from opening plate pool.`)
  }

  const handleResetToAuto = () => {
    setSaveError(null)
    setPreviewCommissionId(null)
    if (savedCommissionIds.length === 0) {
      setDraftState({
        sourceKey: '',
        commissionIds: [],
        dirty: false,
      })
      return
    }
    persistOpeningPlate([])
  }

  const handleSave = () => {
    if (!isDirty || hasStaleDraft) {
      return
    }
    persistOpeningPlate(draftCommissionIds)
  }

  const canResetToAuto = !disabled && (savedCommissionIds.length > 0 || draftCommissionIds.length > 0)
  const canSave = !disabled && isDirty && !hasStaleDraft

  const statusBadgeLabel = !isReady
    ? 'Loading…'
    : savedPlateState.mode === 'pool'
      ? `Pool (${savedPlateState.curatedCommissions.length} / ${MAX_OPENING_PLATE_POOL_SIZE})`
      : savedPlateState.mode === 'single'
        ? 'Fixed'
        : 'Auto'

  const headerSubtitle = !isReady
    ? `Choose up to ${MAX_OPENING_PLATE_POOL_SIZE} works for the public home page opening plate.`
    : savedPlateState.mode === 'pool' && savedPlateState.curatedCommission
      ? `Random pool (${savedPlateState.curatedCommissions.length} works) · Default slot 1: ${getCommissionTitle(savedPlateState.curatedCommission)} · ${savedPlateState.curatedCommission.characterName}`
      : savedPlateState.mode === 'single' && savedPlateState.curatedCommission
        ? `Fixed single: ${getCommissionTitle(savedPlateState.curatedCommission)} · ${savedPlateState.curatedCommission.characterName}`
        : savedPlateState.autoCommission
          ? `Auto fallback: ${getCommissionTitle(savedPlateState.autoCommission)} · ${savedPlateState.autoCommission.characterName}`
          : 'Auto mode · No eligible works with a source image yet.'

  const draftModeSummary = draftCommissionIds.length === 0
    ? savedPlateState.autoCommission
      ? `Auto (0 / ${MAX_OPENING_PLATE_POOL_SIZE}) — newest visible work with an image: ${getCommissionTitle(savedPlateState.autoCommission)} · ${savedPlateState.autoCommission.characterName}.`
      : `Auto (0 / ${MAX_OPENING_PLATE_POOL_SIZE}) — newest visible work with an image when available.`
    : draftCommissionIds.length === 1
      ? `Fixed single (1 / ${MAX_OPENING_PLATE_POOL_SIZE}) — displays this work on every load.`
      : `Random rotation pool (${draftCommissionIds.length} / ${MAX_OPENING_PLATE_POOL_SIZE}) — rotates across reloads without repeating consecutive visits. Slot 1 is the initial SSR default.`

  return (
    <section
      aria-labelledby="featured-opening-plate-title"
      className="min-w-0 space-y-6 rounded-xl border border-gray-200 bg-card p-4 text-sm text-card-foreground sm:p-6 dark:border-gray-800"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4 dark:border-gray-800">
        <div className="min-w-0 space-y-1">
          <h2 id="featured-opening-plate-title" className="text-base font-semibold text-gray-900 dark:text-gray-100">
            Opening lead plate
          </h2>
          <p className="text-caption tabular-nums text-gray-500 dark:text-gray-400">
            {headerSubtitle}
          </p>
        </div>
        <Badge
          data-opening-plate-status={isReady
            ? savedPlateState.mode
            : 'loading'}
          variant={isReady && savedPlateState.mode !== 'auto'
            ? 'default'
            : 'secondary'}
          className="text-caption font-medium tabular-nums"
        >
          {statusBadgeLabel}
        </Badge>
      </header>

      <FieldSet disabled={disabled} aria-busy={!isReady && isLoading} className="min-w-0 gap-6">
        <div className="grid min-w-0 gap-8 @min-[54rem]/workspace:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div className="min-w-0 space-y-5">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ToggleGroup
                  variant="segmented"
                  size="sm"
                  aria-label="Preview viewport"
                  value={[previewViewport]}
                  onValueChange={(next) => {
                    const selected = next[0] as PreviewViewport | undefined
                    if (selected) {
                      setPreviewViewport(selected)
                    }
                  }}
                >
                  <Toggle value="desktop" aria-label="Desktop preview (640 by 262.5)">
                    <IconDeviceDesktop className="size-3.5" stroke={1.8} aria-hidden="true" />
                    <span>Desktop</span>
                  </Toggle>
                  <Toggle value="mobile" aria-label="Mobile preview (390 by 160)">
                    <IconDeviceMobile className="size-3.5" stroke={1.8} aria-hidden="true" />
                    <span>Mobile</span>
                  </Toggle>
                </ToggleGroup>

                <ToggleGroup
                  variant="segmented"
                  size="sm"
                  aria-label="Preview visibility"
                  value={[previewVisibility]}
                  onValueChange={(next) => {
                    const selected = next[0] as PreviewVisibility | undefined
                    if (selected) {
                      setPreviewVisibility(selected)
                    }
                  }}
                >
                  <Toggle value="unlocked">
                    <IconEye className="size-3.5" stroke={1.8} aria-hidden="true" />
                    <span>Unlocked</span>
                  </Toggle>
                  <Toggle value="veil">
                    <IconEyeOff className="size-3.5" stroke={1.8} aria-hidden="true" />
                    <span>18+ Veil</span>
                  </Toggle>
                </ToggleGroup>
              </div>

              <OpeningPlatePreviewStage
                activeSlotIndex={activePreviewIndex}
                commission={activePreviewCommission}
                effectiveCommissions={effectiveCommissions}
                isLoading={isLoading}
                isReady={isReady}
                onSelectSlot={setPreviewCommissionId}
                viewport={previewViewport}
                visibility={previewVisibility}
              />
            </div>

            <div data-opening-plate-pool-queue="true" className="min-w-0 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="opening-plate-pool-title" className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  Opening plate pool
                </h3>
                <span
                  data-opening-plate-pool-count="true"
                  className="text-caption tabular-nums text-gray-500 dark:text-gray-400"
                >
                  {isReady
                    ? `${draftCommissionIds.length} / ${MAX_OPENING_PLATE_POOL_SIZE}`
                    : `— / ${MAX_OPENING_PLATE_POOL_SIZE}`}
                </span>
              </div>

              {isReady && (
                <p
                  data-opening-plate-mode-summary="true"
                  className="text-caption tabular-nums text-gray-500 dark:text-gray-400"
                >
                  {draftModeSummary}
                </p>
              )}

              <div
                ref={poolListRef}
                className="min-w-0 border-y border-gray-200 dark:border-gray-800"
              >
                {!isReady
                  ? isLoading
                    ? (
                        <div className="divide-y divide-gray-200 dark:divide-gray-800">
                          <span className="sr-only">Loading opening plate pool…</span>
                          {[0, 1].map(index => (
                            <div key={index} aria-hidden="true" className="flex items-center gap-2.5 py-2.5">
                              <Skeleton animated className="size-5 shrink-0 rounded-full" />
                              <Skeleton animated className="h-4 flex-1 rounded" />
                              <Skeleton animated className="size-8 rounded-md" />
                            </div>
                          ))}
                        </div>
                      )
                    : (
                        <p className="py-3 text-caption text-gray-500 dark:text-gray-400">
                          Opening plate pool is unavailable.
                        </p>
                      )
                  : draftCommissionIds.length === 0
                    ? (
                        <p className="py-3 text-caption text-gray-500 dark:text-gray-400">
                          No curated works selected. Pick 1 work for a fixed plate, or 2–5 works for a random rotation pool.
                        </p>
                      )
                    : (
                        <div
                          role="list"
                          aria-labelledby="opening-plate-pool-title"
                          className="divide-y divide-gray-200 dark:divide-gray-800"
                        >
                          {draftCommissionIds.map((commissionId, index) => {
                            const row = rowById.get(commissionId)
                            const isEligible = Boolean(row && isEligibleOpeningPlate(row))
                            const isPreviewing = activePreviewCommission?.id === commissionId
                            const itemLabel = row
                              ? getCommissionTitle(row)
                              : `Artwork #${commissionId}`

                            return (
                              <div
                                key={commissionId}
                                role="listitem"
                                data-opening-plate-pool-item={commissionId}
                                data-pool-slot={index + 1}
                                className={cn(
                                  'flex min-w-0 items-center gap-2 py-2',
                                  isPreviewing && 'bg-gray-900/4 dark:bg-white/6',
                                )}
                              >
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    'inline-flex size-5 shrink-0 items-center justify-center rounded-full text-2xs font-medium tabular-nums',
                                    isEligible
                                      ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-950'
                                      : 'bg-amber-600 text-white dark:bg-amber-400 dark:text-gray-950',
                                  )}
                                >
                                  {index + 1}
                                </span>

                                <button
                                  type="button"
                                  disabled={!isEligible}
                                  aria-current={isPreviewing ? 'true' : undefined}
                                  onClick={() => {
                                    if (isEligible) {
                                      setPreviewCommissionId(commissionId)
                                    }
                                  }}
                                  className={cn(
                                    'flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden rounded-md px-1.5 py-1 text-left transition-colors pointer-coarse:min-h-11',
                                    focusOutlineClass,
                                    isEligible
                                      ? 'hover:bg-gray-900/4 dark:hover:bg-white/6'
                                      : 'cursor-not-allowed opacity-75',
                                  )}
                                >
                                  {row && isEligible && (
                                    <CandidateRowThumbnail commission={row} compact />
                                  )}
                                  <span className="min-w-0 flex-1 space-y-0.5">
                                    <span className="block truncate text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100">
                                      {itemLabel}
                                    </span>
                                    <span className="block truncate text-caption text-gray-500 dark:text-gray-400">
                                      {row && isEligible
                                        ? row.characterName
                                        : 'Unavailable (hidden, deleted, or missing image)'}
                                    </span>
                                  </span>
                                </button>

                                <div className="flex shrink-0 items-center gap-0.5">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    disabled={disabled || index === 0}
                                    aria-label={`Move ${itemLabel} up`}
                                    data-pool-move-id={commissionId}
                                    data-pool-move-direction="up"
                                    className="text-gray-500 dark:text-gray-400"
                                    onClick={event => handleMovePoolItem(commissionId, index, 'up', event.currentTarget)}
                                  >
                                    <IconArrowUp className="size-4" stroke={1.8} aria-hidden="true" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    disabled={disabled || index === draftCommissionIds.length - 1}
                                    aria-label={`Move ${itemLabel} down`}
                                    data-pool-move-id={commissionId}
                                    data-pool-move-direction="down"
                                    className="text-gray-500 dark:text-gray-400"
                                    onClick={event => handleMovePoolItem(commissionId, index, 'down', event.currentTarget)}
                                  >
                                    <IconArrowDown className="size-4" stroke={1.8} aria-hidden="true" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    disabled={disabled}
                                    aria-label={`Remove ${itemLabel} from pool`}
                                    data-pool-remove-id={commissionId}
                                    className="text-gray-500 dark:text-gray-400"
                                    onClick={() => handleRemovePoolItem(commissionId)}
                                  >
                                    <IconX className="size-4" stroke={1.8} aria-hidden="true" />
                                  </Button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
              </div>

              <p className="sr-only" aria-live="polite" data-opening-plate-order-status="true">
                {orderAnnouncement}
              </p>
            </div>
          </div>

          <div className="min-w-0 space-y-3 @min-[54rem]/workspace:border-l @min-[54rem]/workspace:border-gray-200 @min-[54rem]/workspace:pl-8 @min-[54rem]/workspace:dark:border-gray-800">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="opening-plate-picker-title" className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Select artwork
              </h3>
              {isReady && (
                <span className="text-caption tabular-nums text-gray-500 dark:text-gray-400">
                  {eligibleRows.length}
                  {' '}
                  {eligibleRows.length === 1
                    ? 'eligible work'
                    : 'eligible works'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SearchInput
                value={searchQuery}
                onFocus={() => setIsSearchActive(true)}
                onValueChange={setSearchQuery}
                onClear={() => setSearchQuery('')}
                clearLabel="Clear opening plate search"
                preventEnterSubmit
                showIcon
                placeholder="Search eligible works"
                aria-label="Search eligible works"
                wrapperClassName="relative min-w-0 flex-1 basis-40"
              />

              <Select
                items={characterFilterItems}
                value={isReady ? effectiveCharacterFilter : 'all'}
                onValueChange={(value) => {
                  if (value) {
                    setCharacterFilter(value)
                  }
                }}
                disabled={!isReady || orderedCharacters.length === 0}
              >
                <SelectTrigger
                  aria-label="Filter opening plate candidates by character"
                  className="min-w-0 basis-full sm:w-48 sm:basis-auto"
                >
                  <SelectValue placeholder="All characters" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="all">
                      {isReady
                        ? `All characters (${eligibleRows.length})`
                        : 'All characters'}
                    </SelectItem>
                    {activeCharacters.length > 0 && (
                      <SelectItem value="active">
                        {`Active only (${activeEligibleCount})`}
                      </SelectItem>
                    )}
                    {archivedCharacters.length > 0 && (
                      <SelectItem value="archived">
                        {`Archived only (${archivedEligibleCount})`}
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
                            {`${character.name} (${eligibleCountByCharacter.get(character.id) ?? 0})`}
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
                            {`${character.name} (${eligibleCountByCharacter.get(character.id) ?? 0})`}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </>
                  )}
                </SelectContent>
              </Select>
            </div>

            <div
              role="list"
              aria-labelledby="opening-plate-picker-title"
              className="h-72 overflow-y-auto rounded-lg border border-gray-200 divide-y divide-gray-200 @min-[54rem]/workspace:h-120 dark:border-gray-800 dark:divide-gray-800"
            >
              {!isReady
                ? isLoading
                  ? (
                      <div className="divide-y divide-gray-200 dark:divide-gray-800">
                        <span className="sr-only">Loading eligible commissions…</span>
                        {[0, 1, 2, 3].map(index => (
                          <div key={index} aria-hidden="true" className="flex items-center gap-3 p-2.5">
                            <Skeleton animated className="aspect-1280/525 w-20 shrink-0 rounded" />
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <Skeleton animated className="h-4 w-3/4 rounded" />
                              <Skeleton animated className="h-3.5 w-1/2 rounded" />
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  : (
                      <p className="p-3 text-sm text-gray-500 dark:text-gray-400">
                        Commissions are unavailable.
                      </p>
                    )
                : filteredCandidates.length === 0
                  ? (
                      <p className="p-3 text-sm text-gray-500 dark:text-gray-400">
                        {searchQuery || effectiveCharacterFilter !== 'all'
                          ? 'No eligible works match this filter.'
                          : 'No visible works with a source image yet.'}
                      </p>
                    )
                  : filteredCandidates.map((row) => {
                      const poolSlotIndex = draftSlotById.get(row.id)
                      const isSelected = poolSlotIndex !== undefined
                      return (
                        <OpeningPlateCandidateItem
                          key={row.id}
                          row={row}
                          poolSlotIndex={poolSlotIndex}
                          isAddDisabled={!isSelected && isPoolFull}
                          isAutoFallback={savedPlateState.autoCommission?.id === row.id}
                          isArchived={characterStatusById.get(row.characterId) === 'archived'}
                          disabled={disabled}
                          onToggle={handleToggleCandidate}
                        />
                      )
                    })}
            </div>

            <div className="space-y-1 text-caption text-gray-500 dark:text-gray-400">
              <p>
                {isPoolFull
                  ? `Pool limit reached (${MAX_OPENING_PLATE_POOL_SIZE} / ${MAX_OPENING_PLATE_POOL_SIZE}). Remove a work from the pool to add another.`
                  : 'Click a work to add it to the pool; click again to remove.'}
              </p>
              <p>
                {excludedCount > 0
                  ? `Hidden works and works without a source image are excluded (${excludedCount} excluded).`
                  : 'Only visible works with a source image can be selected.'}
              </p>
            </div>
          </div>
        </div>
      </FieldSet>

      {hasStaleDraft && (
        <Alert variant="warning" data-opening-plate-stale-draft="true">
          <IconAlertTriangle className="mt-0.5 size-4 shrink-0" stroke={1.8} aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <AlertTitle>
              {draftPlateState.ineligibleIds.length === 1
                ? 'Selected artwork is no longer eligible'
                : 'Some selected artworks are no longer eligible'}
            </AlertTitle>
            <AlertDescription>
              One or more works in the drafted pool were hidden, deleted, or lost their source image. Remove unavailable entries or reset to auto.
            </AlertDescription>
          </div>
        </Alert>
      )}

      {saveError && (
        <FloatingNotice tone="error" onDismiss={() => setSaveError(null)}>
          {saveError}
        </FloatingNotice>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-gray-200 pt-5 dark:border-gray-800">
        <div className="space-y-1">
          <p className="text-sm font-medium tabular-nums text-gray-700 dark:text-gray-200" aria-live="polite">
            {isDirty
              ? 'Unsaved changes'
              : savedPlateState.mode === 'pool'
                ? `Saved rotation pool (${savedPlateState.curatedCommissions.length} works)`
                : savedPlateState.mode === 'single'
                  ? 'Saved fixed plate'
                  : 'Automatic selection active'}
          </p>
          <p className="text-caption text-gray-500 dark:text-gray-400">
            Save, then publish to update the home page.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={!canResetToAuto}
            onClick={handleResetToAuto}
          >
            <IconRotate className="size-4" stroke={1.8} aria-hidden="true" />
            <span>Reset to auto</span>
          </Button>
          <Button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="min-w-24"
          >
            {isSaving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </footer>
    </section>
  )
}

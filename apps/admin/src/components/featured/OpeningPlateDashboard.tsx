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
  IconCheck,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconEye,
  IconEyeOff,
  IconPhoto,
  IconRotate,
  IconStar,
} from '@tabler/icons-react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useAdminCommissionSearch } from '../../hooks/useAdminCommissionSearch'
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
  buildOpeningPlateVeilStyle,
  isEligibleOpeningPlate,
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
  commission: AdminCommissionSearchRow | null
  isLoading: boolean
  isReady: boolean
  viewport: PreviewViewport
  visibility: PreviewVisibility
}

function OpeningPlatePreviewStage({
  commission,
  isLoading,
  isReady,
  viewport,
  visibility,
}: PreviewStageProps) {
  const [imageVersion, setImageVersion] = useState(() => (commission
    ? readPreviewImageVersion(commission.id)
    : 0))
  const [lastCommissionId, setLastCommissionId] = useState<number | null>(commission?.id ?? null)
  const [errorSrc, setErrorSrc] = useState<string | null>(null)
  const [sampledState, setSampledState] = useState<{ src: string, palette: FrostPalette | null }>({
    src: '',
    palette: null,
  })
  const imageRef = useRef<HTMLImageElement | null>(null)
  const sampleAbortRef = useRef<AbortController | null>(null)

  if ((commission?.id ?? null) !== lastCommissionId) {
    setLastCommissionId(commission?.id ?? null)
    setImageVersion(commission
      ? readPreviewImageVersion(commission.id)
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

  const triggerPaletteSampling = useCallback((img: HTMLImageElement, src: string) => {
    sampleAbortRef.current?.abort()
    const controller = new AbortController()
    sampleAbortRef.current = controller
    void sampleFrostPaletteWithCorsFallback(img, controller.signal).then((palette) => {
      if (!controller.signal.aborted) {
        setSampledState({ src, palette })
      }
    })
  }, [])

  useEffect(() => {
    return () => {
      sampleAbortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!previewSrc) {
      return
    }
    const img = imageRef.current
    if (img && img.complete && img.naturalWidth > 0) {
      triggerPaletteSampling(img, previewSrc)
    }
  }, [previewSrc, triggerPaletteSampling])

  const frostPalette = previewSrc && sampledState.src === previewSrc
    ? sampledState.palette
    : null
  const veilStyle = useMemo(() => buildOpeningPlateVeilStyle(frostPalette), [frostPalette])
  const spec = viewportSpecs[viewport]
  const isVeil = visibility === 'veil'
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
            triggerPaletteSampling(event.currentTarget, previewSrc)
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

  return (
    <div
      data-opening-plate-preview="true"
      data-preview-viewport={viewport}
      data-preview-visibility={visibility}
      className="min-w-0 rounded-xl border border-gray-200/90 bg-gray-50/80 p-3 sm:p-4 dark:border-gray-800 dark:bg-white/3"
    >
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

function CandidateRowThumbnail({ commission }: { commission: AdminCommissionSearchRow }) {
  const [errorSrc, setErrorSrc] = useState<string | null>(null)
  const src = getCommissionSourceImageUrl(commission.id, 0, commission.sourceImageHash)

  return (
    <div className="aspect-1280/525 w-20 shrink-0 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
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
  const propCommissionId = homeOpeningPlate?.commissionId ?? null
  // Authoritative override from the latest successful PUT so UI never snaps back to stale props while bootstrap refreshes or if refresh fails.
  const [savedOverride, setSavedOverride] = useState<{
    propSource: number | null
    commissionId: number | null
  } | null>(null)
  if (savedOverride !== null && savedOverride.propSource !== propCommissionId) {
    setSavedOverride(null)
  }
  const savedCommissionId = savedOverride !== null && savedOverride.propSource === propCommissionId
    ? savedOverride.commissionId
    : propCommissionId

  const [draftState, setDraftState] = useState<{
    source: number | null
    commissionId: number | null
    dirty: boolean
  }>(() => ({
    source: savedCommissionId,
    commissionId: savedCommissionId,
    dirty: false,
  }))

  // Preserve unsaved local selection across background bootstrap refreshes, and clear dirty when remote catches up to the draft.
  if (draftState.source !== savedCommissionId) {
    setDraftState(previous => ({
      source: savedCommissionId,
      commissionId: previous.dirty
        ? previous.commissionId
        : savedCommissionId,
      dirty: previous.dirty && previous.commissionId !== savedCommissionId,
    }))
  }

  const [previewViewport, setPreviewViewport] = useState<PreviewViewport>('desktop')
  const [previewVisibility, setPreviewVisibility] = useState<PreviewVisibility>('unlocked')
  const [searchQuery, setSearchQuery] = useState('')
  const [isSearchActive, setIsSearchActive] = useState(false)
  const [characterFilter, setCharacterFilter] = useState('all')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [isSaving, startSave] = useTransition()
  const deferredSearchQuery = useDeferredValue(searchQuery)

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

  const savedPlateState = useMemo(
    () => resolveOpeningPlateState(commissionSearchRows, savedCommissionId, orderedCharacters),
    [commissionSearchRows, orderedCharacters, savedCommissionId],
  )

  const draftPlateState = useMemo(
    () => resolveOpeningPlateState(commissionSearchRows, draftState.commissionId, orderedCharacters),
    [commissionSearchRows, draftState.commissionId, orderedCharacters],
  )

  const isDirty = draftState.commissionId !== savedCommissionId
  const disabled = !isReady || isSaving

  const persistOpeningPlate = (nextCommissionId: number | null) => {
    setSaveError(null)
    startSave(() => {
      return saveHomeOpeningPlate(nextCommissionId)
        .then((result) => {
          if (result.status === 'success') {
            const nextData: HomeOpeningPlateAdminData = result.homeOpeningPlate ?? {
              commissionId: nextCommissionId,
              updatedAt: nextCommissionId === null
                ? null
                : new Date().toISOString(),
            }
            const cached = readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')
            if (cached) {
              writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', {
                ...cached,
                homeOpeningPlate: nextData,
              })
            }
            setSavedOverride({
              propSource: propCommissionId,
              commissionId: nextData.commissionId,
            })
            setDraftState({
              source: nextData.commissionId,
              commissionId: nextData.commissionId,
              dirty: false,
            })
            notifyDataUpdate()
            markPendingRebuild()
            onSaved?.(nextData)
            toast.push({
              id: 'save-home-opening-plate',
              tone: 'success',
              message: nextData.commissionId === null
                ? 'Opening plate reset to automatic.'
                : 'Opening plate saved.',
              durationMs: 2500,
            })
            return
          }
          setSaveError(result.message ?? 'Unable to save opening plate.')
        })
        .catch(() => {
          setSaveError('Unable to save opening plate.')
        })
    })
  }

  const handleSelectCandidate = (commissionId: number) => {
    setSaveError(null)
    setDraftState(previous => ({
      ...previous,
      commissionId,
      dirty: commissionId !== savedCommissionId,
    }))
  }

  const handleResetToAuto = () => {
    setSaveError(null)
    if (savedCommissionId === null) {
      setDraftState({
        source: null,
        commissionId: null,
        dirty: false,
      })
      return
    }
    persistOpeningPlate(null)
  }

  const handleSave = () => {
    if (!isDirty || draftPlateState.curatedCommission === null) {
      return
    }
    persistOpeningPlate(draftState.commissionId)
  }

  const isDraftIneligible = isReady && draftState.commissionId !== null && draftPlateState.curatedCommission === null
  const canResetToAuto = !disabled && (savedCommissionId !== null || draftState.commissionId !== null)
  const canSave = !disabled && isDirty && draftState.commissionId !== null && draftPlateState.curatedCommission !== null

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
          <p className="text-caption text-gray-500 dark:text-gray-400">
            {!isReady
              ? 'Choose the artwork displayed first on the public home page.'
              : savedPlateState.mode === 'curated' && savedPlateState.curatedCommission
                ? `Curated: ${getCommissionTitle(savedPlateState.curatedCommission)} · ${savedPlateState.curatedCommission.characterName}`
                : savedPlateState.autoCommission
                  ? `Auto fallback: ${getCommissionTitle(savedPlateState.autoCommission)} · ${savedPlateState.autoCommission.characterName}`
                  : 'Auto mode · No eligible works with a source image yet.'}
          </p>
        </div>
        <Badge
          data-opening-plate-status={isReady
            ? savedPlateState.mode
            : 'loading'}
          variant={isReady && savedPlateState.mode === 'curated'
            ? 'default'
            : 'secondary'}
          className="text-caption font-medium"
        >
          {!isReady
            ? 'Loading…'
            : savedPlateState.mode === 'curated'
              ? 'Curated'
              : 'Auto'}
        </Badge>
      </header>

      <FieldSet disabled={disabled} aria-busy={!isReady && isLoading} className="min-w-0 gap-6">
        <div className="grid min-w-0 gap-8 @min-[54rem]/workspace:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div className="min-w-0 space-y-4">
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
              commission={draftPlateState.effectiveCommission}
              isLoading={isLoading}
              isReady={isReady}
              viewport={previewViewport}
              visibility={previewVisibility}
            />

            {isReady && savedPlateState.autoCommission && (
              <p className="text-caption text-gray-500 dark:text-gray-400">
                Automatic fallback resolves to newest visible work with an image:
                {' '}
                <span className="font-medium text-gray-700 tabular-nums dark:text-gray-200">
                  {getCommissionTitle(savedPlateState.autoCommission)}
                </span>
                {' · '}
                <span>{savedPlateState.autoCommission.characterName}</span>
                .
              </p>
            )}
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
              className="h-72 overflow-y-auto rounded-lg border border-gray-200 divide-y divide-gray-200 dark:border-gray-800 dark:divide-gray-800"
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
                      const isSelected = draftState.commissionId === row.id
                      const isSavedCurated = savedPlateState.mode === 'curated' && savedPlateState.curatedCommission?.id === row.id
                      const isAutoFallback = savedPlateState.autoCommission?.id === row.id
                      const isArchived = characterStatusById.get(row.characterId) === 'archived'
                      return (
                        <div key={row.id} role="listitem">
                          <button
                            type="button"
                            data-opening-plate-candidate={row.id}
                            aria-pressed={isSelected}
                            onClick={() => handleSelectCandidate(row.id)}
                            className={cn(
                              'flex w-full min-w-0 items-center gap-3 overflow-hidden px-2.5 py-2 text-left transition-colors pointer-coarse:min-h-11',
                              focusOutlineClass,
                              isSelected
                                ? 'bg-gray-900/6 text-gray-950 dark:bg-white/10 dark:text-gray-100'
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
                              {isSavedCurated && (
                                <Badge variant="default" className="text-2xs">
                                  <IconStar className="size-3" stroke={1.8} aria-hidden="true" />
                                  <span>Curated</span>
                                </Badge>
                              )}
                              {!isSavedCurated && isAutoFallback && (
                                <Badge variant="secondary" className="text-2xs">
                                  Auto
                                </Badge>
                              )}
                              {isSelected && (
                                <IconCheck className="size-4 text-gray-900 dark:text-gray-100" stroke={1.8} aria-hidden="true" />
                              )}
                            </span>
                          </button>
                        </div>
                      )
                    })}
            </div>

            <p className="text-caption text-gray-500 dark:text-gray-400">
              {excludedCount > 0
                ? `Hidden works and works without a source image are excluded (${excludedCount} excluded).`
                : 'Only visible works with a source image can be selected.'}
            </p>
          </div>
        </div>
      </FieldSet>

      {isDraftIneligible && (
        <Alert variant="warning" data-opening-plate-stale-draft="true">
          <IconAlertTriangle className="mt-0.5 size-4 shrink-0" stroke={1.8} aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <AlertTitle>Selected artwork is no longer eligible</AlertTitle>
            <AlertDescription>
              The drafted commission was hidden, deleted, or lost its source image. Choose another eligible work or reset to auto.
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
          <p className="text-sm font-medium text-gray-700 dark:text-gray-200" aria-live="polite">
            {isDirty
              ? 'Unsaved changes'
              : savedPlateState.mode === 'curated'
                ? 'Saved curated plate'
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

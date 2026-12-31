import type {
  AdminBootstrapData,
  AdminCommissionSearchRow,
  CharacterRow,
  CommissionRow,
  HomeOpeningPlateAdminData,
} from '@commission-index/domain'
import type { ChangeEvent } from 'react'
import type { FormState } from '../../lib/formState'
import { Alert, AlertDescription, AlertTitle } from '@commission-index/ui/alert'
import { Badge } from '@commission-index/ui/badge'
import { Button } from '@commission-index/ui/button'
import { DialogFooter } from '@commission-index/ui/dialog'
import { IconAlertTriangle, IconPhotoUp, IconStar, IconTrash } from '@tabler/icons-react'
import {
  useActionState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react'
import { useSourceImagePicker } from '../../hooks/useSourceImagePicker'
import { useToast } from '../../hooks/useToast'
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard'
import {
  deleteCommissionAction,
  replaceCommissionSourceImageAction,
  saveHomeOpeningPlate,
  updateCommissionAction,
} from '../../lib/adminActions'
import { readCachedAdminJson, writeCachedAdminJson } from '../../lib/adminApi'
import {
  buildCommissionDraftSnapshot,
  preventNativeFormReset,
} from '../../lib/commissionDraft'
import {
  formatCommissionPublicId,
  getCommissionAccessibleLabel,
  getCommissionTitle,
} from '../../lib/commissionPresentation'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import { findDuplicateCommissionHints } from '../../lib/duplicateCommissionHints'
import { INITIAL_FORM_STATE } from '../../lib/formState'
import {
  buildHomeOpeningPlateAdminData,
  extractOpeningPlateCommissionIds,
  hasCommissionSourceImage,
  MAX_OPENING_PLATE_POOL_SIZE,
  normalizeOpeningPlateCommissionIds,
} from '../../lib/openingPlate'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import {
  getCommissionSourceImageUrl,
  publishPreviewImageVersion,
  readPreviewImageVersion,
} from '../../lib/sourceImagePreview'
import { CommissionHiddenSwitch } from '../create/CommissionFormFields'
import { CommissionSharedFields } from '../create/CommissionSharedFields'
import { DuplicateCommissionNotice } from '../create/DuplicateCommissionNotice'
import { DialogNoticeSlot, FloatingNotice } from '../FloatingNotice'
import { FormStatusIndicator } from '../FormStatusIndicator'
import { LazyImageCropDialog } from '../image/LazyImageCropDialog'
import { SubmitButton } from '../SubmitButton'
import { ConfirmAlertDialog } from './ConfirmAlertDialog'

interface CommissionEditFormProps {
  characters: CharacterRow[]
  commission: CommissionRow
  commissionSearchRows: AdminCommissionSearchRow[]
  isActive?: boolean
  onCancel?: () => void
  onDelete?: () => void
  onDirtyChange?: (isDirty: boolean) => void
  onOpeningPlateChange?: (commissionIds: number[]) => void
  onSaveSuccess?: (updated: CommissionRow) => void
  openingPlateCommissionIds?: readonly number[]
}

const emptyOpeningPlateIds: readonly number[] = []

export function CommissionEditForm({
  characters,
  commission,
  commissionSearchRows,
  isActive = true,
  onCancel,
  onDelete,
  onDirtyChange,
  onOpeningPlateChange,
  onSaveSuccess,
  openingPlateCommissionIds = emptyOpeningPlateIds,
}: CommissionEditFormProps) {
  const toast = useToast()
  const [state, formAction, isSaving] = useActionState(saveCommission, INITIAL_FORM_STATE)
  const [isDeleting, startDelete] = useTransition()
  const [isUploading, startUpload] = useTransition()
  const [isSettingOpeningPlate, startSetOpeningPlate] = useTransition()
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [openingPlateError, setOpeningPlateError] = useState<string | null>(null)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const normalizedPropOpeningPlateIds = useMemo(
    () => normalizeOpeningPlateCommissionIds(openingPlateCommissionIds),
    [openingPlateCommissionIds],
  )
  const propOpeningPlateKey = normalizedPropOpeningPlateIds.join(',')
  const [openingPlateState, setOpeningPlateState] = useState(() => ({
    propKey: propOpeningPlateKey,
    currentIds: normalizedPropOpeningPlateIds,
  }))
  if (openingPlateState.propKey !== propOpeningPlateKey) {
    setOpeningPlateState({
      propKey: propOpeningPlateKey,
      currentIds: normalizedPropOpeningPlateIds,
    })
  }
  const sortedCharacters = useMemo(
    () => characters.toSorted((left, right) => left.sortOrder - right.sortOrder),
    [characters],
  )
  const initialCharacterId = useMemo(() => {
    const exists = characters.some(character => character.id === commission.characterId)
    return exists
      ? commission.characterId
      : (sortedCharacters[0]?.id ?? commission.characterId)
  }, [characters, commission.characterId, sortedCharacters])
  const [selectedCharacterId, setSelectedCharacterId] = useState<number>(initialCharacterId)
  const [isHidden, setIsHidden] = useState(commission.hidden)
  const [commissionDate, setCommissionDate] = useState(commission.commissionDate ?? '')
  const [creatorName, setCreatorName] = useState(commission.creatorName ?? '')
  const [workGroupId, setWorkGroupId] = useState(commission.workGroupId ?? '')
  const [partNumber, setPartNumber] = useState(commission.partNumber?.toString() ?? '')
  const [linksValue, setLinksValue] = useState(() => commission.links.join('\n'))
  const [designValue, setDesignValue] = useState(commission.design ?? '')
  const [descriptionValue, setDescriptionValue] = useState(commission.description ?? '')
  const [keywordValue, setKeywordValue] = useState(commission.keyword ?? '')
  const [errorSrc, setErrorSrc] = useState<string | null>(null)
  const [imageVersion, setImageVersion] = useState(() => readPreviewImageVersion(commission.id, commission.sourceImageHash))
  const {
    inspectPickedFile,
    isInspectingImage,
    openFilePicker,
    pendingCropFile,
    setPendingCropFile,
    sourceImageInputRef,
  } = useSourceImagePicker({ isActive })
  const draftSnapshot = buildCommissionDraftSnapshot({
    characterId: selectedCharacterId,
    hidden: isHidden,
    commissionDate,
    creatorName,
    workGroupId,
    partNumber,
    links: linksValue,
    design: designValue,
    description: descriptionValue,
    keyword: keywordValue,
  })
  const [savedSnapshot, setSavedSnapshot] = useState(draftSnapshot)
  const isDirty = draftSnapshot !== savedSnapshot || pendingCropFile !== null || isInspectingImage
  useUnsavedChangesGuard(isActive && isDirty)
  useEffect(() => {
    onDirtyChange?.(isActive && isDirty)
    return () => onDirtyChange?.(false)
  }, [isActive, isDirty, onDirtyChange])
  const previewImageSrc = getCommissionSourceImageUrl(commission.id, imageVersion, commission.sourceImageHash)
  const accessibleLabel = getCommissionAccessibleLabel(commission)
  const hasSourceImage = hasCommissionSourceImage(commission) || imageVersion > 0
  const openingPlatePoolIds = openingPlateState.currentIds
  const openingPlateSlotIndex = openingPlatePoolIds.indexOf(commission.id)
  const isCuratedOpeningPlate = openingPlateSlotIndex !== -1
  const isOpeningPlatePoolFull = openingPlatePoolIds.length >= MAX_OPENING_PLATE_POOL_SIZE
  const canSetAsOpeningPlate = !commission.hidden && !isHidden && hasSourceImage
  const showHiddenOpeningPlateWarning = isCuratedOpeningPlate && isHidden
  const duplicateHints = useMemo(
    () => findDuplicateCommissionHints({
      characterId: selectedCharacterId,
      commissionId: commission.id,
      commissions: commissionSearchRows,
      commissionDate: commissionDate || null,
      creatorName,
      workGroupId,
      partNumber: partNumber
        ? Number(partNumber)
        : null,
      keyword: keywordValue,
    }),
    [
      commission.id,
      commissionDate,
      commissionSearchRows,
      creatorName,
      keywordValue,
      partNumber,
      selectedCharacterId,
      workGroupId,
    ],
  )

  const latestOpeningPlatePoolIdsRef = useRef(openingPlatePoolIds)
  useLayoutEffect(() => {
    latestOpeningPlatePoolIdsRef.current = openingPlatePoolIds
  }, [openingPlatePoolIds])

  const patchCachedOpeningPlateRemoval = () => {
    const cached = readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')
    const cachedIds = cached?.homeOpeningPlate
      ? extractOpeningPlateCommissionIds(cached.homeOpeningPlate)
      : null
    const localIds = latestOpeningPlatePoolIdsRef.current
    const nextIds = (cachedIds ?? localIds).filter(id => id !== commission.id)

    if (cached && cachedIds?.includes(commission.id)) {
      writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', {
        ...cached,
        homeOpeningPlate: buildHomeOpeningPlateAdminData(
          nextIds,
          nextIds.length > 0
            ? (cached.homeOpeningPlate?.updatedAt ?? new Date().toISOString())
            : null,
        ),
      })
    }

    const didLocalPoolContainCommission = localIds.includes(commission.id)
    const didIdsChange = nextIds.length !== localIds.length
      || nextIds.some((id, index) => id !== localIds[index])
    if (didLocalPoolContainCommission || didIdsChange) {
      setOpeningPlateState(previous => ({
        ...previous,
        currentIds: (cachedIds ?? previous.currentIds).filter(id => id !== commission.id),
      }))
      onOpeningPlateChange?.(nextIds)
    }
  }

  async function saveCommission(previous: FormState, payload: FormData): Promise<FormState> {
    if (isDeleting || isUploading || isInspectingImage || isSettingOpeningPlate) {
      return previous
    }
    // 回调只反映本次提交；等待响应期间继续输入的草稿不应冒充已保存数据。
    const field = (name: string) => payload.get(name)?.toString().trim() ?? ''
    const requestedGroupId = field('workGroupId')
    const savedGroupId = requestedGroupId === 'new'
      ? crypto.randomUUID()
      : requestedGroupId
    payload.set('workGroupId', savedGroupId)
    const characterId = Number(field('characterId'))
    const updated: CommissionRow = {
      ...commission,
      characterId,
      characterName: sortedCharacters.find(character => character.id === characterId)?.name ?? commission.characterName,
      commissionDate: field('commissionDate') || null,
      creatorName: field('creatorName') || null,
      workGroupId: savedGroupId || null,
      partNumber: field('partNumber')
        ? Number(field('partNumber'))
        : null,
      description: field('description') || null,
      design: field('design') || null,
      hidden: field('hidden') === 'on',
      keyword: field('keyword') || null,
      links: field('links').split('\n').map(link => link.trim()).filter(Boolean),
    }
    let result: FormState
    try {
      result = await updateCommissionAction(previous, payload)
    }
    catch {
      return { status: 'error', message: 'Unable to update commission.' }
    }
    if (result.status === 'success') {
      setWorkGroupId(current => current === requestedGroupId
        ? savedGroupId
        : current)
      if (updated.hidden) {
        patchCachedOpeningPlateRemoval()
      }
      notifyDataUpdate()
      markPendingRebuild()
      setSavedSnapshot(buildCommissionDraftSnapshot({
        characterId: updated.characterId,
        hidden: updated.hidden,
        commissionDate: updated.commissionDate ?? '',
        creatorName: updated.creatorName ?? '',
        workGroupId: updated.workGroupId ?? '',
        partNumber: updated.partNumber?.toString() ?? '',
        links: updated.links.join('\n'),
        design: updated.design ?? '',
        description: updated.description ?? '',
        keyword: updated.keyword ?? '',
      }))
      onSaveSuccess?.(updated)
    }
    return result
  }

  const handleConfirmDelete = () => {
    setDeleteError(null)
    startDelete(() => {
      return deleteCommissionAction(commission.id)
        .then((result) => {
          if (result.status === 'success') {
            patchCachedOpeningPlateRemoval()
            notifyDataUpdate()
            markPendingRebuild()
            toast.push({
              id: `delete-commission:${commission.id}`,
              tone: 'success',
              message: 'Entry deleted.',
            })
            setIsDeleteDialogOpen(false)
            onDelete?.()
            return
          }

          setIsDeleteDialogOpen(false)
          setDeleteError(result.message ?? 'Failed to delete commission.')
        })
        .catch(() => {
          setIsDeleteDialogOpen(false)
          setDeleteError('Failed to delete commission.')
        })
    })
  }

  const clearSourceImageInput = () => {
    if (sourceImageInputRef.current) {
      sourceImageInputRef.current.value = ''
    }
  }

  const uploadSourceImage = (file: File) => {
    const payload = new FormData()
    payload.set('id', String(commission.id))
    payload.set('sourceImage', file)
    setUploadError(null)

    startUpload(() => {
      return replaceCommissionSourceImageAction(payload)
        .then((result) => {
          if (result.status === 'success') {
            const nextVersion = Date.now()
            notifyDataUpdate()
            markPendingRebuild()
            toast.push({
              id: `replace-source-image:${commission.id}`,
              tone: 'success',
              message: result.message ?? `Source image for commission #${formatCommissionPublicId(commission.publicId)} replaced.`,
            })
            setErrorSrc(null)
            setImageVersion(nextVersion)
            publishPreviewImageVersion(commission.id, nextVersion, commission.sourceImageHash ?? null)
            return
          }

          setUploadError(result.message ?? 'Failed to replace source image.')
        })
        .catch(() => {
          setUploadError('Failed to replace source image.')
        })
        .finally(clearSourceImageInput)
    })
  }

  const handleSourceImageChange = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) {
      return
    }

    const accepted = inspectPickedFile(file, {
      onError: setUploadError,
      onPassthrough: uploadSourceImage,
    })
    if (!accepted) {
      input.value = ''
    }
  }

  const handleCropCancel = () => {
    setPendingCropFile(null)
    clearSourceImageInput()
  }

  const handleCropConfirm = (file: File) => {
    setPendingCropFile(null)
    uploadSourceImage(file)
  }

  const handleSetAsOpeningPlate = () => {
    if (!canSetAsOpeningPlate || isCuratedOpeningPlate || isOpeningPlatePoolFull) {
      return
    }
    const expectedCommissionIds = [...openingPlatePoolIds]
    const nextIds = [...openingPlatePoolIds, commission.id]
    setOpeningPlateError(null)
    startSetOpeningPlate(() => {
      return saveHomeOpeningPlate(nextIds, { expectedCommissionIds })
        .then((result) => {
          if (result.status === 'success') {
            const nextData: HomeOpeningPlateAdminData = result.homeOpeningPlate ?? buildHomeOpeningPlateAdminData(
              nextIds,
              new Date().toISOString(),
            )
            const persistedIds = extractOpeningPlateCommissionIds(nextData)
            const cached = readCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap')
            if (cached) {
              writeCachedAdminJson<AdminBootstrapData>('/api/admin/bootstrap', {
                ...cached,
                homeOpeningPlate: nextData,
              })
            }
            setOpeningPlateState(previous => ({ ...previous, currentIds: persistedIds }))
            notifyDataUpdate()
            markPendingRebuild()
            onOpeningPlateChange?.(persistedIds)
            toast.push({
              id: `set-opening-plate:${commission.id}`,
              tone: 'success',
              message: persistedIds.length === 1
                ? 'Opening plate updated.'
                : `Added to opening plate pool (${persistedIds.length} / ${MAX_OPENING_PLATE_POOL_SIZE}).`,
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
            setOpeningPlateState(previous => ({ ...previous, currentIds: latestIds }))
            onOpeningPlateChange?.(latestIds)
          }
          setOpeningPlateError(result.message ?? 'Failed to set opening plate.')
        })
        .catch(() => {
          setOpeningPlateError('Failed to set opening plate.')
        })
    })
  }

  return (
    <form
      ref={preventNativeFormReset}
      action={formAction}
      className="flex min-h-0 flex-1 flex-col"
    >
      <input type="hidden" name="id" value={commission.id} />

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5">
        <div className="
          group relative aspect-1280/525 w-full overflow-hidden rounded-xl
          bg-gray-50
          dark:bg-gray-900/30
        "
        >
          {errorSrc === previewImageSrc
            ? (
                <div className="
                  flex size-full items-center justify-center text-caption text-gray-500
                  dark:text-gray-300
                "
                >
                  Image not found
                </div>
              )
            : (
                <img
                  src={previewImageSrc}
                  alt={`Source image for ${accessibleLabel}`}
                  loading="lazy"
                  className="size-full object-contain"
                  onError={() => setErrorSrc(previewImageSrc)}
                />
              )}

          <input
            ref={sourceImageInputRef}
            type="file"
            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
            className="hidden"
            onChange={handleSourceImageChange}
          />

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={openFilePicker}
            disabled={isDeleting || isUploading || isSaving || isInspectingImage || isSettingOpeningPlate}
            aria-label={`Reupload source image for ${accessibleLabel}`}
            title={`Public ID: ${commission.publicId}`}
            className="absolute right-3 bottom-3 rounded-full border-white/20 bg-black/55 text-white hover:bg-black/70 hover:text-white focus-visible:outline-white pointer-coarse:size-11 dark:text-white dark:hover:bg-black/70 dark:hover:text-white dark:focus-visible:outline-white"
          >
            <IconPhotoUp className="size-4" stroke={1.8} aria-hidden="true" />
          </Button>
        </div>

        {pendingCropFile
          ? (
              <LazyImageCropDialog
                key={`${pendingCropFile.name}:${pendingCropFile.lastModified}`}
                file={pendingCropFile}
                onCancel={handleCropCancel}
                onConfirm={handleCropConfirm}
              />
            )
          : null}

        {(isCuratedOpeningPlate || canSetAsOpeningPlate) && (
          <div
            data-opening-plate-control="true"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200/90 bg-gray-50/70 px-3 py-2 text-caption dark:border-gray-800 dark:bg-white/4"
          >
            <div className="flex min-w-0 items-center gap-2 text-gray-700 dark:text-gray-200">
              <IconStar className="size-4 shrink-0 text-gray-500 dark:text-gray-400" stroke={1.8} aria-hidden="true" />
              <span className="tabular-nums">
                {isCuratedOpeningPlate
                  ? openingPlatePoolIds.length === 1
                    ? 'Curated as the home opening plate.'
                    : `In opening plate pool (slot ${openingPlateSlotIndex + 1} of ${openingPlatePoolIds.length}).`
                  : isOpeningPlatePoolFull
                    ? `Opening plate pool is full (${openingPlatePoolIds.length} / ${MAX_OPENING_PLATE_POOL_SIZE}).`
                    : 'Home opening plate'}
              </span>
            </div>
            {isCuratedOpeningPlate
              ? (
                  <Badge variant="default" className="text-caption font-medium tabular-nums">
                    {openingPlatePoolIds.length === 1
                      ? 'Opening plate'
                      : `Pool #${openingPlateSlotIndex + 1}`}
                  </Badge>
                )
              : isOpeningPlatePoolFull
                ? (
                    <Badge variant="secondary" className="text-caption font-medium tabular-nums">
                      {`${openingPlatePoolIds.length} / ${MAX_OPENING_PLATE_POOL_SIZE}`}
                    </Badge>
                  )
                : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSetAsOpeningPlate}
                      disabled={isDeleting || isUploading || isSaving || isInspectingImage || isSettingOpeningPlate}
                    >
                      {isSettingOpeningPlate
                        ? 'Saving…'
                        : openingPlatePoolIds.length === 0
                          ? 'Set as opening plate'
                          : 'Add to opening plate pool'}
                    </Button>
                  )}
          </div>
        )}

        <CommissionSharedFields
          characterOptions={sortedCharacters}
          selectedCharacterId={selectedCharacterId}
          onCharacterChange={id => setSelectedCharacterId(id ?? initialCharacterId)}
          commissionDate={commissionDate}
          onCommissionDateChange={setCommissionDate}
          commissionSearchRows={commissionSearchRows}
          workGroupId={workGroupId}
          onWorkGroupIdChange={setWorkGroupId}
          partNumber={partNumber}
          onPartNumberChange={setPartNumber}
          creatorName={creatorName}
          onCreatorNameChange={setCreatorName}
          linksValue={linksValue}
          onLinksChange={setLinksValue}
          designValue={designValue}
          onDesignChange={setDesignValue}
          descriptionValue={descriptionValue}
          onDescriptionChange={setDescriptionValue}
          keywordValue={keywordValue}
          onKeywordChange={setKeywordValue}
          visibilityControl={<CommissionHiddenSwitch isHidden={isHidden} onChange={setIsHidden} />}
        />

        {showHiddenOpeningPlateWarning && (
          <Alert variant="warning" data-opening-plate-hidden-warning="true">
            <IconAlertTriangle className="mt-0.5 size-4 shrink-0" stroke={1.8} aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <AlertTitle>
                {openingPlatePoolIds.length === 1
                  ? 'Opening plate will reset to Auto'
                  : 'Commission will be removed from opening plate pool'}
              </AlertTitle>
              <AlertDescription>
                {openingPlatePoolIds.length === 1
                  ? 'This commission is currently the curated opening plate. Saving it as Hidden will automatically reset the opening plate to Auto.'
                  : 'This commission is currently in the opening plate pool. Saving it as Hidden will automatically remove it from the pool.'}
              </AlertDescription>
            </div>
          </Alert>
        )}

        <DuplicateCommissionNotice hints={duplicateHints} />
      </div>

      <DialogNoticeSlot />

      <FormStatusIndicator
        status={state.status}
        message={state.message}
        errorFallback="Unable to update commission."
      />
      {openingPlateError
        ? (
            <FloatingNotice tone="error" onDismiss={() => setOpeningPlateError(null)}>
              {openingPlateError}
            </FloatingNotice>
          )
        : null}
      {uploadError
        ? (
            <FloatingNotice tone="error" onDismiss={() => setUploadError(null)}>
              {uploadError}
            </FloatingNotice>
          )
        : null}
      {deleteError
        ? (
            <FloatingNotice tone="error" onDismiss={() => setDeleteError(null)}>
              {deleteError}
            </FloatingNotice>
          )
        : null}

      <DialogFooter className="flex-row flex-wrap items-center justify-between gap-3 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:justify-between sm:pb-4">
        <Button
          type="button"
          variant="ghost-destructive"
          onClick={() => setIsDeleteDialogOpen(true)}
          disabled={isDeleting || isUploading || isSaving || isInspectingImage || isSettingOpeningPlate}
          className="-ml-2 shrink-0"
        >
          <IconTrash className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />
          <span>Delete</span>
        </Button>

        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
          {onCancel
            ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={onCancel}
                  disabled={isDeleting}
                  className="min-w-20 shrink-0"
                >
                  Cancel
                </Button>
              )
            : null}
          <SubmitButton disabled={isDeleting || isUploading || isInspectingImage || isSettingOpeningPlate}>Save changes</SubmitButton>
        </div>
      </DialogFooter>

      <ConfirmAlertDialog
        open={isDeleteDialogOpen}
        title="Delete commission?"
        description="This will permanently remove this commission and its source image. This action cannot be undone."
        detail={(
          <p className="text-sm text-gray-700 [overflow-wrap:anywhere] dark:text-gray-200">
            <span className="font-semibold [overflow-wrap:anywhere]">{getCommissionTitle(commission)}</span>
            {' · '}
            <span>{commission.characterName}</span>
          </p>
        )}
        confirmLabel={isDeleting ? 'Deleting…' : 'Delete'}
        pending={isDeleting}
        onCancel={() => setIsDeleteDialogOpen(false)}
        onConfirm={handleConfirmDelete}
      />
    </form>
  )
}

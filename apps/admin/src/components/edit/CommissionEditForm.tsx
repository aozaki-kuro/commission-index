import type {
  AdminCommissionSearchRow,
  CharacterRow,
  CommissionRow,
} from '@commission-index/domain'
import type { ChangeEvent } from 'react'
import type { FormState } from '../../lib/formState'
import { Button } from '@commission-index/ui/button'
import { DialogFooter } from '@commission-index/ui/dialog'
import { IconPhotoUp, IconTrash } from '@tabler/icons-react'
import {
  useActionState,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from 'react'
import { useSourceImagePicker } from '../../hooks/useSourceImagePicker'
import { useToast } from '../../hooks/useToast'
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard'
import {
  deleteCommissionAction,
  replaceCommissionSourceImageAction,
  updateCommissionAction,
} from '../../lib/adminActions'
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
  onSaveSuccess?: (updated: CommissionRow) => void
}

export function CommissionEditForm({
  characters,
  commission,
  commissionSearchRows,
  isActive = true,
  onCancel,
  onDelete,
  onDirtyChange,
  onSaveSuccess,
}: CommissionEditFormProps) {
  const toast = useToast()
  const [state, formAction, isSaving] = useActionState(saveCommission, INITIAL_FORM_STATE)
  const [isDeleting, startDelete] = useTransition()
  const [isUploading, startUpload] = useTransition()
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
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
  const [imageVersion, setImageVersion] = useState(() => readPreviewImageVersion(commission.id))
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

  async function saveCommission(previous: FormState, payload: FormData): Promise<FormState> {
    // 回调只反映本次提交；等待响应期间继续输入的草稿不应冒充已保存数据。
    const field = (name: string) => payload.get(name)?.toString().trim() ?? ''
    const requestedGroupId = field('workGroupId')
    const savedGroupId = requestedGroupId === 'new'
      ? crypto.randomUUID()
      : requestedGroupId
    payload.set('workGroupId', savedGroupId)
    const characterId = Number(field('characterId'))
    // A move changes both groups; capture the origin before awaiting because the prop may update meanwhile.
    // Limit: a stale tab's origin can miss the group another tab moved the work into; that group refreshes on the next unscoped refresh.
    const affectedCharacterIds = [commission.characterId, characterId]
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
      notifyDataUpdate({ characterIds: affectedCharacterIds })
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
    const characterIds = [commission.characterId]
    setDeleteError(null)
    startDelete(() => {
      return deleteCommissionAction(commission.id)
        .then((result) => {
          if (result.status === 'success') {
            notifyDataUpdate({ characterIds })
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
    const characterIds = [commission.characterId]
    setUploadError(null)

    startUpload(() => {
      return replaceCommissionSourceImageAction(payload)
        .then((result) => {
          if (result.status === 'success') {
            const nextVersion = Date.now()
            notifyDataUpdate({ characterIds })
            markPendingRebuild()
            toast.push({
              id: `replace-source-image:${commission.id}`,
              tone: 'success',
              message: result.message ?? `Source image for commission #${formatCommissionPublicId(commission.publicId)} replaced.`,
            })
            setErrorSrc(null)
            setImageVersion(nextVersion)
            publishPreviewImageVersion(commission.id, nextVersion)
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
            disabled={isDeleting || isUploading || isSaving || isInspectingImage}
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

        <DuplicateCommissionNotice hints={duplicateHints} />
      </div>

      <DialogNoticeSlot />

      <FormStatusIndicator
        status={state.status}
        message={state.message}
        errorFallback="Unable to update commission."
      />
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
          disabled={isDeleting || isUploading || isSaving || isInspectingImage}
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
          <SubmitButton disabled={isDeleting || isUploading || isInspectingImage}>Save changes</SubmitButton>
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

import type {
  AdminCommissionSearchRow,
  CharacterStatus,
  CreatorAliasRow,
} from '@commission-index/domain'
import type { ChangeEvent, DragEvent, ReactNode } from 'react'
import type { FormState } from '../../lib/formState'
import type { CropEditorState } from '../../lib/imageCrop'
import { Button } from '@commission-index/ui/button'
import { DialogFooter } from '@commission-index/ui/dialog'
import { IconCrop, IconPhotoUp } from '@tabler/icons-react'
import { useActionState, useEffect, useMemo, useRef, useState } from 'react'
import { useSourceImagePicker } from '../../hooks/useSourceImagePicker'
import { useToast } from '../../hooks/useToast'
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard'
import { addCommissionAction } from '../../lib/adminActions'
import {
  buildCommissionDraftSnapshot,
  preventNativeFormReset,
} from '../../lib/commissionDraft'
import {
  buildFileNameSegmentContext,
  classifyFileNameSegments,
  extractCommissionDetails,
  resolveCharacterToken,
} from '../../lib/commissionFileDetails'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import { findDuplicateCommissionHints } from '../../lib/duplicateCommissionHints'
import { INITIAL_FORM_STATE } from '../../lib/formState'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { setFileInputValue } from '../../lib/sourceImagePassthrough'
import { DialogNoticeSlot, FloatingNotice } from '../FloatingNotice'
import { FormStatusIndicator } from '../FormStatusIndicator'
import { LazyImageCropDialog } from '../image/LazyImageCropDialog'
import { SubmitButton } from '../SubmitButton'
import { CommissionHiddenSwitch } from './CommissionFormFields'
import { CommissionSharedFields } from './CommissionSharedFields'
import { DuplicateCommissionNotice } from './DuplicateCommissionNotice'

interface CharacterOption {
  id: number
  name: string
  nameJa?: string | null
  nameZhTw?: string | null
  searchAliases?: readonly string[]
  status: CharacterStatus
  sortOrder: number
}

interface AddCommissionFormProps {
  characters: CharacterOption[]
  commissionSearchRows: AdminCommissionSearchRow[]
  creatorAliases: CreatorAliasRow[]
  bootstrapState: 'loading' | 'ready' | 'unavailable'
  initialCharacterId?: number | null
  isActive?: boolean
  onCancel?: () => void
  onDirtyChange?: (isDirty: boolean) => void
  onCreated?: (characterId: number) => void
}

const previewOverlayButtonClassName
  = 'rounded-full border-white/20 bg-black/55 text-white hover:bg-black/70 hover:text-white focus-visible:outline-white pointer-coarse:size-11 dark:text-white dark:hover:bg-black/70 dark:hover:text-white dark:focus-visible:outline-white'

function hasDraggedFiles(event: DragEvent) {
  return event.dataTransfer.types.includes('Files')
}

function SourceImagePreview({
  file,
  isDropTarget,
  children,
}: {
  file: File
  isDropTarget: boolean
  children: ReactNode
}) {
  const imageRef = useRef<HTMLImageElement>(null)
  useEffect(() => {
    if (!imageRef.current)
      return
    const url = URL.createObjectURL(file)
    imageRef.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  return (
    <div
      className={`
        relative aspect-1280/525 w-full overflow-hidden rounded-xl bg-gray-50
        dark:bg-gray-900/30
        ${isDropTarget
      ? 'outline-2 -outline-offset-2 outline-gray-400 outline-dashed dark:outline-gray-500'
      : ''}
      `}
    >
      <img ref={imageRef} alt="Cropped artwork ready to upload" className="size-full object-contain" />
      {children}
    </div>
  )
}

export function AddCommissionForm({
  characters,
  commissionSearchRows,
  creatorAliases,
  bootstrapState,
  initialCharacterId = null,
  isActive = true,
  onCancel,
  onDirtyChange,
  onCreated,
}: AddCommissionFormProps) {
  const [characterId, setCharacterId] = useState<number | null>(initialCharacterId)
  const [isHidden, setIsHidden] = useState(false)
  const [commissionDate, setCommissionDate] = useState('')
  const [creatorName, setCreatorName] = useState('')
  const [workGroupId, setWorkGroupId] = useState('')
  const [partNumber, setPartNumber] = useState('')
  const [linksValue, setLinksValue] = useState('')
  const [designValue, setDesignValue] = useState('')
  const [descriptionValue, setDescriptionValue] = useState('')
  const [keywordValue, setKeywordValue] = useState('')
  const [sourceImageError, setSourceImageError] = useState<string | null>(null)
  const [characterMismatchNotice, setCharacterMismatchNotice] = useState<string | null>(null)
  const toast = useToast()
  const [croppedImage, setCroppedImage] = useState<File | null>(null)
  const {
    inspectPickedFile,
    isInspectingImage,
    openFilePicker,
    pendingCropFile,
    setPendingCropFile,
    sourceImageInputRef,
  } = useSourceImagePicker({ isActive })
  // The original pick, kept so the crop can be redone without re-cropping the lossy 1280×525 output.
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  // The frame confirmed for sourceFile, so "Edit image" reopens where the last crop left off.
  const [sourceCropState, setSourceCropState] = useState<CropEditorState | null>(null)
  const [isDropTarget, setIsDropTarget] = useState(false)
  // dragenter/dragleave fire for every child element; only the outermost pair toggles the highlight.
  const dragDepthRef = useRef(0)
  const uploadButtonRef = useRef<HTMLButtonElement | null>(null)
  const characterIdRef = useRef(characterId)

  useEffect(() => {
    characterIdRef.current = characterId
  }, [characterId])

  const draftSnapshot = buildCommissionDraftSnapshot({
    characterId,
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
  const [savedSnapshot, setSavedSnapshot] = useState(() => buildCommissionDraftSnapshot({
    characterId: initialCharacterId,
    hidden: false,
    commissionDate: '',
    creatorName: '',
    workGroupId: '',
    partNumber: '',
    links: '',
    design: '',
    description: '',
    keyword: '',
  }))

  const isDirty = draftSnapshot !== savedSnapshot
    || croppedImage !== null
    || pendingCropFile !== null
    || isInspectingImage

  useUnsavedChangesGuard(isActive && isDirty)
  useEffect(() => {
    onDirtyChange?.(isActive && isDirty)
    return () => onDirtyChange?.(false)
  }, [isActive, isDirty, onDirtyChange])

  const options = useMemo(
    () => characters.toSorted((left, right) => left.sortOrder - right.sortOrder),
    [characters],
  )

  const duplicateHints = useMemo(
    () =>
      findDuplicateCommissionHints({
        characterId,
        commissions: commissionSearchRows,
        commissionDate: commissionDate || null,
        creatorName,
        workGroupId: workGroupId || null,
        partNumber: partNumber
          ? Number(partNumber)
          : null,
        keyword: keywordValue,
      }),
    [
      characterId,
      commissionDate,
      commissionSearchRows,
      creatorName,
      keywordValue,
      workGroupId,
      partNumber,
    ],
  )

  async function saveCommission(previous: FormState, payload: FormData): Promise<FormState> {
    if (bootstrapState !== 'ready' || isInspectingImage) {
      return previous
    }
    const submittedCharacterId = Number(payload.get('characterId'))
    const result = await addCommissionAction(previous, payload)
    if (result.status !== 'success') {
      return result
    }

    const hasValidCharacterId = Number.isInteger(submittedCharacterId) && submittedCharacterId > 0
    notifyDataUpdate()
    markPendingRebuild()
    toast.push({
      id: 'create-commission-success',
      tone: 'success',
      message: result.message || 'Commission saved.',
    })

    if (sourceImageInputRef.current) {
      sourceImageInputRef.current.value = ''
    }
    setCroppedImage(null)
    setSourceFile(null)
    setSourceCropState(null)
    setPendingCropFile(null)
    setSourceImageError(null)
    setCharacterMismatchNotice(null)
    setCharacterId(initialCharacterId)
    setIsHidden(false)
    setCommissionDate('')
    setCreatorName('')
    setWorkGroupId('')
    setPartNumber('')
    setLinksValue('')
    setDesignValue('')
    setDescriptionValue('')
    setKeywordValue('')
    setSavedSnapshot(buildCommissionDraftSnapshot({
      characterId: initialCharacterId,
      hidden: false,
      commissionDate: '',
      creatorName: '',
      workGroupId: '',
      partNumber: '',
      links: '',
      design: '',
      description: '',
      keyword: '',
    }))
    onDirtyChange?.(false)
    onCreated?.(hasValidCharacterId
      ? submittedCharacterId
      : 0)

    return result
  }

  const [state, formAction, isSaving] = useActionState(saveCommission, INITIAL_FORM_STATE)

  // The file input only ever holds the confirmed crop/passthrough output; anything else picked is put back.
  const restoreFileInput = (input: HTMLInputElement) => {
    if (croppedImage)
      setFileInputValue(input, croppedImage)
    else
      input.value = ''
  }

  const applyConfirmedImage = (output: File, source: File, editorState: CropEditorState | null) => {
    const input = sourceImageInputRef.current
    if (!input) {
      return
    }

    try {
      setFileInputValue(input, output)
    }
    catch {
      input.value = ''
      setSourceImageError('This browser could not attach the processed image to the form.')
      return
    }

    setSourceImageError(null)
    setCroppedImage(output)
    setSourceFile(source)
    setSourceCropState(editorState)
    const formatLabel = output.type === 'image/png'
      ? 'PNG'
      : 'JPG'

    // Re-cropping the retained source must not overwrite details typed since the first crop.
    if (source === sourceFile) {
      toast.push({ id: 'source-image-ready', tone: 'success', message: `Image updated (1280×525 ${formatLabel}).` })
      return
    }

    const details = extractCommissionDetails(source.name)
    if (!details) {
      setCharacterMismatchNotice(null)
      toast.push({
        id: 'source-image-ready',
        tone: 'success',
        message: `Ready: ${output.name} (1280×525 ${formatLabel}). Add delivery details if known.`,
      })
      return
    }

    const classified = details.segments.length > 0
      ? classifyFileNameSegments(details.segments, buildFileNameSegmentContext(commissionSearchRows, creatorAliases))
      : { creatorName: details.creatorName, keyword: '' }
    const character = details.characterToken
      ? resolveCharacterToken(details.characterToken, options)
      : null
    setCommissionDate(details.commissionDate)
    setCreatorName(classified.creatorName)
    // Character, keyword and part only fill fields that are still empty.
    const currentCharacterId = characterIdRef.current
    if (character) {
      if (currentCharacterId === null) {
        setCharacterId(character.id)
        setCharacterMismatchNotice(null)
      }
      else if (character.id !== currentCharacterId) {
        const keptCharacterName = options.find(option => option.id === currentCharacterId)?.name ?? 'selected character'
        setCharacterMismatchNotice(`File name matched ${character.name}; kept ${keptCharacterName}.`)
      }
      else {
        setCharacterMismatchNotice(null)
      }
    }
    else {
      setCharacterMismatchNotice(null)
    }
    if (classified.keyword) {
      setKeywordValue(current => current.trim()
        ? current
        : classified.keyword)
    }
    if (!workGroupId)
      setPartNumber(current => current || details.partNumber?.toString() || '')
    toast.push({
      id: 'source-image-ready',
      tone: 'success',
      message: details.partNumber
        ? `Image ready (1280×525 ${formatLabel}). Details were suggested; enable part grouping to use part ${details.partNumber}.`
        : `Image ready (1280×525 ${formatLabel}). Delivery details were suggested from the image name.`,
    })
  }

  const processPickedSourceImage = (file: File) => {
    inspectPickedFile(file, {
      onError: setSourceImageError,
      onPassthrough: (passthrough, source) => applyConfirmedImage(passthrough, source, null),
      onReadError: () => {
        if (sourceImageInputRef.current) {
          restoreFileInput(sourceImageInputRef.current)
        }
      },
    })
  }

  const handleSourceImageChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    restoreFileInput(event.currentTarget)
    processPickedSourceImage(file)
  }

  const handleArtworkDragEnter = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event))
      return
    event.preventDefault()
    dragDepthRef.current += 1
    setIsDropTarget(true)
  }

  const handleArtworkDragOver = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event))
      return
    // Without preventDefault the browser navigates to the dropped file and drops the draft.
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleArtworkDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event))
      return
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0)
      setIsDropTarget(false)
  }

  // A drop bypasses the file input: the input only ever holds the confirmed crop/passthrough output.
  const handleArtworkDrop = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event))
      return
    event.preventDefault()
    dragDepthRef.current = 0
    setIsDropTarget(false)
    const file = event.dataTransfer.files[0]
    if (!file || pendingCropFile || isSaving || isInspectingImage)
      return
    processPickedSourceImage(file)
  }

  const restoreCroppedImageSelection = () => {
    setPendingCropFile(null)
    if (sourceImageInputRef.current)
      restoreFileInput(sourceImageInputRef.current)
  }

  const handleCropConfirm = (output: File, editorState: CropEditorState | null) => {
    const source = pendingCropFile
    if (!source) {
      return
    }

    setPendingCropFile(null)
    applyConfirmedImage(output, source, editorState)
  }

  return (
    <form
      ref={preventNativeFormReset}
      action={formAction}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5">
        <section
          aria-label="Artwork"
          onDragEnter={handleArtworkDragEnter}
          onDragOver={handleArtworkDragOver}
          onDragLeave={handleArtworkDragLeave}
          onDrop={handleArtworkDrop}
          className="relative"
        >
          {/* Kept sr-only (not display:none) so native required validation still guards submit. */}
          <input
            ref={sourceImageInputRef}
            id="create-commission-source-image"
            type="file"
            name="sourceImage"
            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
            required
            aria-label="Source image"
            tabIndex={-1}
            onChange={handleSourceImageChange}
            onInvalid={(event) => {
              event.preventDefault()
              setSourceImageError('Choose a JPG or PNG image before saving.')
              uploadButtonRef.current?.focus()
            }}
            className="sr-only"
          />
          {croppedImage
            ? (
                <SourceImagePreview file={croppedImage} isDropTarget={isDropTarget}>
                  <div className="absolute right-3 bottom-3 flex items-center gap-2">
                    {sourceFile
                      ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setPendingCropFile(sourceFile)}
                            disabled={pendingCropFile !== null || isInspectingImage || isSaving}
                            aria-label="Edit image"
                            title="Edit image"
                            className={previewOverlayButtonClassName}
                          >
                            <IconCrop className="size-4" stroke={1.8} aria-hidden="true" />
                          </Button>
                        )
                      : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={openFilePicker}
                      disabled={pendingCropFile !== null || isInspectingImage || isSaving}
                      aria-label="Replace image"
                      title="Replace image"
                      className={previewOverlayButtonClassName}
                    >
                      <IconPhotoUp className="size-4" stroke={1.8} aria-hidden="true" />
                    </Button>
                  </div>
                </SourceImagePreview>
              )
            : (
                <Button
                  ref={uploadButtonRef}
                  type="button"
                  variant="unstyled"
                  size="none"
                  onClick={openFilePicker}
                  disabled={pendingCropFile !== null || isInspectingImage || isSaving}
                  className={`
                    flex aspect-1280/525 w-full cursor-pointer flex-col items-center
                    justify-center gap-2 rounded-xl px-4 text-center transition
                    focus-visible:outline-2 focus-visible:outline-offset-2
                    focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400
                    disabled:cursor-not-allowed disabled:opacity-50
                    ${isDropTarget
                  ? 'border-2 border-dashed border-gray-500 bg-gray-100 text-gray-900 dark:border-gray-400 dark:bg-gray-800/80 dark:text-gray-100'
                  : 'border border-dashed border-gray-300 bg-gray-50/90 text-gray-600 hover:border-gray-400 hover:bg-gray-100/80 hover:text-gray-900 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-300 dark:hover:border-gray-500 dark:hover:bg-gray-800/60 dark:hover:text-gray-100'}
                  `}
                >
                  <span className="inline-flex size-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300">
                    <IconPhotoUp className="size-5" stroke={1.8} aria-hidden="true" />
                  </span>
                  <span className="text-sm font-medium">
                    {isDropTarget
                      ? 'Drop image to upload'
                      : isInspectingImage
                        ? 'Checking image…'
                        : 'Click or drop artwork here'}
                  </span>
                  <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                    JPG or PNG · 1280 × 525
                  </span>
                </Button>
              )}
        </section>

        <CommissionSharedFields
          characterOptions={options}
          characterDataState={bootstrapState}
          selectedCharacterId={characterId}
          onCharacterChange={(id) => {
            setCharacterId(id)
            setCharacterMismatchNotice(null)
          }}
          commissionSearchRows={commissionSearchRows}
          workGroupId={workGroupId}
          onWorkGroupIdChange={setWorkGroupId}
          partNumber={partNumber}
          onPartNumberChange={setPartNumber}
          commissionDate={commissionDate}
          onCommissionDateChange={setCommissionDate}
          creatorName={creatorName}
          onCreatorNameChange={setCreatorName}
          linksValue={linksValue}
          onLinksChange={setLinksValue}
          designValue={designValue}
          onDesignChange={setDesignValue}
          descriptionValue={descriptionValue}
          onDescriptionChange={setDescriptionValue}
          descriptionPlaceholder="Short description"
          keywordValue={keywordValue}
          onKeywordChange={setKeywordValue}
          visibilityControl={<CommissionHiddenSwitch isHidden={isHidden} onChange={setIsHidden} />}
        />

        <DuplicateCommissionNotice hints={duplicateHints} />
      </div>

      <DialogNoticeSlot />

      <FormStatusIndicator
        status={state.status === 'error'
          ? 'error'
          : 'idle'}
        message={state.message}
        errorFallback="Unable to save commission."
      />
      {sourceImageError
        ? (
            <FloatingNotice
              tone="error"
              onDismiss={() => setSourceImageError(null)}
            >
              {sourceImageError}
            </FloatingNotice>
          )
        : null}
      {characterMismatchNotice
        ? (
            <FloatingNotice
              tone="warning"
              onDismiss={() => setCharacterMismatchNotice(null)}
            >
              {characterMismatchNotice}
            </FloatingNotice>
          )
        : null}

      <DialogFooter className="flex-row flex-wrap items-center justify-end gap-2 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:gap-3 sm:pb-4">
        {onCancel
          ? (
              <Button
                type="button"
                variant="secondary"
                onClick={onCancel}
                className="min-w-20 shrink-0"
              >
                Cancel
              </Button>
            )
          : null}
        <SubmitButton disabled={bootstrapState !== 'ready' || isInspectingImage}>Save commission</SubmitButton>
      </DialogFooter>

      {pendingCropFile
        ? (
            <LazyImageCropDialog
              key={`${pendingCropFile.name}:${pendingCropFile.lastModified}`}
              file={pendingCropFile}
              initialEditorState={pendingCropFile === sourceFile
                ? sourceCropState ?? undefined
                : undefined}
              onCancel={restoreCroppedImageSelection}
              onConfirm={handleCropConfirm}
            />
          )
        : null}
    </form>
  )
}

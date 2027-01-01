import type { CropEditorState } from '../../lib/imageCrop'
import type { ImageCropSnapshot, ImageCropWorkspaceHandle } from './ImageCropWorkspace'
import { Button } from '@commission-index/ui/button'
import {
  Dialog,
  DialogBackdrop,
  DialogCloseButton,
  DialogHeader,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
} from '@commission-index/ui/dialog'
import { Toggle } from '@commission-index/ui/toggle'
import { Toolbar, ToolbarButton } from '@commission-index/ui/toolbar'
import {
  IconAlertTriangle,
  IconArrowsHorizontal,
  IconBucketDroplet,
  IconCrop,
  IconRefresh,
  IconRotate2,
  IconRotateClockwise2,
} from '@tabler/icons-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DEFAULT_CROP_FILL_COLOR,
  exportCroppedImage,
  getCropOverflowAxis,
  getCropUpscaleFactor,
  getSourceImageFileSizeError,
  sampleOverflowFillColor,
  SOURCE_IMAGE_HEIGHT,
  SOURCE_IMAGE_JPEG_QUALITY,
  SOURCE_IMAGE_WIDTH,
} from '../../lib/imageCrop'
import { ImageCropWorkspace } from './ImageCropWorkspace'

interface ImageCropDialogProps {
  file: File
  initialEditorState?: CropEditorState
  onCancel: () => void
  onConfirm: (file: File, editorState: CropEditorState | null) => void
}

export function ImageCropDialog({
  file,
  initialEditorState,
  onCancel,
  onConfirm,
}: ImageCropDialogProps) {
  const closeSessionRef = useRef(0)
  const pendingCloseRef = useRef<{ action: () => void, session: number } | null>(null)
  const [isOpen, setIsOpen] = useState(true)
  const revokeTimerRef = useRef<number | null>(null)
  const workspaceRef = useRef<ImageCropWorkspaceHandle>(null)
  // Checked once before the workspace mounts, so an oversized original is never handed to the decoder.
  const [fileSizeError] = useState(() => getSourceImageFileSizeError(file))
  const [error, setError] = useState<string | null>(fileSizeError)
  const [imageUrl] = useState(() => URL.createObjectURL(file))
  const [isProcessing, setIsProcessing] = useState(false)
  const [snapshot, setSnapshot] = useState<ImageCropSnapshot | null>(null)
  const [allowOverflow, setAllowOverflow] = useState(initialEditorState?.allowOverflow ?? false)
  const [matchedFill, setMatchedFill] = useState(initialEditorState?.fillColor ?? DEFAULT_CROP_FILL_COLOR)
  const [isSamplingFill, setIsSamplingFill] = useState(false)
  // Without overflow the frame never shows empty area, so only transparent pixels see the fill: keep them white.
  const fillColor = allowOverflow
    ? matchedFill
    : DEFAULT_CROP_FILL_COLOR
  const isFillMatched = fillColor !== DEFAULT_CROP_FILL_COLOR

  useEffect(() => {
    if (revokeTimerRef.current !== null) {
      window.clearTimeout(revokeTimerRef.current)
      revokeTimerRef.current = null
    }

    return () => {
      revokeTimerRef.current = window.setTimeout(() => {
        URL.revokeObjectURL(imageUrl)
        revokeTimerRef.current = null
      }, 0)
    }
  }, [imageUrl])

  const upscaleFactor = snapshot
    ? getCropUpscaleFactor(snapshot.mediaSize, snapshot.cropSize, snapshot.transform.zoom)
    : 1
  const isUpscaling = upscaleFactor > 1.005
  // Saving mid-sample would export the previous fill.
  const canSave = Boolean(snapshot && !error && !isProcessing && !isSamplingFill && isOpen)
  const isToolbarDisabled = !snapshot || isProcessing

  const flushPendingClose = useCallback((expectedSession?: number) => {
    const pending = pendingCloseRef.current
    if (!pending) {
      return
    }
    if (expectedSession !== undefined && pending.session !== expectedSession) {
      return
    }
    pendingCloseRef.current = null
    pending.action()
  }, [])

  // Let Base UI finish its exit transition before notifying the parent to clear files and unmount.
  const closeWithAction = (action: () => void) => {
    if (pendingCloseRef.current) {
      return
    }
    closeSessionRef.current += 1
    pendingCloseRef.current = {
      action,
      session: closeSessionRef.current,
    }
    setIsOpen(false)
  }

  const handleCancel = () => {
    if (!isProcessing) {
      closeWithAction(onCancel)
    }
  }

  const handleSave = async () => {
    if (!snapshot || !canSave) {
      return
    }

    setError(null)
    setIsProcessing(true)
    const editorState = workspaceRef.current?.getEditorState() ?? null

    try {
      const output = await exportCroppedImage({
        cropSize: snapshot.cropSize,
        fileName: file.name,
        fillColor,
        imageUrl,
        mediaSize: snapshot.mediaSize,
        sourceFile: file,
        transform: snapshot.transform,
      })
      closeWithAction(() => onConfirm(output, editorState))
    }
    catch (caughtError) {
      setError(caughtError instanceof Error
        ? caughtError.message
        : 'Unable to process this image.')
    }
    finally {
      setIsProcessing(false)
    }
  }

  const toggleMatchedFill = async () => {
    if (!snapshot) {
      return
    }
    if (isFillMatched) {
      setMatchedFill(DEFAULT_CROP_FILL_COLOR)
      return
    }

    setIsSamplingFill(true)
    try {
      const axis = getCropOverflowAxis(snapshot.mediaSize, snapshot.rotation * Math.PI / 180)
      setMatchedFill(await sampleOverflowFillColor(imageUrl, axis))
    }
    catch (caughtError) {
      setError(caughtError instanceof Error
        ? caughtError.message
        : 'Unable to sample the image background.')
    }
    finally {
      setIsSamplingFill(false)
    }
  }

  return (
    <Dialog
      open={isOpen}
      disablePointerDismissal
      onOpenChange={(open, eventDetails) => {
        if (!open) {
          if (isProcessing) {
            eventDetails.cancel()
            return
          }
          handleCancel()
        }
      }}
      onOpenChangeComplete={(open) => {
        if (open === false) {
          flushPendingClose(closeSessionRef.current)
        }
      }}
    >
      <DialogPortal>
        <DialogBackdrop
          variant="crop"
          data-dialog-overlay="crop"
          className="backdrop-blur-[20px]"
        />
        <DialogViewport variant="crop">
          <DialogPopup variant="crop" aria-describedby={undefined}>
            <DialogHeader className="gap-[16px] pt-[max(16px,env(safe-area-inset-top))] sm:gap-4 sm:pt-[max(1rem,env(safe-area-inset-top))]">
              <DialogTitle>
                <span className="block text-base font-semibold text-gray-950 dark:text-gray-100">
                  Crop source image
                </span>
                <span className="mt-0.5 block text-caption font-normal tabular-nums text-gray-500 dark:text-gray-400">
                  {`${SOURCE_IMAGE_WIDTH}×${SOURCE_IMAGE_HEIGHT} JPG · ${SOURCE_IMAGE_JPEG_QUALITY * 100}% quality`}
                </span>
              </DialogTitle>
              <DialogCloseButton disabled={isProcessing} />
            </DialogHeader>

            <div className="relative min-h-0 flex-1 overflow-hidden bg-[var(--crop-workspace)]">
              {fileSizeError
                ? null
                : (
                    <ImageCropWorkspace
                      ref={workspaceRef}
                      allowOverflow={allowOverflow}
                      fillColor={fillColor}
                      imageUrl={imageUrl}
                      initialState={initialEditorState}
                      onChange={(nextSnapshot) => {
                        setError(null)
                        setSnapshot(nextSnapshot)
                      }}
                      onError={setError}
                    />
                  )}

              <div className="pointer-events-none absolute inset-x-4 bottom-3 z-30 flex flex-col items-center sm:bottom-4">
                <div role="alert" className="flex max-w-full justify-center">
                  {error && (
                    <div className="menu-glass flex max-w-full items-start gap-1.5 rounded-lg border-red-300/80 bg-white/95 px-3 py-1.5 text-caption text-red-800 dark:border-red-500/40 dark:bg-gray-900/95 dark:text-red-300">
                      <IconAlertTriangle className="mt-0.5 size-4 shrink-0" stroke={1.8} aria-hidden="true" />
                      <span className="min-w-0 break-words">{error}</span>
                    </div>
                  )}
                </div>
                <div role="status" aria-live="polite" className="flex max-w-full justify-center">
                  {!error && isUpscaling && (
                    <div className="menu-glass flex max-w-full items-start gap-1.5 rounded-lg border-amber-300/80 bg-white/95 px-3 py-1.5 text-caption tabular-nums text-amber-800 dark:border-amber-500/40 dark:bg-gray-900/95 dark:text-amber-300">
                      <IconAlertTriangle className="mt-0.5 size-4 shrink-0" stroke={1.8} aria-hidden="true" />
                      <span className="min-w-0 break-words">{`Enlarged ${upscaleFactor.toFixed(2)}×; may look softer.`}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Fixed px gutters below sm prevent 200% root text from doubling padding and crushing the canvas. */}
            <div className="shrink-0 border-t border-gray-200/80 bg-white px-[12px] pt-[12px] pb-[max(12px,env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5 sm:pb-[max(0.875rem,env(safe-area-inset-bottom))] dark:border-gray-800 dark:bg-gray-900">
              <div className="flex flex-wrap items-center gap-[6px] sm:gap-1.5">
                <Toolbar
                  aria-label="Crop controls"
                  className="flex flex-wrap items-center gap-[6px] sm:gap-1.5"
                >
                  <ToolbarButton
                    focusableWhenDisabled={false}
                    disabled={isToolbarDisabled}
                    onClick={() => workspaceRef.current?.rotateBy(-90)}
                    aria-label="Rotate image left 90 degrees"
                    title="Rotate left 90°"
                    render={<Button type="button" variant="ghost" size="sm" />}
                  >
                    <IconRotate2 className="size-4" stroke={1.8} aria-hidden="true" />
                    <span className="hidden tabular-nums sm:inline">−90°</span>
                  </ToolbarButton>
                  <ToolbarButton
                    focusableWhenDisabled={false}
                    disabled={isToolbarDisabled}
                    onClick={() => workspaceRef.current?.rotateBy(90)}
                    aria-label="Rotate image right 90 degrees"
                    title="Rotate right 90°"
                    render={<Button type="button" variant="ghost" size="sm" />}
                  >
                    <IconRotateClockwise2 className="size-4" stroke={1.8} aria-hidden="true" />
                    <span className="hidden tabular-nums sm:inline">+90°</span>
                  </ToolbarButton>
                  <ToolbarButton
                    focusableWhenDisabled={false}
                    disabled={isToolbarDisabled}
                    onClick={() => workspaceRef.current?.fitCrop()}
                    render={<Button type="button" variant="ghost" size="sm" />}
                  >
                    <IconCrop className="size-4" stroke={1.8} aria-hidden="true" />
                    Fit
                  </ToolbarButton>
                  <ToolbarButton
                    focusableWhenDisabled={false}
                    disabled={isToolbarDisabled}
                    onClick={() => workspaceRef.current?.reset()}
                    aria-label="Reset"
                    title="Reset crop"
                    render={<Button type="button" variant="ghost" size="sm" />}
                  >
                    <IconRefresh className="size-4" stroke={1.8} aria-hidden="true" />
                    {/* Icon-only on narrow screens so the toolbar keeps two rows at 200% text. */}
                    <span className="hidden sm:inline">Reset</span>
                  </ToolbarButton>

                  <ToolbarButton
                    focusableWhenDisabled={false}
                    disabled={isToolbarDisabled}
                    aria-label="Extend frame past image"
                    title="Let the frame extend past the image"
                    render={(
                      <Toggle
                        variant="ghost"
                        size="sm"
                        pressed={allowOverflow}
                        onPressedChange={setAllowOverflow}
                      />
                    )}
                  >
                    <IconArrowsHorizontal className="size-4" stroke={1.8} aria-hidden="true" />
                    <span className="hidden sm:inline">Extend</span>
                  </ToolbarButton>
                  {allowOverflow
                    ? (
                        <ToolbarButton
                          focusableWhenDisabled={false}
                          disabled={isToolbarDisabled || isSamplingFill}
                          aria-label="Fill empty area with the image's edge colour"
                          title="Fill the empty area with the colour along the image edges"
                          render={(
                            <Toggle
                              variant="ghost"
                              size="sm"
                              pressed={isFillMatched}
                              onPressedChange={() => { void toggleMatchedFill() }}
                            />
                          )}
                        >
                          {/* The swatch badges the icon instead of sitting beside it, so the narrow toolbar keeps its width. */}
                          <span className="relative inline-flex">
                            <IconBucketDroplet className="size-4" stroke={1.8} aria-hidden="true" />
                            <span
                              aria-hidden="true"
                              className="absolute -right-1 -bottom-1 size-2 rounded-full border border-gray-400 dark:border-gray-500"
                              style={{ backgroundColor: fillColor }}
                            />
                          </span>
                          <span className="hidden sm:inline">Match edges</span>
                        </ToolbarButton>
                      )
                    : null}
                </Toolbar>

                <output
                  aria-label="Image rotation"
                  aria-live="polite"
                  className="px-1.5 text-caption font-medium tabular-nums text-gray-600 dark:text-gray-300"
                >
                  {`${Math.round(snapshot?.rotation ?? 0)}°`}
                </output>

                <div className="ml-auto flex flex-wrap items-center justify-end gap-[8px] sm:gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleCancel}
                    disabled={isProcessing}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSave}
                    disabled={!canSave}
                    className="sm:min-w-28"
                  >
                    {isProcessing ? 'Processing…' : 'Use image'}
                  </Button>
                </div>
              </div>
            </div>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  )
}

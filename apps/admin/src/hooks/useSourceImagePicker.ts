import { useCallback, useEffect, useRef, useState } from 'react'
import { isSupportedSourceImage, tryDirectPassthroughSourceImage } from '../lib/sourceImagePassthrough'

interface UseSourceImagePickerOptions {
  isActive?: boolean
}

interface InspectPickedFileHandlers {
  onError: (message: string | null) => void
  onPassthrough: (passthrough: File, source: File) => void
  onReadError?: () => void
}

export function useSourceImagePicker({ isActive = true }: UseSourceImagePickerOptions = {}) {
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null)
  const [isInspectingImage, setIsInspectingImage] = useState(false)
  const sourceImageInputRef = useRef<HTMLInputElement | null>(null)
  const pickSequenceRef = useRef(0)
  const isMountedRef = useRef(true)
  const isActiveRef = useRef(isActive)

  if (!isActive && (isInspectingImage || pendingCropFile !== null)) {
    setIsInspectingImage(false)
    setPendingCropFile(null)
  }

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    isActiveRef.current = isActive
    if (!isActive) {
      pickSequenceRef.current += 1
    }
  }, [isActive])

  const openFilePicker = useCallback(() => {
    sourceImageInputRef.current?.click()
  }, [])

  const inspectPickedFile = useCallback((
    file: File,
    { onError, onPassthrough, onReadError }: InspectPickedFileHandlers,
  ) => {
    if (!isActiveRef.current) {
      return false
    }

    if (!isSupportedSourceImage(file)) {
      pickSequenceRef.current += 1
      setIsInspectingImage(false)
      onError('Choose a valid JPG or PNG image.')
      return false
    }

    onError(null)
    const sequence = ++pickSequenceRef.current
    setIsInspectingImage(true)
    void tryDirectPassthroughSourceImage(file)
      .then((passthrough) => {
        if (!isMountedRef.current || !isActiveRef.current || sequence !== pickSequenceRef.current) {
          return
        }
        setIsInspectingImage(false)
        if (passthrough) {
          onPassthrough(passthrough, file)
          return
        }
        setPendingCropFile(file)
      })
      .catch(() => {
        if (!isMountedRef.current || !isActiveRef.current || sequence !== pickSequenceRef.current) {
          return
        }
        setIsInspectingImage(false)
        if (onReadError) {
          onReadError()
        }
        else if (sourceImageInputRef.current) {
          sourceImageInputRef.current.value = ''
        }
        onError('Could not read the selected image. Choose it again.')
      })
    return true
  }, [])

  return {
    inspectPickedFile,
    isInspectingImage,
    openFilePicker,
    pendingCropFile,
    setPendingCropFile,
    sourceImageInputRef,
  }
}

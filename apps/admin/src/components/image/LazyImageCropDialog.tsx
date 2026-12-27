import type { ComponentProps } from 'react'
import type { ImageCropDialog as ImageCropDialogComponent } from './ImageCropDialog'
import { createLazyComponentLoader, useLazyComponent } from '../../lib/lazyComponent'
import { FloatingNotice } from '../FloatingNotice'

type ImageCropDialogProps = ComponentProps<typeof ImageCropDialogComponent>

const imageCropDialogLoader = createLazyComponentLoader(() =>
  import('./ImageCropDialog').then(module => module.ImageCropDialog),
)

// Shows a notice (not a Dialog) while loading, so the form layout never shifts.
export function LazyImageCropDialog(props: ImageCropDialogProps) {
  const { error, isLoaded } = useLazyComponent(imageCropDialogLoader, true)

  if (error) {
    const message = error instanceof Error
      ? error.message
      : String(error)
    return (
      <FloatingNotice tone="error" onDismiss={props.onCancel}>
        {`Image editor failed to load (${message}). Dismiss and choose the image again.`}
      </FloatingNotice>
    )
  }

  const CropDialog = imageCropDialogLoader.cache.Component
  if (!isLoaded || !CropDialog) {
    return <FloatingNotice>Loading image editor…</FloatingNotice>
  }

  return <CropDialog {...props} />
}

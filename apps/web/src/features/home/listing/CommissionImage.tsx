import type { OptimizedImageDescriptor } from './listingContracts'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

const IMAGE_STYLE = { height: 'auto' } as const

export interface CommissionImageProps {
  readonly publicId: string
  readonly image: OptimizedImageDescriptor | null
  /** Copyright line shown by the independent `ImageCopyrightNotice` (`data-commission-alt`). */
  readonly copyrightText: string
  /** Descriptive alt text for screen readers (`<img alt>`). */
  readonly imageAlt: string
  readonly sourceImageNotFoundLabel: string
  readonly priority?: boolean
  readonly eager?: boolean
  /** True when the live DOM already carried `data-loaded` at hydration snapshot time or earlier in this session. */
  readonly initialLoaded?: boolean
  readonly onImageLoaded?: (publicId: string) => void
}

function CommissionImageBase({
  publicId,
  image,
  copyrightText,
  imageAlt,
  sourceImageNotFoundLabel,
  priority = false,
  eager = false,
  initialLoaded = false,
  onImageLoaded,
}: CommissionImageProps) {
  const [loaded, setLoaded] = useState<boolean>(() => priority || initialLoaded)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const markLoaded = useCallback(() => {
    if (!mountedRef.current)
      return
    onImageLoaded?.(publicId)
    setLoaded(true)
  }, [onImageLoaded, publicId])

  // Synchronously reveal already-complete images before paint on view switches (and catch any image
  // that finished loading between DOM snapshot and hydration commit) so cached images never re-fade.
  useIsomorphicLayoutEffect(() => {
    if (loaded || !image)
      return
    const img = imgRef.current
    if (img?.complete) {
      markLoaded()
    }
  }, [loaded, image, markLoaded])

  const handleLoad = useCallback(() => {
    if (loaded)
      return
    const img = imgRef.current
    if (img && typeof img.decode === 'function') {
      void img.decode().then(markLoaded, markLoaded)
      return
    }
    markLoaded()
  }, [loaded, markLoaded])

  const handleError = useCallback(() => {
    markLoaded()
  }, [markLoaded])

  if (!image) {
    return (
      <div
        data-commission-image="true"
        data-commission-alt={copyrightText}
        className="relative"
      >
        <div
          data-i18n="listing.sourceImageNotFound"
          className="flex aspect-1280/525 items-center justify-center bg-gray-100 text-caption text-gray-600 dark:bg-gray-800 dark:text-gray-300"
        >
          {sourceImageNotFoundLabel}
        </div>
      </div>
    )
  }

  const loading = priority || eager
    ? 'eager'
    : 'lazy'

  return (
    <div
      data-commission-image="true"
      data-commission-alt={copyrightText}
      data-loaded={loaded ? '' : undefined}
      className="relative overflow-hidden bg-gray-100 dark:bg-gray-800"
    >
      <img
        ref={imgRef}
        src={image.src}
        srcSet={image.srcSet || undefined}
        width={image.width}
        height={image.height}
        sizes={image.sizes}
        alt={imageAlt}
        className="pointer-events-none relative z-10 block w-full select-none"
        loading={loading}
        decoding={priority ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : undefined}
        style={IMAGE_STYLE}
        onLoad={handleLoad}
        onError={handleError}
      />
    </div>
  )
}

export const CommissionImage = memo(CommissionImageBase)

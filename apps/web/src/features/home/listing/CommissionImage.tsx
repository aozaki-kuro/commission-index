import type { CSSProperties } from 'react'
import type { OptimizedImageDescriptor } from './listingContracts'
import {
  encodeDeferredImageSrc,
  encodeDeferredImageSrcSet,
  isDarkFrostPalette,
  isImageActuallyLoaded,
} from '@features/home/commission/commissionImageKey'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

const IMAGE_STYLE = { height: 'auto' } as const

export interface CommissionImageProps {
  readonly publicId: string
  readonly image: OptimizedImageDescriptor | null
  /** Copyright line shown by the independent `ImageCopyrightNotice` (`data-commission-alt`). */
  readonly copyrightText: string
  /** Descriptive alt text for screen readers (`<img alt>`), revealed only after age confirmation. */
  readonly imageAlt: string
  /** Neutral alt text used while age confirmation is pending (zero content leakage). */
  readonly lockedPreviewAlt: string
  readonly ageConfirmed: boolean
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
  lockedPreviewAlt,
  ageConfirmed,
  sourceImageNotFoundLabel,
  priority = false,
  eager = false,
  initialLoaded = false,
  onImageLoaded,
}: CommissionImageProps) {
  // Initialize from `initialLoaded` only (never `priority` unconditionally): pre-confirmed visits
  // already receive `data-loaded=""` on `fetchpriority="high"` from `HomePage.astro` before paint,
  // while freshly unlocked unhydrated visits must wait for real `load`/`decode` so hydration never
  // mismatches and the frosted veil cross-fades cleanly without flashing an empty gray frame.
  const [loaded, setLoaded] = useState<boolean>(() => ageConfirmed && initialLoaded)
  if (!ageConfirmed && loaded) {
    setLoaded(false)
  }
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

  // Synchronously reveal already-complete images before paint on view switches / unlock.
  // Checks `isImageActuallyLoaded` because src-less `<img>` reports `complete === true` per HTML spec.
  useIsomorphicLayoutEffect(() => {
    if (!ageConfirmed || loaded || !image)
      return
    const img = imgRef.current
    if (img && isImageActuallyLoaded(img)) {
      markLoaded()
    }
  }, [
    ageConfirmed,
    loaded,
    image,
    markLoaded,
  ])

  const handleLoad = useCallback(() => {
    if (!ageConfirmed || loaded)
      return
    const img = imgRef.current
    if (!img || !(img.currentSrc || img.getAttribute('src')))
      return
    if (typeof img.decode === 'function') {
      void img.decode().then(markLoaded, markLoaded)
      return
    }
    markLoaded()
  }, [ageConfirmed, loaded, markLoaded])

  const handleError = useCallback(() => {
    if (!ageConfirmed)
      return
    markLoaded()
  }, [ageConfirmed, markLoaded])

  const encodedSrc = useMemo(
    () => (image
      ? encodeDeferredImageSrc(image.src)
      : ''),
    [image],
  )
  const encodedSrcSet = useMemo(
    () => (image?.srcSet
      ? encodeDeferredImageSrcSet(image.srcSet)
      : ''),
    [image],
  )

  const frameStyle = useMemo<CSSProperties | undefined>(() => {
    if (!image)
      return undefined
    return {
      aspectRatio: `${image.width} / ${image.height}`,
    }
  }, [image])

  const veilStyle = useMemo<CSSProperties | undefined>(() => {
    const palette = image?.frostPalette
    if (!palette)
      return undefined
    return {
      '--lq-a': palette[0],
      '--lq-b': palette[1],
      '--lq-c': palette[2],
      '--lq-d': palette[3],
    } as CSSProperties
  }, [image])

  const darkFrostTone = useMemo(
    () => isDarkFrostPalette(image?.frostPalette),
    [image],
  )

  if (!image) {
    return (
      <div
        data-commission-image="true"
        data-commission-alt={copyrightText}
        className="relative"
      >
        <div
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
      data-loaded={ageConfirmed && loaded
        ? ''
        : undefined}
      style={frameStyle}
      className="relative overflow-hidden bg-gray-100 dark:bg-gray-800"
    >
      <div
        data-commission-veil="true"
        data-frost-tone={darkFrostTone ? 'dark' : undefined}
        aria-hidden="true"
        style={veilStyle}
        className="commission-frost-veil"
      >
        <span className="commission-frost-badge">18+</span>
      </div>
      <img
        ref={imgRef}
        src={ageConfirmed ? image.src : undefined}
        srcSet={ageConfirmed
          ? (image.srcSet || undefined)
          : undefined}
        data-img-k={encodedSrc}
        data-img-s={encodedSrcSet || undefined}
        data-img-a={imageAlt}
        width={image.width}
        height={image.height}
        sizes={image.sizes}
        alt={ageConfirmed ? imageAlt : lockedPreviewAlt}
        className="pointer-events-none relative z-10 block w-full select-none"
        loading={loading}
        decoding="async"
        fetchPriority={priority ? 'high' : 'low'}
        style={IMAGE_STYLE}
        onLoad={handleLoad}
        onError={handleError}
      />
    </div>
  )
}

export const CommissionImage = memo(CommissionImageBase)

import type { CommissionRow } from '@commission-index/domain'
import { Skeleton } from '@commission-index/ui/skeleton'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { focusOutlineClass } from '../../lib/cn'
import {
  formatCommissionPublicId,
  getCommissionAccessibleLabel,
  getCommissionTitle,
} from '../../lib/commissionPresentation'
import {
  getCommissionSourceImageUrl,
  readPreviewImageVersion,
  subscribePreviewImageVersion,
} from '../../lib/sourceImagePreview'

const gridStyles = 'grid grid-cols-1 gap-3 @min-[16rem]/thumbnails:grid-cols-2 @min-[40rem]/thumbnails:grid-cols-3 @min-[62rem]/thumbnails:grid-cols-4 @min-[78rem]/thumbnails:grid-cols-5'

/** Source images are 1280×525; reserve the same box before/after load for stable lazy layout. */
const thumbnailImageWidth = 1280
const thumbnailImageHeight = 525
/** Only start fetching an image once its card is (nearly) on screen. */
const thumbnailViewportMargin = '200px'

interface CommissionThumbnailGridProps {
  commissions: CommissionRow[]
  selectedCommissionId: number | null
  onSelect: (commission: CommissionRow) => void
}

// One shared IntersectionObserver for all thumbnail cards (avoids creating O(N) observers on /edit).
let sharedNearViewportObserver: IntersectionObserver | null = null
const nearViewportCallbacks = new WeakMap<Element, () => void>()

function getNearViewportObserver() {
  if (typeof IntersectionObserver === 'undefined') {
    return null
  }
  sharedNearViewportObserver ??= new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) {
        continue
      }
      const callback = nearViewportCallbacks.get(entry.target)
      nearViewportCallbacks.delete(entry.target)
      observer.unobserve(entry.target)
      callback?.()
    }
  }, { rootMargin: thumbnailViewportMargin })
  return sharedNearViewportObserver
}

// Do not render an image or its src while far from the viewport.
// Environments without IntersectionObserver fall back to native lazy loading.
function useNearViewport<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [isNear, setIsNear] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (isNear) {
      return
    }
    const node = ref.current
    const observer = getNearViewportObserver()
    if (!node || !observer) {
      return
    }

    nearViewportCallbacks.set(node, () => setIsNear(true))
    observer.observe(node)
    return () => {
      nearViewportCallbacks.delete(node)
      observer.unobserve(node)
    }
  }, [isNear])

  return [ref, isNear] as const
}

function CommissionThumbnail({
  commissionId,
  alt,
  className = '',
  retryKey,
  sourceImageHash,
}: {
  commissionId: number
  alt: string
  className?: string
  /** A new value lets a failed placeholder try again; a healthy image is left alone. */
  retryKey?: unknown
  sourceImageHash?: string | null
}) {
  const [errorSrc, setErrorSrc] = useState<string | null>(null)
  const imageSrc = useMemo(() => getCommissionSourceImageUrl(commissionId, 0, sourceImageHash), [commissionId, sourceImageHash])
  const [cardRef, isNearViewport] = useNearViewport<HTMLDivElement>()

  const [imageVersion, setImageVersion] = useState(() => readPreviewImageVersion(commissionId, sourceImageHash))
  const [lastSourceImageHash, setLastSourceImageHash] = useState(() => sourceImageHash)
  if (lastSourceImageHash !== sourceImageHash) {
    setLastSourceImageHash(sourceImageHash)
    const resolvedVersion = readPreviewImageVersion(commissionId, sourceImageHash)
    if (resolvedVersion !== imageVersion) {
      setImageVersion(resolvedVersion)
    }
  }

  useEffect(() => subscribePreviewImageVersion(commissionId, (version) => {
    setErrorSrc(null)
    setImageVersion(version)
  }), [commissionId])

  const previewSrc = getCommissionSourceImageUrl(commissionId, imageVersion, sourceImageHash)

  // Retry the same URL once by remounting the image, then show the fallback.
  const [retriedSrc, setRetriedSrc] = useState<string | null>(null)
  const [lastRetryKey, setLastRetryKey] = useState(() => retryKey)
  if (!Object.is(lastRetryKey, retryKey)) {
    setLastRetryKey(() => retryKey)
    if (errorSrc !== null) {
      setErrorSrc(null)
      setRetriedSrc(null)
    }
  }
  const shouldRenderImage = isNearViewport && errorSrc !== imageSrc
  const handleImageError = () => {
    if (retriedSrc !== previewSrc) {
      setRetriedSrc(previewSrc)
      return
    }
    setErrorSrc(imageSrc)
  }

  return (
    <div
      ref={cardRef}
      className={`
        aspect-1280/525 w-full overflow-hidden bg-gray-50
        dark:bg-gray-900/30
        ${className}
      `}
    >
      {errorSrc === imageSrc
        ? (
            <div className="
              flex size-full items-center justify-center text-caption text-gray-500
              dark:text-gray-300
            "
            >
              No image
            </div>
          )
        : shouldRenderImage
          ? (
              <img
                key={retriedSrc === previewSrc
                  ? 'retry'
                  : 'initial'}
                src={previewSrc}
                alt={alt}
                loading="lazy"
                decoding="async"
                width={thumbnailImageWidth}
                height={thumbnailImageHeight}
                className="size-full object-contain"
                onError={handleImageError}
              />
            )
          : null}
    </div>
  )
}

const ThumbnailCard = memo(({
  commission,
  isSelected,
  onSelect,
}: {
  commission: CommissionRow
  isSelected: boolean
  onSelect: (commission: CommissionRow) => void
}) => {
  const displayLabel = getCommissionTitle(commission)
  const accessibleLabel = getCommissionAccessibleLabel(commission)
  // No automatic loop: a failed thumbnail retries only on user activation or when its row is refreshed.
  const [activationCount, setActivationCount] = useState(0)
  const retryKey = useMemo(() => ({ activationCount, commission }), [activationCount, commission])

  return (
    <button
      type="button"
      data-commission-id={commission.id}
      onClick={() => {
        setActivationCount(count => count + 1)
        onSelect(commission)
      }}
      aria-label={accessibleLabel}
      title={`Public ID: ${commission.publicId}`}
      className={`
        group min-w-0 overflow-hidden rounded-lg border text-left transition-colors
        ${focusOutlineClass}
        ${isSelected
      ? `
            border-blue-500 shadow-[0_0_0_1px_var(--color-blue-500)]
            dark:border-blue-400 dark:shadow-[0_0_0_1px_var(--color-blue-400)]
          `
      : `
            border-transparent
          `}
      `}
    >
      <CommissionThumbnail
        commissionId={commission.id}
        alt={`Source image for ${accessibleLabel}`}
        retryKey={retryKey}
        sourceImageHash={commission.sourceImageHash}
      />

      <div className={`
        px-3 py-2
        ${isSelected
      ? `
            bg-blue-50
            dark:bg-blue-950/30
          `
      : `
            bg-gray-100/70
            group-hover:bg-gray-200/70
            dark:bg-gray-800/60
            dark:group-hover:bg-gray-700/60
          `}
      `}
      >
        <p className={`
          truncate text-sm font-medium tabular-nums
          ${isSelected
      ? `
              text-blue-700
              dark:text-blue-300
            `
      : `
              text-gray-700
              dark:text-gray-200
            `}
        `}
        >
          {displayLabel}
        </p>
        <p className="
          flex items-center justify-between gap-2 overflow-hidden text-caption/4 tabular-nums text-gray-600
          dark:text-gray-400
        "
        >
          <span className="shrink-0 whitespace-nowrap">
            {commission.links.length}
            {' '}
            {commission.links.length === 1
              ? 'link'
              : 'links'}
          </span>
          <span className="min-w-0 truncate tabular-nums">
            #
            {formatCommissionPublicId(commission.publicId)}
          </span>
        </p>
      </div>
    </button>
  )
})

export const CommissionThumbnailGrid = memo(({
  commissions,
  selectedCommissionId,
  onSelect,
}: CommissionThumbnailGridProps) => {
  if (commissions.length === 0) {
    return (
      <p className="
        py-4 text-sm text-gray-500
        dark:text-gray-300
      "
      >
        No commissions recorded yet.
      </p>
    )
  }

  return (
    <div className={gridStyles}>
      {commissions.map(commission => (
        <ThumbnailCard
          key={commission.id}
          commission={commission}
          isSelected={selectedCommissionId === commission.id}
          onSelect={onSelect}
        />
      ))}
    </div>
  )
})

export function CommissionThumbnailGridSkeleton({ count }: { count: number }) {
  if (count === 0) {
    return <p className="py-4 text-sm text-gray-500 dark:text-gray-300">No commissions recorded yet.</p>
  }

  return (
    <div className={gridStyles}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="overflow-hidden rounded-lg border border-transparent bg-gray-100/70 dark:bg-gray-800/60">
          <Skeleton animated className="aspect-1280/525 w-full rounded-none" />
          <div className="px-3 py-2">
            <Skeleton animated className="h-5 w-3/4 rounded" />
            <Skeleton animated className="h-4 w-1/3 rounded" />
          </div>
        </div>
      ))}
    </div>
  )
}

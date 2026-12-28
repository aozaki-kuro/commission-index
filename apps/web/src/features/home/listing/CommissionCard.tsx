import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { CommissionDisplayModel } from './listingContracts'
import { memo, useMemo } from 'react'
import { CommissionAttribution } from './CommissionAttribution'
import { CommissionImage } from './CommissionImage'
import { deriveCommissionPresentation } from './listingContracts'

export interface CommissionCardProps {
  readonly entry: CommissionDisplayModel
  readonly sectionId: string
  readonly listingMessages: HomeLocaleMessages['listing']
  readonly lockedPreviewAlt: string
  readonly ageConfirmed: boolean
  readonly hidden?: boolean
  readonly priority?: boolean
  readonly eager?: boolean
  readonly initialLoaded?: boolean
  readonly onImageLoaded?: (publicId: string) => void
}

function CommissionCardBase({
  entry,
  sectionId,
  listingMessages,
  lockedPreviewAlt,
  ageConfirmed,
  hidden = false,
  priority = false,
  eager = false,
  initialLoaded = false,
  onImageLoaded,
}: CommissionCardProps) {
  const presentation = useMemo(
    () => deriveCommissionPresentation(entry, listingMessages),
    [entry, listingMessages],
  )

  const shouldRenderLegacyAnchor
    = Boolean(entry.legacyDateAnchorId) && entry.legacyDateAnchorId !== entry.elementId

  return (
    <>
      {shouldRenderLegacyAnchor && entry.legacyDateAnchorId
        ? (
            <span
              id={entry.legacyDateAnchorId}
              className={hidden ? 'sr-only hidden' : 'sr-only'}
              aria-hidden="true"
            />
          )
        : null}
      <div
        id={entry.elementId}
        className={hidden ? 'pt-6 hidden' : 'pt-6'}
        data-commission-entry="true"
        data-commission-public-id={entry.publicId}
        data-character-section-id={sectionId}
        data-commission-search-key={entry.searchKey}
        data-offscreen-cv={!priority && !eager
          ? 'true'
          : undefined}
      >
        <CommissionImage
          publicId={entry.publicId}
          image={entry.image}
          copyrightText={presentation.copyrightText}
          imageAlt={presentation.imageAlt}
          lockedPreviewAlt={lockedPreviewAlt}
          ageConfirmed={ageConfirmed}
          sourceImageNotFoundLabel={listingMessages.sourceImageNotFound}
          priority={priority}
          eager={eager}
          initialLoaded={initialLoaded}
          onImageLoaded={onImageLoaded}
        />
        <CommissionAttribution
          publicId={entry.publicId}
          partNumber={entry.partNumber}
          links={entry.links}
          presentation={presentation}
          listingMessages={listingMessages}
          ageConfirmed={ageConfirmed}
        />
      </div>
    </>
  )
}

export const CommissionCard = memo(CommissionCardBase)

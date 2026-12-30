import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { CommissionDisplayModel, ListingViewMode } from './listingContracts'
import { COMMISSION_LEAD_IMAGE_SIZES } from '@features/home/commission/commissionImageConstants'
import { memo, useMemo } from 'react'
import { CommissionAttribution } from './CommissionAttribution'
import { CommissionImage } from './CommissionImage'
import { deriveCommissionPresentation } from './listingContracts'

export interface CommissionCardProps {
  readonly entry: CommissionDisplayModel
  readonly sectionId: string
  readonly locale?: WebLocale
  readonly viewMode?: ListingViewMode
  readonly listingMessages: HomeLocaleMessages['listing']
  readonly lockedPreviewAlt: string
  readonly ageConfirmed: boolean
  readonly side?: 'left' | 'right'
  readonly showCharacterLink?: boolean
  readonly isLead?: boolean
  readonly hidden?: boolean
  readonly priority?: boolean
  readonly eager?: boolean
  readonly initialLoaded?: boolean
  readonly onImageLoaded?: (publicId: string) => void
}

function CommissionCardBase({
  entry,
  sectionId,
  locale = 'en',
  viewMode = 'character',
  listingMessages,
  lockedPreviewAlt,
  ageConfirmed,
  side = 'left',
  showCharacterLink = false,
  isLead = false,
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
  const isOffscreenCv = !priority && !eager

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
      <figure
        id={entry.elementId}
        className={hidden ? 'exhibit-plate hidden' : 'exhibit-plate'}
        data-commission-entry="true"
        data-commission-public-id={entry.publicId}
        data-character-section-id={sectionId}
        data-commission-search-key={entry.searchKey}
        data-side={side}
        data-cv={isOffscreenCv ? 'true' : undefined}
        data-offscreen-cv={isOffscreenCv ? 'true' : undefined}
      >
        <CommissionImage
          publicId={entry.publicId}
          image={entry.image}
          copyrightText={presentation.copyrightText}
          imageAlt={presentation.imageAlt}
          lockedPreviewAlt={lockedPreviewAlt}
          ageConfirmed={ageConfirmed}
          sourceImageNotFoundLabel={listingMessages.sourceImageNotFound}
          sizesOverride={priority || isLead
            ? COMMISSION_LEAD_IMAGE_SIZES
            : undefined}
          priority={priority}
          eager={eager}
          initialLoaded={initialLoaded}
          onImageLoaded={onImageLoaded}
        />
        <CommissionAttribution
          publicId={entry.publicId}
          locale={locale}
          viewMode={viewMode}
          characterName={entry.characterName}
          characterSectionId={entry.characterSectionId}
          showCharacterLink={showCharacterLink}
          description={entry.description}
          partNumber={entry.partNumber}
          links={entry.links}
          presentation={presentation}
          listingMessages={listingMessages}
          ageConfirmed={ageConfirmed}
        />
      </figure>
    </>
  )
}

export const CommissionCard = memo(CommissionCardBase)

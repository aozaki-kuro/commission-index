import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { WallLabelDateMode } from './CommissionAttribution'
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
  readonly dateMode?: WallLabelDateMode
  readonly listingMessages: HomeLocaleMessages['listing']
  readonly lockedPreviewAlt: string
  readonly ageConfirmed: boolean
  readonly side?: 'left' | 'right'
  readonly showCharacterLink?: boolean
  readonly isOpeningLead?: boolean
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
  dateMode,
  listingMessages,
  lockedPreviewAlt,
  ageConfirmed,
  side = 'left',
  showCharacterLink = false,
  isOpeningLead = false,
  hidden = false,
  priority = false,
  eager = false,
  initialLoaded = false,
  onImageLoaded,
}: CommissionCardProps) {
  const presentation = useMemo(
    () => deriveCommissionPresentation(entry, listingMessages, locale),
    [entry, listingMessages, locale],
  )
  const resolvedDateMode: WallLabelDateMode = dateMode ?? (
    isOpeningLead
      ? 'year'
      : (viewMode === 'timeline'
          ? 'month-day'
          : 'year')
  )

  const shouldRenderLegacyAnchor
    = !isOpeningLead
      && Boolean(entry.legacyDateAnchorId)
      && entry.legacyDateAnchorId !== entry.elementId
  // Opening lead slots sit above the fold (inactive slots are `display: none`) and must never
  // carry offscreen `content-visibility` or drift attributes across slot activation.
  const isOffscreenCv = !isOpeningLead && !priority && !eager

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
        id={isOpeningLead ? undefined : entry.elementId}
        className={hidden ? 'exhibit-plate hidden' : 'exhibit-plate'}
        data-opening-lead-plate={isOpeningLead ? 'true' : undefined}
        data-opening-lead-public-id={isOpeningLead ? entry.publicId : undefined}
        data-commission-entry={isOpeningLead ? undefined : 'true'}
        data-commission-public-id={isOpeningLead ? undefined : entry.publicId}
        data-character-section-id={isOpeningLead ? undefined : sectionId}
        data-commission-search-key={isOpeningLead ? undefined : entry.searchKey}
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
          sizesOverride={priority || isOpeningLead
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
          dateMode={resolvedDateMode}
          characterName={entry.characterName}
          characterNames={entry.characterNames}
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

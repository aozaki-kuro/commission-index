import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { CommissionDisplayModel, ListingSectionProjection } from './listingContracts'
import { memo } from 'react'
import { CommissionCard } from './CommissionCard'

export interface CommissionSectionProps {
  readonly section: ListingSectionProjection
  readonly commissionsById: ReadonlyMap<string, CommissionDisplayModel>
  readonly listingMessages: HomeLocaleMessages['listing']
  readonly lockedPreviewAlt: string
  readonly ageConfirmed: boolean
  readonly hidden?: boolean
  readonly hasActiveSearch: boolean
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly priorityPublicId: string | null
  readonly eagerPublicId: string | null
  readonly isImageInitiallyLoaded: (publicId: string) => boolean
  readonly onImageLoaded: (publicId: string) => void
}

const HASH_LINK_CLASS
  = 'ml-2 font-bold text-gray-500 no-underline opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:text-gray-400 dark:focus-visible:outline-gray-400'

function CommissionSectionBase({
  section,
  commissionsById,
  listingMessages,
  lockedPreviewAlt,
  ageConfirmed,
  hidden = false,
  hasActiveSearch,
  matchedPublicIds,
  priorityPublicId,
  eagerPublicId,
  isImageInitiallyLoaded,
  onImageLoaded,
}: CommissionSectionProps) {
  const cards = section.commissionPublicIds.map((publicId) => {
    const entry = commissionsById.get(publicId)
    if (!entry)
      return null

    const cardHidden = hasActiveSearch && matchedPublicIds !== null && !matchedPublicIds.has(publicId)

    return (
      <CommissionCard
        key={publicId}
        entry={entry}
        sectionId={section.sectionId}
        listingMessages={listingMessages}
        lockedPreviewAlt={lockedPreviewAlt}
        ageConfirmed={ageConfirmed}
        hidden={cardHidden}
        priority={priorityPublicId === publicId}
        eager={eagerPublicId === publicId}
        initialLoaded={isImageInitiallyLoaded(publicId)}
        onImageLoaded={onImageLoaded}
      />
    )
  })

  if (section.kind === 'timeline') {
    return (
      <section
        id={section.sectionId}
        data-character-section="true"
        data-total-commissions={section.totalCommissions}
        className={hidden ? 'pb-6 hidden' : 'pb-6'}
      >
        <div
          id={section.titleId}
          className="mb-2 pt-6 md:pt-8"
        >
          <h2 className="group relative">
            {section.displayName}
            <a href={section.sectionHash} className={HASH_LINK_CLASS}>
              #
            </a>
          </h2>
        </div>

        {cards}
      </section>
    )
  }

  return (
    <div
      id={section.sectionId}
      data-character-section="true"
      data-character-status={section.status}
      data-total-commissions={section.totalCommissions}
      className={hidden ? 'pb-10 hidden' : 'pb-10'}
    >
      <h2
        id={section.titleId}
        className="group relative mb-2 pt-6 md:pt-8"
      >
        {section.displayName}
        <a href={section.sectionHash} className={HASH_LINK_CLASS}>
          #
        </a>
      </h2>

      {section.commissionPublicIds.length === 0
        ? (
            <p className="my-4">
              {listingMessages.toBeAnnounced}
            </p>
          )
        : cards}
    </div>
  )
}

export const CommissionSection = memo(CommissionSectionBase)

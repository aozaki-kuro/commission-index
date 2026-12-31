import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { CommissionDisplayModel, ListingSectionProjection } from './listingContracts'
import { resolveCharacterDisplayName } from '@commission-index/domain'
import { memo, useMemo } from 'react'
import { CommissionCard } from './CommissionCard'

export interface CommissionSectionProps {
  readonly section: ListingSectionProjection
  readonly locale?: WebLocale
  readonly commissionsById: ReadonlyMap<string, CommissionDisplayModel>
  readonly listingMessages: HomeLocaleMessages['listing']
  readonly lockedPreviewAlt: string
  readonly ageConfirmed: boolean
  readonly hidden?: boolean
  readonly hasActiveSearch: boolean
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly priorityPublicId: string | null
  readonly eagerPublicId: string | null
  readonly startSide?: 'left' | 'right'
  readonly isImageInitiallyLoaded: (publicId: string) => boolean
  readonly onImageLoaded: (publicId: string) => void
}

function computeYearRange(
  publicIds: readonly string[],
  commissionsById: ReadonlyMap<string, CommissionDisplayModel>,
): string | null {
  let minYear: string | null = null
  let maxYear: string | null = null
  for (const publicId of publicIds) {
    const year = commissionsById.get(publicId)?.yearKey
    if (!year)
      continue
    if (minYear === null || year < minYear)
      minYear = year
    if (maxYear === null || year > maxYear)
      maxYear = year
  }
  if (!minYear || !maxYear)
    return null
  return minYear === maxYear
    ? minYear
    : `${minYear}–${maxYear}`
}

function CommissionSectionBase({
  section,
  locale = 'en',
  commissionsById,
  listingMessages,
  lockedPreviewAlt,
  ageConfirmed,
  hidden = false,
  hasActiveSearch,
  matchedPublicIds,
  priorityPublicId,
  eagerPublicId,
  startSide = 'left',
  isImageInitiallyLoaded,
  onImageLoaded,
}: CommissionSectionProps) {
  const yearRange = useMemo(
    () => {
      if (section.kind !== 'character' || hasActiveSearch)
        return null
      return computeYearRange(section.commissionPublicIds, commissionsById)
    },
    [
      section.kind,
      hasActiveSearch,
      section.commissionPublicIds,
      commissionsById,
    ],
  )

  const displayCount = useMemo(() => {
    if (!hasActiveSearch || matchedPublicIds === null)
      return section.totalCommissions
    let matched = 0
    for (const publicId of section.commissionPublicIds) {
      if (matchedPublicIds.has(publicId))
        matched += 1
    }
    return matched
  }, [
    hasActiveSearch,
    matchedPublicIds,
    section.commissionPublicIds,
    section.totalCommissions,
  ])

  const showCharacterLink = section.kind === 'timeline'
  const isCharacterSection = section.kind === 'character'
  const isTimelineSection = section.kind === 'timeline'
  const resolvedSectionName = isCharacterSection
    ? resolveCharacterDisplayName(
        section.characterNames ?? { name: section.displayName },
        locale,
      )
    : null
  const cardDateMode = hasActiveSearch
    ? 'full'
    : (isTimelineSection ? 'month-day' : 'year')

  let visiblePlateIndex = 0
  const cards = section.commissionPublicIds.map((publicId) => {
    const entry = commissionsById.get(publicId)
    if (!entry)
      return null

    const cardHidden = hasActiveSearch && matchedPublicIds !== null && !matchedPublicIds.has(publicId)
    const isEven = visiblePlateIndex % 2 === 0
    const side: 'left' | 'right' = startSide === 'right'
      ? (isEven ? 'right' : 'left')
      : (isEven ? 'left' : 'right')
    if (!cardHidden) {
      visiblePlateIndex += 1
    }

    return (
      <CommissionCard
        key={publicId}
        entry={entry}
        sectionId={section.sectionId}
        locale={locale}
        viewMode={section.kind}
        dateMode={cardDateMode}
        listingMessages={listingMessages}
        lockedPreviewAlt={lockedPreviewAlt}
        ageConfirmed={ageConfirmed}
        side={side}
        showCharacterLink={showCharacterLink}
        hidden={cardHidden}
        priority={priorityPublicId === publicId}
        eager={eagerPublicId === publicId}
        initialLoaded={isImageInitiallyLoaded(publicId)}
        onImageLoaded={onImageLoaded}
      />
    )
  })

  return (
    <section
      id={section.sectionId}
      data-character-section="true"
      data-character-status={isCharacterSection
        ? section.status
        : undefined}
      data-total-commissions={section.totalCommissions}
      className={hidden ? 'room-section hidden' : 'room-section'}
    >
      <div className="room-header">
        <h2
          id={section.titleId}
          className={isTimelineSection ? 'room-title num' : 'room-title'}
          lang={resolvedSectionName && locale !== 'en' && resolvedSectionName.lang === 'en'
            ? 'en'
            : undefined}
        >
          {resolvedSectionName
            ? resolvedSectionName.text
            : section.displayName}
        </h2>
        <div className="room-meta">
          <span>{displayCount}</span>
          {yearRange
            ? <span>{yearRange}</span>
            : null}
        </div>
      </div>

      {section.commissionPublicIds.length === 0
        ? (
            <p className="room-empty" style={{ paddingInline: '1.25rem', color: 'var(--mist)', fontSize: 'var(--text-sm)' }}>
              {listingMessages.toBeAnnounced}
            </p>
          )
        : (
            <div className="plates">
              {cards}
            </div>
          )}
    </section>
  )
}

function areSectionPropsEqual(
  prev: CommissionSectionProps,
  next: CommissionSectionProps,
): boolean {
  if (
    prev.section !== next.section
    || prev.locale !== next.locale
    || prev.commissionsById !== next.commissionsById
    || prev.listingMessages !== next.listingMessages
    || prev.lockedPreviewAlt !== next.lockedPreviewAlt
    || prev.ageConfirmed !== next.ageConfirmed
    || prev.hidden !== next.hidden
    || prev.priorityPublicId !== next.priorityPublicId
    || prev.eagerPublicId !== next.eagerPublicId
    || prev.startSide !== next.startSide
    || prev.isImageInitiallyLoaded !== next.isImageInitiallyLoaded
    || prev.onImageLoaded !== next.onImageLoaded
  ) {
    return false
  }
  // Hidden sections stay off-screen; skip re-reconciling cards when only `matchedPublicIds` changes.
  if (prev.hidden && next.hidden)
    return true
  return prev.hasActiveSearch === next.hasActiveSearch
    && prev.matchedPublicIds === next.matchedPublicIds
}

export const CommissionSection = memo(CommissionSectionBase, areSectionPropsEqual)

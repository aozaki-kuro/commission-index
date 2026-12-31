import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type {
  CharacterNames,
  CommissionDisplayLinks,
  CommissionPresentation,
  ListingViewMode,
} from './listingContracts'
import { resolveCharacterDisplayName } from '@commission-index/domain'
import { COMMISSION_LINK_TEXT_CLASS } from '@features/home/commission/linkDisplay'
import { memo } from 'react'
import { InterestButton } from './InterestButton'
import { buildCharacterSectionLinkHref } from './listingContracts'

export type WallLabelDateMode = 'year' | 'month-day' | 'full'

export interface CommissionAttributionProps {
  readonly publicId: string
  readonly locale?: WebLocale
  readonly viewMode?: ListingViewMode
  readonly dateMode?: WallLabelDateMode
  readonly characterName?: string
  readonly characterNames?: CharacterNames
  readonly characterSectionId?: string
  readonly showCharacterLink?: boolean
  readonly description?: string
  readonly partNumber: number | null
  readonly links: CommissionDisplayLinks
  readonly presentation: CommissionPresentation
  readonly listingMessages: HomeLocaleMessages['listing']
  readonly ageConfirmed?: boolean
}

function formatWallLabelDate(
  formattedDate: string,
  dateMode: WallLabelDateMode,
): string {
  if (!formattedDate)
    return ''
  if (dateMode === 'year')
    return formattedDate.slice(0, 4)
  if (dateMode === 'month-day')
    return formattedDate.slice(5, 10)
  return formattedDate
}

function LinkChevronIcon() {
  return (
    <svg
      className="label-link-arrow"
      viewBox="0 0 8 12"
      width="8"
      height="12"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2 2.75L5.25 6L2 9.25" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

function CommissionAttributionBase({
  publicId,
  locale = 'en',
  viewMode = 'character',
  dateMode = 'full',
  characterName,
  characterNames,
  characterSectionId,
  showCharacterLink = false,
  description,
  partNumber,
  links,
  presentation,
  listingMessages,
  ageConfirmed = true,
}: CommissionAttributionProps) {
  const trimmedDescription = description?.trim() ?? ''
  const characterHref = characterSectionId
    ? buildCharacterSectionLinkHref(locale, viewMode, characterSectionId)
    : ''
  const resolvedCharacterName = characterNames
    ? resolveCharacterDisplayName(characterNames, locale)
    : (characterName
        ? resolveCharacterDisplayName({ name: characterName }, locale)
        : null)
  const displayedDate = formatWallLabelDate(presentation.formattedDate, dateMode)
  const dateTitle = displayedDate && displayedDate !== presentation.formattedDate
    ? presentation.formattedDate
    : undefined
  const hasLabelLinks = Boolean(links.designLink)
    || links.mainLinks.length > 0
    || !links.hasPublishedLinks

  return (
    <figcaption className="wall-label">
      <div className="label-left">
        {showCharacterLink && resolvedCharacterName && characterHref
          ? (
              <a
                className="label-char"
                href={characterHref}
                lang={locale !== 'en' && resolvedCharacterName.lang === 'en'
                  ? 'en'
                  : undefined}
              >
                {resolvedCharacterName.text}
              </a>
            )
          : null}

        <span className="label-artist">
          {presentation.creatorLabel}
        </span>

        {trimmedDescription
          ? (
              <span className="label-work">
                {trimmedDescription}
              </span>
            )
          : null}

        {presentation.partLabel
          ? (
              <span
                className="label-work num"
                data-commission-part-label=""
                data-commission-part-number={partNumber ?? undefined}
              >
                {presentation.partLabel}
              </span>
            )
          : null}
      </div>

      {displayedDate
        ? (
            <a
              href={presentation.entryHash}
              title={dateTitle}
              aria-label={dateTitle}
              className="label-date num"
            >
              <time dateTime={presentation.isoDate}>{displayedDate}</time>
            </a>
          )
        : null}

      {hasLabelLinks
        ? (
            <div className="label-links">
              {links.designLink
                ? (
                    <a
                      href={ageConfirmed
                        ? links.designLink
                        : undefined}
                      data-locked-href={links.designLink}
                      aria-disabled={ageConfirmed ? undefined : 'true'}
                      tabIndex={ageConfirmed
                        ? undefined
                        : -1}
                      className={COMMISSION_LINK_TEXT_CLASS}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span>
                        {listingMessages.designLink}
                        <LinkChevronIcon />
                      </span>
                    </a>
                  )
                : null}

              {links.mainLinks.map(link => (
                <a
                  key={`${link.type}:${link.url}`}
                  href={ageConfirmed
                    ? link.url
                    : undefined}
                  data-locked-href={link.url}
                  aria-disabled={ageConfirmed ? undefined : 'true'}
                  tabIndex={ageConfirmed
                    ? undefined
                    : -1}
                  className={COMMISSION_LINK_TEXT_CLASS}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>
                    {link.type}
                    <LinkChevronIcon />
                  </span>
                </a>
              ))}

              {!links.hasPublishedLinks
                ? (
                    <InterestButton
                      publicId={publicId}
                      wantThisLabel={listingMessages.wantThis}
                      wantThisTitle={listingMessages.wantThisTitle}
                      wantThisRecordedLabel={listingMessages.wantThisRecorded}
                      wantThisRecordedTitle={listingMessages.wantThisRecordedTitle}
                    />
                  )
                : null}
            </div>
          )
        : null}
    </figcaption>
  )
}

export const CommissionAttribution = memo(CommissionAttributionBase)

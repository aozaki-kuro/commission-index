import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { CommissionDisplayLinks, CommissionPresentation, ListingViewMode } from './listingContracts'
import { COMMISSION_LINK_TEXT_CLASS } from '@features/home/commission/linkDisplay'
import { memo } from 'react'
import { InterestButton } from './InterestButton'
import { buildCharacterSectionLinkHref } from './listingContracts'

export interface CommissionAttributionProps {
  readonly publicId: string
  readonly locale?: WebLocale
  readonly viewMode?: ListingViewMode
  readonly characterName?: string
  readonly characterSectionId?: string
  readonly showCharacterLink?: boolean
  readonly description?: string
  readonly partNumber: number | null
  readonly links: CommissionDisplayLinks
  readonly presentation: CommissionPresentation
  readonly listingMessages: HomeLocaleMessages['listing']
  readonly ageConfirmed?: boolean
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
  characterName,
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

  return (
    <figcaption className="wall-label">
      <div className="label-left">
        {showCharacterLink && characterName && characterHref
          ? (
              <a className="label-char" href={characterHref}>
                {characterName}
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

      <div className="label-right">
        {presentation.formattedDate
          ? (
              <a
                href={presentation.entryHash}
                className="label-date num"
              >
                <time dateTime={presentation.isoDate}>{presentation.formattedDate}</time>
              </a>
            )
          : null}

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
    </figcaption>
  )
}

export const CommissionAttribution = memo(CommissionAttributionBase)

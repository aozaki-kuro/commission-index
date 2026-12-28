import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { CommissionDisplayLinks, CommissionPresentation } from './listingContracts'
import { COMMISSION_LINK_TEXT_CLASS } from '@features/home/commission/linkDisplay'
import { memo } from 'react'
import { InterestButton } from './InterestButton'

export interface CommissionAttributionProps {
  readonly publicId: string
  readonly partNumber: number | null
  readonly links: CommissionDisplayLinks
  readonly presentation: CommissionPresentation
  readonly listingMessages: HomeLocaleMessages['listing']
  readonly ageConfirmed?: boolean
  readonly className?: string
}

const BASE_ROOT_CLASS
  = 'flex w-full flex-wrap items-center gap-y-2 font-mono text-caption text-gray-800 md:text-sm dark:text-gray-300'

function CommissionAttributionBase({
  publicId,
  partNumber,
  links,
  presentation,
  listingMessages,
  ageConfirmed = true,
  className = 'mt-6 mb-2 md:mt-8 md:mb-4',
}: CommissionAttributionProps) {
  const rootClass = className
    ? `${BASE_ROOT_CLASS} ${className}`
    : BASE_ROOT_CLASS

  return (
    <div className={rootClass}>
      <div className="flex flex-wrap items-center">
        {presentation.formattedDate
          ? (
              <a
                href={presentation.entryHash}
                className="mr-6 no-underline select-none md:mr-10"
              >
                <time dateTime={presentation.isoDate}>{presentation.formattedDate}</time>
              </a>
            )
          : null}

        <span>
          {presentation.creatorLabel}
        </span>

        {presentation.partLabel
          ? (
              <>
                <span className="mx-2 select-none md:mx-4">|</span>
                <span
                  data-commission-part-label=""
                  data-commission-part-number={partNumber ?? undefined}
                >
                  {presentation.partLabel}
                </span>
              </>
            )
          : null}

        {presentation.quotedDescription
          ? (
              <>
                <span className="mx-2 select-none md:mx-4">|</span>
                <span>{presentation.quotedDescription}</span>
              </>
            )
          : null}
      </div>

      <div className="ml-auto flex grow justify-end gap-2 md:gap-3">
        {links.mainLinks.map(link => (
          <a
            key={`${link.type}:${link.url}`}
            href={ageConfirmed ? link.url : undefined}
            data-locked-href={link.url}
            aria-disabled={ageConfirmed ? undefined : 'true'}
            tabIndex={ageConfirmed
              ? undefined
              : -1}
            className={COMMISSION_LINK_TEXT_CLASS}
            target="_blank"
            rel="noopener noreferrer"
          >
            {link.type}
          </a>
        ))}
        {links.designLink
          ? (
              <a
                href={ageConfirmed ? links.designLink : undefined}
                data-locked-href={links.designLink}
                aria-disabled={ageConfirmed ? undefined : 'true'}
                tabIndex={ageConfirmed
                  ? undefined
                  : -1}
                className={COMMISSION_LINK_TEXT_CLASS}
                target="_blank"
                rel="noopener noreferrer"
              >
                {listingMessages.designLink}
              </a>
            )
          : null}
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
    </div>
  )
}

export const CommissionAttribution = memo(CommissionAttributionBase)

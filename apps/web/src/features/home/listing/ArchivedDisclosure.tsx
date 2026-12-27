import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { ReactNode } from 'react'
import { memo } from 'react'

export interface ArchivedDisclosureProps {
  readonly archivedVisible: boolean
  readonly showPlaceholder: boolean
  readonly showDivider: boolean
  readonly archivedCharacterCount: number
  readonly archivedCommissionCount: number
  readonly controls: HomeLocaleMessages['controls']
  readonly onShowArchived: () => void
  readonly children: ReactNode
}

function ArchivedDisclosureBase({
  archivedVisible,
  showPlaceholder,
  showDivider,
  archivedCharacterCount,
  archivedCommissionCount,
  controls,
  onShowArchived,
  children,
}: ArchivedDisclosureProps) {
  return (
    <>
      <div
        data-archived-sections-placeholder="true"
        className={showPlaceholder ? 'pb-8' : 'pb-8 hidden'}
      >
        <div className="mx-auto max-w-lg pt-12 text-center">
          <p
            data-i18n="controls.archivedCharactersCollapsedTitle"
            className="text-base/7 font-semibold text-gray-700 dark:text-gray-200"
          >
            {controls.archivedCharactersCollapsedTitle}
          </p>
          <p
            data-i18n="controls.collapsedArchivedSummary"
            data-i18n-chars={archivedCharacterCount}
            data-i18n-commissions={archivedCommissionCount}
            className="mx-auto mt-2 max-w-md text-sm/6 text-gray-500 dark:text-gray-400"
          >
            {controls.formatCollapsedArchivedSummary(
              archivedCharacterCount,
              archivedCommissionCount,
            )}
          </p>
          <p
            data-i18n="controls.archivedCharactersCollapsedHint"
            className="mx-auto mt-1 max-w-md text-sm/6 text-gray-500 dark:text-gray-400"
          >
            {controls.archivedCharactersCollapsedHint}
          </p>

          <button
            type="button"
            data-load-archived-characters="true"
            onClick={onShowArchived}
            className="group mt-5 inline-flex items-center gap-1.5 rounded-sm border-0 bg-transparent p-0 text-sm text-gray-600 transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:text-gray-300 dark:focus-visible:outline-gray-400"
          >
            <svg
              viewBox="0 0 24 24"
              className="size-4 text-gray-400 transition-transform duration-200 group-hover:translate-y-0.5 dark:text-gray-500"
              fill="none"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                d="m6 9 6 6 6-6"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span data-i18n="controls.loadArchivedCharacters">
              {controls.loadArchivedCharacters}
            </span>
          </button>
        </div>
      </div>
      <div
        data-archived-divider="true"
        className={showDivider ? 'pb-12' : 'hidden pb-12'}
      />
      <div
        data-archived-sections-container="true"
        className={archivedVisible ? '' : 'hidden'}
      >
        {children}
      </div>
    </>
  )
}

export const ArchivedDisclosure = memo(ArchivedDisclosureBase)

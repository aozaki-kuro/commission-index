import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { MouseEvent, ReactNode, SyntheticEvent } from 'react'
import { memo } from 'react'

export interface ArchivedDisclosureProps {
  readonly archivedVisible: boolean
  readonly showDisclosure: boolean
  readonly archivedCharacterCount: number
  readonly archivedCommissionCount: number
  readonly controls: HomeLocaleMessages['controls']
  readonly onToggleArchived: (nextVisible: boolean) => void
  readonly children: ReactNode
}

function ArchivedDisclosureBase({
  archivedVisible,
  showDisclosure,
  archivedCharacterCount,
  archivedCommissionCount,
  controls,
  onToggleArchived,
  children,
}: ArchivedDisclosureProps) {
  const handleSummaryClick = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault()
    onToggleArchived(!archivedVisible)
  }

  const handleToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.dataset.resettingPreHydration === 'true')
      return
    const nextOpen = event.currentTarget.open
    if (nextOpen !== archivedVisible) {
      onToggleArchived(nextOpen)
    }
  }

  return (
    <details
      id="archived-sec"
      data-archived-details="true"
      className={showDisclosure ? 'archived-sec' : 'archived-sec hidden'}
      open={archivedVisible}
      onToggle={handleToggle}
    >
      <summary
        data-load-archived-characters="true"
        onClick={handleSummaryClick}
      >
        <span>
          {controls.archivedCharacters}
          {' '}
          (
          {archivedCharacterCount}
          )
        </span>
        <span
          className="num"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--text-sm)',
          }}
        >
          <span>{archivedCommissionCount}</span>
          <span className="disclosure-cue" aria-hidden="true" />
        </span>
      </summary>
      <div
        data-archived-sections-container="true"
        className={archivedVisible ? '' : 'hidden'}
      >
        {children}
      </div>
    </details>
  )
}

export const ArchivedDisclosure = memo(ArchivedDisclosureBase)

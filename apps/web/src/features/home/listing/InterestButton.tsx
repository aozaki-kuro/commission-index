import type { MouseEvent } from 'react'
import { memo } from 'react'
import { useUnpublishedInterest } from './interestStore'

export interface InterestButtonProps {
  readonly publicId: string
  readonly wantThisLabel: string
  readonly wantThisTitle: string
  readonly wantThisRecordedLabel: string
  readonly wantThisRecordedTitle: string
}

function InterestButtonBase({
  publicId,
  wantThisLabel,
  wantThisTitle,
  wantThisRecordedLabel,
  wantThisRecordedTitle,
}: InterestButtonProps) {
  const { recorded, record } = useUnpublishedInterest(publicId)

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    record()
  }

  return (
    <button
      type="button"
      disabled={recorded}
      aria-pressed={recorded ? 'true' : 'false'}
      className="want-link"
      title={recorded ? wantThisRecordedTitle : wantThisTitle}
      data-commission-interest-key={publicId}
      data-commission-interest-recorded-label={wantThisRecordedLabel}
      data-commission-interest-recorded-title={wantThisRecordedTitle}
      onClick={handleClick}
    >
      <span data-commission-interest-label="">
        {recorded ? wantThisRecordedLabel : wantThisLabel}
      </span>
    </button>
  )
}

export const InterestButton = memo(InterestButtonBase)

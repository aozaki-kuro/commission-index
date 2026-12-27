import { COMMISSION_LINK_TEXT_CLASS } from '@features/home/commission/linkDisplay'
import { memo } from 'react'
import { useUnpublishedInterest } from './interestStore'

export interface InterestButtonProps {
  readonly publicId: string
  readonly wantThisLabel: string
  readonly wantThisTitle: string
  readonly wantThisRecordedLabel: string
  readonly wantThisRecordedTitle: string
}

const BUTTON_CLASS_NAME
  = `${COMMISSION_LINK_TEXT_CLASS} inline-flex appearance-none items-center gap-2 border-0 bg-transparent p-0 disabled:cursor-default disabled:no-underline`

function InterestButtonBase({
  publicId,
  wantThisLabel,
  wantThisTitle,
  wantThisRecordedLabel,
  wantThisRecordedTitle,
}: InterestButtonProps) {
  const { recorded, record } = useUnpublishedInterest(publicId)

  return (
    <button
      type="button"
      disabled={recorded}
      aria-pressed={recorded ? 'true' : 'false'}
      data-link-style={recorded ? undefined : 'true'}
      className={BUTTON_CLASS_NAME}
      title={recorded ? wantThisRecordedTitle : wantThisTitle}
      data-commission-interest-key={publicId}
      data-commission-interest-recorded-label={wantThisRecordedLabel}
      data-commission-interest-recorded-title={wantThisRecordedTitle}
      onClick={record}
    >
      <svg
        data-commission-interest-icon="default"
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={recorded ? 'size-4 shrink-0 hidden' : 'size-4 shrink-0'}
      >
        <path d="M0 0h24v24H0z" fill="none" stroke="none" />
        <path d="M12 20l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.96 6.053" />
        <path d="M16 19h6" />
        <path d="M19 16v6" />
      </svg>
      <svg
        data-commission-interest-icon="recorded"
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={recorded ? 'size-4 shrink-0' : 'hidden size-4 shrink-0'}
      >
        <path d="M0 0h24v24H0z" fill="none" stroke="none" />
        <path d="M19.5 12.572l-3 2.928m-5.5 3.5a8916.99 8916.99 0 0 0 -6.5 -6.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572" />
        <path d="M15 19l2 2l4 -4" />
      </svg>
      <span data-commission-interest-label="">
        {recorded ? wantThisRecordedLabel : wantThisLabel}
      </span>
    </button>
  )
}

export const InterestButton = memo(InterestButtonBase)

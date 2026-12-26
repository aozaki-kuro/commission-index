import type { DuplicateCommissionHint } from '../../lib/duplicateCommissionHints'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@commission-index/ui/collapsible'
import { useState } from 'react'
import { FloatingNotice } from '../FloatingNotice'

interface DuplicateCommissionNoticeProps {
  hints: DuplicateCommissionHint[]
}

function DuplicateDetails({ hints }: DuplicateCommissionNoticeProps) {
  return (
    <ol className="max-h-[min(50dvh,24rem)] divide-y divide-amber-200/70 overflow-y-auto px-3 py-2 dark:divide-amber-300/20">
      {hints.map(hint => (
        <li
          key={hint.commissionId}
          className="py-2 first:pt-0 last:pb-0"
        >
          <div className="flex min-w-0 items-center justify-between gap-3">
            <span
              className="min-w-0 truncate text-xs tabular-nums text-gray-800 dark:text-gray-100"
              title={`Public ID: ${hint.publicId}`}
              aria-label={`${hint.displayLabel} · Public ID ${hint.publicId}`}
            >
              {hint.displayLabel}
            </span>
            <span className="shrink-0 text-2xs text-gray-500 dark:text-gray-300">
              {hint.characterName}
            </span>
          </div>
          <p className="mt-1 break-words text-2xs text-amber-900/80 dark:text-amber-100/80">
            {hint.reasons.join(' · ')}
          </p>
        </li>
      ))}
    </ol>
  )
}

export function DuplicateCommissionNotice({ hints }: DuplicateCommissionNoticeProps) {
  const signature = hints.map(hint => `${hint.commissionId}:${hint.reasons.join('|')}`).join(';')
  const [dismissedSignature, setDismissedSignature] = useState('')
  if (hints.length === 0 || signature === dismissedSignature) {
    return null
  }

  return (
    <FloatingNotice tone="warning" onDismiss={() => setDismissedSignature(signature)}>
      <Collapsible>
        <CollapsibleTrigger className="cursor-pointer rounded-sm text-left tabular-nums font-medium pointer-coarse:min-h-11">
          {`${hints.length} possible duplicate ${hints.length === 1
            ? 'entry'
            : 'entries'}`}
          <span className="ml-2 text-xs underline underline-offset-2">Review</span>
        </CollapsibleTrigger>
        <CollapsiblePanel keepMounted>
          <p className="mt-2 text-xs text-inherit">Compare these records before saving.</p>
          <DuplicateDetails hints={hints} />
        </CollapsiblePanel>
      </Collapsible>
    </FloatingNotice>
  )
}

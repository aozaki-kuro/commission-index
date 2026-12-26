import type { RefObject } from 'react'
import { ConfirmAlertDialog } from './ConfirmAlertDialog'

interface CharacterDeleteDialogProps {
  characterName: string
  commissionCount: number
  fallbackReturnFocusRef?: RefObject<HTMLElement | null>
  returnFocusRef: RefObject<HTMLElement | null>
  isDeletePending: boolean
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
}

export function CharacterDeleteDialog({
  characterName,
  commissionCount,
  fallbackReturnFocusRef,
  returnFocusRef,
  isDeletePending,
  isOpen,
  onClose,
  onConfirm,
}: CharacterDeleteDialogProps) {
  return (
    <ConfirmAlertDialog
      open={isOpen}
      title="Delete character?"
      description="This will remove the character and all associated commissions. This action cannot be undone."
      detail={(
        <p className="text-sm text-gray-700 [overflow-wrap:anywhere] dark:text-gray-200">
          <span className="font-semibold [overflow-wrap:anywhere]">{characterName}</span>
          {' '}
          has
          {' '}
          <span className="tabular-nums">{commissionCount}</span>
          {' '}
          entr
          {commissionCount === 1
            ? 'y'
            : 'ies'}
          .
        </p>
      )}
      confirmLabel="Delete"
      pending={isDeletePending}
      returnFocusRef={returnFocusRef}
      fallbackReturnFocusRef={fallbackReturnFocusRef}
      onCancel={onClose}
      onConfirm={onConfirm}
    />
  )
}

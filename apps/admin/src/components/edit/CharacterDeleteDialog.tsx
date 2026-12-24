import type { RefObject } from 'react'
import { ConfirmAlertDialog } from '../ui/dialog'

interface CharacterDeleteDialogProps {
  characterName: string
  commissionCount: number
  returnFocusRef: RefObject<HTMLElement | null>
  isDeletePending: boolean
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
}

export function CharacterDeleteDialog({
  characterName,
  commissionCount,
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
        <p className="text-sm text-gray-700 dark:text-gray-200">
          <span className="font-semibold">{characterName}</span>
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
      onCancel={onClose}
      onConfirm={onConfirm}
    />
  )
}

import type {
  AdminCommissionSearchRow,
  CharacterRow,
  CommissionRow,
} from '@commission-index/domain'
import type { RefObject } from 'react'
import type { DiscardGuard } from './CommissionSheetDrawer'
import { useRef, useState } from 'react'
import {
  formatCommissionPublicId,
  getCommissionAccessibleLabel,
  getCommissionTitle,
} from '../../lib/commissionPresentation'
import { CommissionEditForm } from './CommissionEditForm'
import { CommissionSheetDrawer } from './CommissionSheetDrawer'

interface CommissionEditDrawerProps {
  characters: CharacterRow[]
  commission: CommissionRow | null
  commissionSearchRows: AdminCommissionSearchRow[]
  /** Lets the owner route other draft-discarding actions (switching records) through the same confirmation. */
  discardGuardRef?: RefObject<DiscardGuard | null>
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
  onDelete: () => void
  onOpeningPlateChange?: (commissionIds: number[]) => void
  onSaveSuccess: (updated: CommissionRow) => void
  open: boolean
  openingPlateCommissionIds?: readonly number[]
}

const emptyOpeningPlateIds: readonly number[] = []

export function CommissionEditDrawer({
  characters,
  commission,
  commissionSearchRows,
  discardGuardRef,
  onClose,
  onCloseAutoFocus,
  onDelete,
  onOpeningPlateChange,
  onSaveSuccess,
  open,
  openingPlateCommissionIds = emptyOpeningPlateIds,
}: CommissionEditDrawerProps) {
  // 关闭动画期间保留上一次的 commission 数据，防止内容塌缩；每次重新打开递增 openSession 避免 150ms 内重开复用已丢弃草稿
  const [openSession, setOpenSession] = useState(() => (open ? 1 : 0))
  const [previousOpen, setPreviousOpen] = useState(open)
  if (open !== previousOpen) {
    setPreviousOpen(open)
    if (open) {
      setOpenSession(openSession + 1)
    }
  }
  const lastCommissionRef = useRef<CommissionRow | null>(null)
  if (commission) {
    lastCommissionRef.current = commission
  }
  const displayCommission = commission ?? lastCommissionRef.current

  return (
    <CommissionSheetDrawer
      open={open}
      discardDescription="Your edits to this commission have not been saved."
      discardGuardRef={discardGuardRef}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      titleAriaLabel={displayCommission
        ? getCommissionAccessibleLabel(displayCommission)
        : undefined}
      titleAttr={displayCommission?.publicId}
      title={(
        <>
          <span className="block truncate text-base font-semibold text-gray-950 dark:text-gray-100">
            {displayCommission
              ? getCommissionTitle(displayCommission)
              : ''}
          </span>
          <span className="mt-1 flex min-w-0 items-baseline justify-between gap-3 text-sm font-normal text-gray-500 dark:text-gray-400">
            <span className="truncate">{displayCommission?.characterName ?? ''}</span>
            {displayCommission && (
              <span
                data-commission-public-id={displayCommission.publicId}
                title={`Public UUID ${displayCommission.publicId}`}
                aria-label={`Public UUID ${displayCommission.publicId}`}
                className="shrink-0 text-caption tabular-nums"
              >
                #
                {formatCommissionPublicId(displayCommission.publicId)}
              </span>
            )}
          </span>
        </>
      )}
    >
      {({ onDirtyChange, onRequestClose }) => displayCommission && (
        <CommissionEditForm
          key={`${displayCommission.id}:${openSession}`}
          characters={characters}
          commission={displayCommission}
          commissionSearchRows={commissionSearchRows}
          isActive={open}
          onCancel={onRequestClose}
          onDelete={onDelete}
          onDirtyChange={onDirtyChange}
          onOpeningPlateChange={onOpeningPlateChange}
          onSaveSuccess={onSaveSuccess}
          openingPlateCommissionIds={openingPlateCommissionIds}
        />
      )}
    </CommissionSheetDrawer>
  )
}

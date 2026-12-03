import type {
  AdminCommissionSearchRow,
  CharacterRow,
  CreatorAliasRow,
} from '@commission-index/domain'
import type { RefObject } from 'react'
import type { DiscardGuard } from '../edit/CommissionSheetDrawer'
import { useRef } from 'react'
import { CommissionSheetDrawer } from '../edit/CommissionSheetDrawer'
import { AddCommissionForm } from './AddCommissionForm'

interface CommissionCreateDrawerProps {
  bootstrapState: 'loading' | 'ready' | 'unavailable'
  characters: CharacterRow[]
  commissionSearchRows: AdminCommissionSearchRow[]
  creatorAliases: CreatorAliasRow[]
  discardGuardRef?: RefObject<DiscardGuard | null>
  initialCharacterId: number | null
  onClose: () => void
  onCreated: (characterId: number, sessionId: number) => void
  open: boolean
  sessionId: number
}

export function CommissionCreateDrawer({
  bootstrapState,
  characters,
  commissionSearchRows,
  creatorAliases,
  discardGuardRef,
  initialCharacterId,
  onClose,
  onCreated,
  open,
  sessionId,
}: CommissionCreateDrawerProps) {
  // 关闭动画期间保留当前创建会话，避免退场时内容塌缩；每次新打开会话通过 sessionId 隔离状态。
  const lastSessionRef = useRef<{ initialCharacterId: number | null, sessionId: number } | null>(null)
  if (open) {
    lastSessionRef.current = { initialCharacterId, sessionId }
  }
  const activeSession = open
    ? { initialCharacterId, sessionId }
    : lastSessionRef.current

  return (
    <CommissionSheetDrawer
      open={open}
      discardDescription="Your draft for this new commission has not been saved."
      discardGuardRef={discardGuardRef}
      onClose={onClose}
      title={(
        <span className="block truncate text-base font-semibold text-gray-900 dark:text-gray-100">
          New commission
        </span>
      )}
    >
      {({ onDirtyChange, onRequestClose }) => activeSession && (
        <AddCommissionForm
          key={activeSession.sessionId}
          characters={characters}
          commissionSearchRows={commissionSearchRows}
          creatorAliases={creatorAliases}
          bootstrapState={bootstrapState}
          initialCharacterId={activeSession.initialCharacterId}
          isActive={open}
          onCancel={onRequestClose}
          onDirtyChange={onDirtyChange}
          onCreated={characterId => onCreated(characterId, activeSession.sessionId)}
        />
      )}
    </CommissionSheetDrawer>
  )
}

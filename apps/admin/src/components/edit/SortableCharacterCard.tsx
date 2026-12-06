import type {
  CharacterRow,
  CommissionRow,
} from '@commission-index/domain'
import type { DragHandleProps } from '../../hooks/useNativeDragReorder'
import { IconArchiveFilled, IconArrowDown, IconArrowUp, IconChevronRight, IconDeviceFloppy, IconGripHorizontal, IconPencil, IconPlus, IconTrash, IconX } from '@tabler/icons-react'
import { buttonStyles, formControlStyles } from '../../app/ui'
import { ActionMenuPopover } from '../ui/action-menu'
import { CommissionThumbnailGrid, CommissionThumbnailGridSkeleton } from './CommissionThumbnailGrid'

const inlineEditStyles = `${formControlStyles} min-w-0 font-medium`

const characterHeaderStyles = 'grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-1 px-2 py-2 @min-[16rem]/thumbnails:flex sm:gap-2 sm:px-3'
const characterIdentityStyles = 'col-span-2 flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3'

export function CharacterCardSkeleton() {
  return (
    <div data-character-skeleton="true" className="@container/thumbnails rounded-xl border border-gray-200 bg-gray-100 motion-safe:animate-pulse dark:border-gray-800 dark:bg-gray-900/50">
      <div className={characterHeaderStyles}>
        <span className="hidden size-11 shrink-0 sm:block" />
        <div className={characterIdentityStyles}>
          <span className="min-h-11 w-full min-w-0 flex-1" />
        </div>
        <span className="h-4 w-5 shrink-0" />
        <div className="flex shrink-0 gap-0.5">
          <span className="size-11" />
          <span className="size-11" />
        </div>
      </div>
    </div>
  )
}

interface SortableCharacterCardProps {
  character: CharacterRow
  commissionList: CommissionRow[]
  dragHandleProps: DragHandleProps
  editingValue: string
  isActive: boolean
  isCommissionsLoaded: boolean
  isCommissionsLoading: boolean
  commissionLoadError?: string | null
  isDeleting: boolean
  isDragging: boolean
  isEditing: boolean
  isReorderMode?: boolean
  isOpen: boolean
  onAddCommission: () => void
  onCancelEdit: () => void
  onMoveDown?: () => void
  onMoveUp?: () => void
  onRenameChange: (value: string) => void
  onRequestDelete: (returnFocusElement?: HTMLElement | null) => void
  onRetryLoad?: () => void
  onSelectCommission: (commission: CommissionRow) => void
  onStartEdit: () => void
  onSubmitRename: () => void
  onToggle: () => void
  selectedCommissionId: number | null
}

export function SortableCharacterCard({
  character,
  commissionList,
  dragHandleProps,
  editingValue,
  isActive,
  isCommissionsLoaded,
  isCommissionsLoading,
  commissionLoadError = null,
  isDeleting,
  isDragging,
  isEditing,
  isOpen,
  isReorderMode = false,
  onAddCommission,
  onCancelEdit,
  onMoveDown,
  onMoveUp,
  onRenameChange,
  onRequestDelete,
  onRetryLoad,
  onSelectCommission,
  onStartEdit,
  onSubmitRename,
  onToggle,
  selectedCommissionId,
}: SortableCharacterCardProps) {
  const totalCommissions = character.commissionCount
  const sectionId = `admin-character-${character.id}`
  const panelId = `${sectionId}-panel`
  const statusId = `${sectionId}-status`
  const statusLabel = isActive ? 'Active' : 'Archived'

  return (
    <div
      id={sectionId}
      data-character-id={character.id}
      data-character-section="true"
      data-character-status={isActive ? 'active' : 'archived'}
      data-total-commissions={totalCommissions}
      className={isDragging ? 'opacity-55' : ''}
    >
      <div className="
        @container/thumbnails admin-surface overflow-hidden rounded-xl border border-gray-200
        dark:border-gray-800
      "
      >
        <div className={characterHeaderStyles}>
          {/* 桌面端拖拽手柄 — 移动端始终隐藏 */}
          <button
            type="button"
            {...dragHandleProps}
            disabled={isDeleting}
            onClick={event => event.stopPropagation()}
            aria-label={`Drag ${character.name}`}
            className={`${buttonStyles.icon} size-11 enabled:cursor-grab enabled:active:cursor-grabbing max-sm:hidden`}
          >
            <IconGripHorizontal className="size-5" stroke={1.8} aria-hidden="true" />
          </button>

          {/* 输入框和展开按钮互斥，避免交互控件嵌套。 */}
          <div className={characterIdentityStyles}>
            {isEditing
              ? (
                  <div className="w-full min-w-0 flex-1">
                    <input
                      type="text"
                      aria-label={`Name for ${character.name}`}
                      aria-describedby={statusId}
                      autoFocus
                      value={editingValue}
                      disabled={isDeleting}
                      onChange={event => onRenameChange(event.target.value)}
                      onBlur={(event) => {
                        if (!event.relatedTarget?.hasAttribute('data-rename-action'))
                          onSubmitRename()
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          onSubmitRename()
                        }
                        if (event.key === 'Escape') {
                          event.preventDefault()
                          onCancelEdit()
                        }
                      }}
                      className={inlineEditStyles}
                    />
                  </div>
                )
              : (
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    aria-describedby={statusId}
                    onClick={onToggle}
                    className="
              flex min-h-11 w-full min-w-0 flex-1 items-center gap-2 rounded-md text-left
              hover:bg-gray-50
              focus-visible:outline-2 focus-visible:outline-offset-2
              dark:hover:bg-gray-800/50
            "
                  >
                    <IconChevronRight aria-hidden="true" stroke={1.8} className={`size-4 shrink-0 text-gray-500 motion-safe:transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                    {/* 只标记例外：Active 不加标记，Archived 名称降灰并在名称后加归档图标；
                        分界位置已区分两组，sr-only 的 statusId 文本提供完整语义 */}
                    <span className={`
                    min-w-0 truncate text-sm font-medium
                    ${isActive ? 'text-gray-800 dark:text-gray-100' : 'text-gray-500 dark:text-gray-400'}
                  `}
                    >
                      {character.name}
                    </span>
                    {!isActive && (
                      <IconArchiveFilled
                        data-character-status-icon="true"
                        role="img"
                        aria-label={statusLabel}
                        title={statusLabel}
                        className="size-4 shrink-0 text-gray-500 dark:text-gray-400"
                      />
                    )}
                  </button>
                )}
            <span
              id={statusId}
              data-character-status-label="true"
              className="sr-only"
            >
              {statusLabel}
            </span>
          </div>

          <span className="
            shrink-0 text-right text-caption tabular-nums font-normal text-gray-500
            dark:text-gray-300
          "
          >
            {totalCommissions}
            <span className="
              hidden
              sm:inline
            "
            >
              {' '}
              {totalCommissions === 1
                ? 'entry'
                : 'entries'}
            </span>
          </span>

          {/* 操作按钮 — 位置尺寸始终固定为两个槽位：常态 [ + ][ ⋯ ]，编辑/排序模式原地替换 */}
          <div className="flex shrink-0 items-center gap-0.5">
            {isReorderMode || isEditing
              ? (
                  <>
                    <button
                      type="button"
                      data-rename-action={isEditing ? 'save' : undefined}
                      data-move-direction={isReorderMode ? 'up' : undefined}
                      onPointerDown={(event) => {
                        if (isEditing)
                          event.preventDefault()
                      }}
                      onClick={(event) => {
                        event.stopPropagation()
                        if (isReorderMode) {
                          onMoveUp?.()
                        }
                        else {
                          onSubmitRename()
                        }
                      }}
                      disabled={isReorderMode
                        ? !onMoveUp
                        : isDeleting}
                      aria-label={isReorderMode
                        ? `Move ${character.name} up`
                        : `Save name for ${character.name}`}
                      className={`${buttonStyles.icon} size-11`}
                    >
                      {isReorderMode
                        ? <IconArrowUp className="size-4" stroke={1.8} aria-hidden="true" />
                        : <IconDeviceFloppy className="size-4" stroke={1.8} aria-hidden="true" />}
                    </button>

                    <button
                      type="button"
                      data-rename-action={isEditing ? 'cancel' : undefined}
                      data-move-direction={isReorderMode ? 'down' : undefined}
                      onPointerDown={(event) => {
                        if (isEditing)
                          event.preventDefault()
                      }}
                      onClick={(event) => {
                        event.stopPropagation()
                        if (isReorderMode) {
                          onMoveDown?.()
                        }
                        else {
                          onCancelEdit()
                        }
                      }}
                      disabled={isReorderMode
                        ? !onMoveDown
                        : isDeleting}
                      aria-label={isReorderMode
                        ? `Move ${character.name} down`
                        : `Cancel renaming ${character.name}`}
                      className={`${buttonStyles.icon} size-11`}
                    >
                      {isReorderMode
                        ? <IconArrowDown className="size-4" stroke={1.8} aria-hidden="true" />
                        : <IconX className="size-4" stroke={1.8} aria-hidden="true" />}
                    </button>
                  </>
                )
              : (
                  <>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onAddCommission()
                      }}
                      disabled={isDeleting}
                      aria-label={`Add entry for ${character.name}`}
                      title="Add entry"
                      className={`${buttonStyles.icon} size-11`}
                    >
                      <IconPlus className="size-4" stroke={1.8} aria-hidden="true" />
                    </button>

                    <ActionMenuPopover
                      triggerAriaLabel={`More actions for ${character.name}`}
                      triggerDisabled={isDeleting}
                      menuLabel={`Actions for ${character.name}`}
                      menuMinWidthClass="min-w-40"
                      stopTriggerPropagation
                      items={[
                        {
                          label: 'Rename',
                          icon: <IconPencil className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />,
                          transfersFocus: true,
                          onSelect: () => onStartEdit(),
                        },
                        {
                          label: 'Delete',
                          tone: 'danger',
                          icon: <IconTrash className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />,
                          transfersFocus: true,
                          onSelect: trigger => onRequestDelete(trigger),
                        },
                      ]}
                    />
                  </>
                )}
          </div>
        </div>

        <div
          id={panelId}
          aria-busy={isCommissionsLoading}
          inert={!isOpen}
          className={`grid motion-safe:transition-[grid-template-rows] motion-safe:duration-200 motion-safe:ease-in-out ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
        >
          <div className="overflow-hidden">
            <div
              aria-hidden={!isOpen}
              className={`
                border-t border-gray-200 px-3
                sm:px-5
                dark:border-gray-800
                motion-safe:transition-[translate,opacity] motion-safe:duration-200 motion-safe:ease-out
                ${isOpen ? 'translate-y-0 opacity-100' : 'motion-safe:-translate-y-1 opacity-0'}
              `}
            >
              {/* 展开读取时保留完整网格几何。 */}
              {isOpen && commissionLoadError && !isCommissionsLoaded
                ? (
                    <div role="alert" className="flex min-h-24 flex-wrap items-center justify-between gap-3 py-4 text-sm text-red-600 dark:text-red-400">
                      <span className="min-w-0 break-words">
                        Could not load commissions:
                        {' '}
                        {commissionLoadError}
                      </span>
                      <button type="button" onClick={onRetryLoad} className="shrink-0 rounded-sm font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2">Try again</button>
                    </div>
                  )
                : null}
              {isOpen && !commissionLoadError && !isCommissionsLoaded
                ? (
                    <div className="py-4">
                      <CommissionThumbnailGridSkeleton count={totalCommissions} />
                    </div>
                  )
                : null}

              {/* 已加载内容在后台刷新时保持挂载；折叠时由网格跳过图片请求。 */}
              {isCommissionsLoaded
                ? (
                    <div className="py-4">
                      <CommissionThumbnailGrid
                        commissions={commissionList}
                        selectedCommissionId={selectedCommissionId}
                        onSelect={onSelectCommission}
                        isExpanded={isOpen}
                      />
                    </div>
                  )
                : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

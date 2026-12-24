import type { CharacterRow, CharacterStatus } from '@commission-index/domain'
import type { FormEvent, RefObject } from 'react'
import {
  IconArchiveFilled,
  IconArrowDown,
  IconArrowUp,
  IconDeviceFloppy,
  IconGripHorizontal,
  IconPencil,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { buttonStyles, formControlStyles } from '../../app/ui'
import { useCharacterManager } from '../../hooks/useCharacterManager'
import { arrayMove, useNativeDragReorder } from '../../hooks/useNativeDragReorder'
import { DropIndicator } from '../DropIndicator'
import { DialogNoticeSlot, FloatingNotice } from '../FloatingNotice'
import { ActionMenuPopover } from '../ui/action-menu'
import {
  Dialog,
  DialogClose,
  DialogCloseButton,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { CharacterDeleteDialog } from './CharacterDeleteDialog'
import { SortableDivider } from './SortableDivider'

const useSafeLayoutEffect = typeof window === 'undefined'
  ? useEffect
  : useLayoutEffect

type MoveDirection = 'down' | 'up'

const inlineEditStyles = `${formControlStyles} min-w-0 font-medium`

const statusOptions: Array<{ label: string, value: CharacterStatus }> = [
  { label: 'Active', value: 'active' },
  { label: 'Archived', value: 'archived' },
]

export interface CharacterManagerDialogProps {
  autoFocusCreate?: boolean
  characters: CharacterRow[]
  fallbackReturnFocusRef?: RefObject<HTMLElement | null>
  isDataStale?: boolean
  onDataChanged?: () => void
  onOpenChange: (open: boolean) => void
  onRetryRefresh?: () => void
  open: boolean
  returnFocusRef?: RefObject<HTMLElement | null>
}

export function CharacterManagerDialog({
  autoFocusCreate = false,
  characters,
  fallbackReturnFocusRef,
  isDataStale = false,
  onDataChanged,
  onOpenChange,
  onRetryRefresh,
  open,
  returnFocusRef,
}: CharacterManagerDialogProps) {
  const [newName, setNewName] = useState('')
  const [newStatus, setNewStatus] = useState<CharacterStatus>('active')
  const [lastMove, setLastMove] = useState<{ characterId: number, direction: MoveDirection } | null>(null)
  const [moveAnnouncement, setMoveAnnouncement] = useState('')
  const createNameInputRef = useRef<HTMLInputElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const deleteReturnFocusRef = useRef<HTMLElement | null>(null)
  const pendingRenameReturnFocusIdRef = useRef<number | null>(null)

  const {
    activeCount,
    archivedCount,
    cancelEditing,
    closeConfirmDialog,
    confirmingCharacter,
    createCharacter,
    dismissFeedback,
    editing,
    feedback,
    handleRenameChange,
    handleReorder,
    handleRequestDelete,
    hasPendingMutation,
    isCreatePending,
    isDeletePending,
    isRenamePending,
    list,
    orderedCharacters,
    performDeleteCharacter,
    startEditingName,
    submitRename,
  } = useCharacterManager({
    characters,
    isDataStale,
    isOpen: open,
    onDataChanged,
  })

  const isBusy = isCreatePending || isDeletePending || isRenamePending
  const isRowActionDisabled = isDeletePending || isDataStale
  const isCreateDisabled = isCreatePending || isDeletePending || isDataStale
  const isDismissLocked = () => isBusy || hasPendingMutation()
  const dividerIndex = list.findIndex(item => item.type === 'divider')

  const {
    containerProps: dragContainerProps,
    dragHandleProps,
    dragItemAttr,
    draggingIndex,
    dropIndicatorIndex,
  } = useNativeDragReorder({
    itemCount: list.length,
    onReorder: handleReorder,
    disabled: isRowActionDisabled,
    scrollContainerRef,
  })

  const moveCharacter = (
    fromIndex: number,
    toIndex: number,
    character: CharacterRow,
    direction: MoveDirection,
  ) => {
    const nextList = arrayMove(list, fromIndex, toIndex)
    const nextCharacters = nextList.filter(item => item.type === 'character')
    const position = nextCharacters.findIndex(item => item.data.id === character.id) + 1
    const nextDividerIndex = nextList.findIndex(item => item.type === 'divider')
    const crossedDivider = (fromIndex < dividerIndex) !== (toIndex < nextDividerIndex)
    const status = toIndex < nextDividerIndex
      ? 'active'
      : 'archived'
    handleReorder(fromIndex, toIndex)
    setLastMove({ characterId: character.id, direction })
    setMoveAnnouncement(`${character.name} moved to position ${position} of ${nextCharacters.length}${crossedDivider
      ? `, ${status}`
      : ''}`)
  }

  // React re-orders the moved row or disables the pressed boundary control; restore focus before paint.
  useSafeLayoutEffect(() => {
    if (!lastMove) {
      return
    }
    const row = document.getElementById(`admin-character-manage-${lastMove.characterId}`)
    const pressed = row?.querySelector<HTMLButtonElement>(`[data-move-direction="${lastMove.direction}"]`)
    const opposite = row?.querySelector<HTMLButtonElement>(`[data-move-direction="${lastMove.direction === 'up'
      ? 'down'
      : 'up'}"]`)
    const target = pressed && !pressed.disabled
      ? pressed
      : opposite
    target?.focus()
  }, [lastMove])

  // Restore focus to the row's action trigger when inline rename exits via in-row save/cancel/Escape,
  // unless focus already moved to another control outside that row.
  useSafeLayoutEffect(() => {
    if (editing !== null || !open || pendingRenameReturnFocusIdRef.current === null) {
      return
    }
    const characterId = pendingRenameReturnFocusIdRef.current
    pendingRenameReturnFocusIdRef.current = null
    const row = document.getElementById(`admin-character-manage-${characterId}`)
    const active = document.activeElement
    if (!active || active === document.body || active === document.documentElement || row?.contains(active)) {
      row?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.focus()
    }
  }, [editing, open])

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isDismissLocked()) {
      return
    }
    if (!nextOpen) {
      pendingRenameReturnFocusIdRef.current = null
      cancelEditing()
      dismissFeedback()
      setNewName('')
      setNewStatus('active')
      setLastMove(null)
      setMoveAnnouncement('')
    }
    onOpenChange(nextOpen)
  }

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = newName.trim()
    if (!trimmed || isCreateDisabled) {
      return
    }
    const created = await createCharacter(trimmed, newStatus)
    if (created) {
      setNewName('')
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          variant="sheet"
          aria-describedby={undefined}
          className="sm:max-w-xl"
          onOpenAutoFocus={autoFocusCreate
            ? (event) => {
                event.preventDefault()
                createNameInputRef.current?.focus()
              }
            : undefined}
          onCloseAutoFocus={(event) => {
            const target = returnFocusRef?.current?.isConnected
              ? returnFocusRef.current
              : fallbackReturnFocusRef?.current?.isConnected
                ? fallbackReturnFocusRef.current
                : null
            if (target) {
              event.preventDefault()
              target.focus()
            }
          }}
          onEscapeKeyDown={(event) => {
            if (isDismissLocked()) {
              event.preventDefault()
              return
            }
            if (editing) {
              event.preventDefault()
              pendingRenameReturnFocusIdRef.current = editing.id
              cancelEditing()
            }
          }}
          onPointerDownOutside={(event) => {
            if (isDismissLocked()) {
              event.preventDefault()
            }
          }}
          onInteractOutside={(event) => {
            if (isDismissLocked()) {
              event.preventDefault()
            }
          }}
        >
          <DialogHeader className="pt-[max(1rem,env(safe-area-inset-top))] sm:pt-4">
            <DialogTitle className="text-base font-semibold text-gray-900 dark:text-gray-100">
              Manage characters
            </DialogTitle>
            <DialogCloseButton disabled={isBusy} />
          </DialogHeader>

          <div
            ref={scrollContainerRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          >
            <div className="border-b border-gray-200 px-4 py-3.5 sm:px-5 dark:border-gray-800">
              <form
                onSubmit={event => void handleCreateSubmit(event)}
                className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_8.5rem_auto]"
              >
                <div className="min-w-0">
                  <label htmlFor="manage-character-name" className="sr-only">
                    New character name
                  </label>
                  <input
                    ref={createNameInputRef}
                    id="manage-character-name"
                    type="text"
                    name="name"
                    value={newName}
                    onChange={event => setNewName(event.target.value)}
                    placeholder="New character name"
                    disabled={isCreateDisabled}
                    required
                    className={`${formControlStyles} min-w-0`}
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="manage-character-status" className="sr-only">
                    New character status
                  </label>
                  <Select
                    value={newStatus}
                    onValueChange={value => setNewStatus(value as CharacterStatus)}
                    disabled={isCreateDisabled}
                    name="status"
                  >
                    <SelectTrigger id="manage-character-status" aria-label="New character status" className="min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {statusOptions.map(option => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <button
                  type="submit"
                  disabled={isCreateDisabled || !newName.trim()}
                  className={`${buttonStyles.primary} min-w-20 shrink-0`}
                >
                  {isCreatePending
                    ? 'Adding…'
                    : 'Add'}
                </button>
              </form>
            </div>

            <div>
              {/* Mounted before any move so the first announcement is read; sr-only keeps it out of layout. */}
              <p role="status" aria-live="polite" className="sr-only">{moveAnnouncement}</p>

              {orderedCharacters.length === 0
                ? (
                    <p className="px-5 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                      No characters yet. Add one above to get started.
                    </p>
                  )
                : (
                    <div
                      role="list"
                      aria-label="Characters"
                      className="@container/character-list divide-y divide-gray-200 dark:divide-gray-800"
                      {...dragContainerProps}
                    >
                      {list.map((item, index) => {
                        if (item.type === 'divider') {
                          return (
                            <div
                              key="divider"
                              aria-hidden="true"
                              className="relative px-4 sm:px-5"
                              {...dragItemAttr(index)}
                            >
                              {dropIndicatorIndex === index && (
                                <DropIndicator offsetClass={index === 0
                                  ? 'top-0.5'
                                  : '-top-px'}
                                />
                              )}
                              <SortableDivider archivedCount={archivedCount} />
                              {index === list.length - 1 && dropIndicatorIndex === list.length && (
                                <DropIndicator offsetClass="bottom-0.5" />
                              )}
                            </div>
                          )
                        }

                        const character = item.data
                        const isActive = dividerIndex === -1
                          ? true
                          : index < dividerIndex
                        const isEditing = editing?.id === character.id
                        const rowId = `admin-character-manage-${character.id}`
                        const statusId = `${rowId}-status`
                        const statusLabel = isActive
                          ? 'Active'
                          : 'Archived'

                        return (
                          <div
                            key={character.id}
                            id={rowId}
                            role="listitem"
                            aria-label={character.name}
                            aria-describedby={statusId}
                            data-character-manage-id={character.id}
                            data-character-status={isActive
                              ? 'active'
                              : 'archived'}
                            className={draggingIndex === index
                              ? 'relative opacity-55'
                              : 'relative'}
                            {...dragItemAttr(index)}
                          >
                            {dropIndicatorIndex === index && (
                              <DropIndicator offsetClass={index === 0
                                ? 'top-0.5'
                                : '-top-px'}
                              />
                            )}

                            <div className="flex flex-col gap-1 px-3 py-2 @min-[22rem]/character-list:flex-row @min-[22rem]/character-list:items-center @min-[22rem]/character-list:gap-2 sm:px-5">
                              <button
                                type="button"
                                {...dragHandleProps(index)}
                                disabled={isRowActionDisabled}
                                aria-label={`Drag ${character.name}`}
                                className={`${buttonStyles.icon} size-11 enabled:cursor-grab enabled:active:cursor-grabbing max-sm:hidden`}
                              >
                                <IconGripHorizontal className="size-4" stroke={1.8} aria-hidden="true" />
                              </button>

                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                {isEditing
                                  ? (
                                      <div className="w-full min-w-0 flex-1">
                                        <input
                                          type="text"
                                          aria-label={`Name for ${character.name}`}
                                          aria-describedby={statusId}
                                          autoFocus
                                          value={editing.value}
                                          disabled={isRowActionDisabled}
                                          onChange={event => handleRenameChange(event.target.value)}
                                          onBlur={(event) => {
                                            if (!event.relatedTarget?.hasAttribute('data-rename-action')) {
                                              pendingRenameReturnFocusIdRef.current = null
                                              submitRename()
                                            }
                                          }}
                                          onKeyDown={(event) => {
                                            if (event.key === 'Enter') {
                                              event.preventDefault()
                                              pendingRenameReturnFocusIdRef.current = character.id
                                              submitRename()
                                            }
                                            if (event.key === 'Escape') {
                                              event.preventDefault()
                                              event.stopPropagation()
                                              pendingRenameReturnFocusIdRef.current = character.id
                                              cancelEditing()
                                            }
                                          }}
                                          className={inlineEditStyles}
                                        />
                                      </div>
                                    )
                                  : (
                                      <div className="flex min-w-0 flex-1 items-center gap-2 py-1">
                                        <span
                                          className={isActive
                                            ? 'min-w-0 truncate text-sm font-medium text-gray-800 dark:text-gray-100'
                                            : 'min-w-0 truncate text-sm font-medium text-gray-500 dark:text-gray-400'}
                                        >
                                          {character.name}
                                        </span>
                                        {!isActive && (
                                          <IconArchiveFilled
                                            data-character-status-icon="true"
                                            role="img"
                                            aria-label={statusLabel}
                                            title={statusLabel}
                                            stroke={1.8}
                                            className="size-4 shrink-0 text-gray-500 dark:text-gray-400"
                                          />
                                        )}
                                      </div>
                                    )}
                                <span
                                  id={statusId}
                                  data-character-status-label="true"
                                  className="sr-only"
                                >
                                  {statusLabel}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-1 @min-[22rem]/character-list:contents">
                                <span className="shrink-0 text-right text-caption tabular-nums text-gray-500 dark:text-gray-400">
                                  {character.commissionCount}
                                </span>

                                <div className="flex shrink-0 items-center gap-0.5">
                                  {isEditing
                                    ? (
                                        <>
                                          <button
                                            type="button"
                                            data-rename-action="save"
                                            onPointerDown={event => event.preventDefault()}
                                            onClick={() => {
                                              pendingRenameReturnFocusIdRef.current = character.id
                                              submitRename()
                                            }}
                                            disabled={isRowActionDisabled}
                                            aria-label={`Save name for ${character.name}`}
                                            className={`${buttonStyles.icon} size-11`}
                                          >
                                            <IconDeviceFloppy className="size-4" stroke={1.8} aria-hidden="true" />
                                          </button>

                                          <button
                                            type="button"
                                            data-rename-action="cancel"
                                            onPointerDown={event => event.preventDefault()}
                                            onClick={() => {
                                              pendingRenameReturnFocusIdRef.current = character.id
                                              cancelEditing()
                                            }}
                                            disabled={isDeletePending}
                                            aria-label={`Cancel renaming ${character.name}`}
                                            className={`${buttonStyles.icon} size-11`}
                                          >
                                            <IconX className="size-4" stroke={1.8} aria-hidden="true" />
                                          </button>
                                        </>
                                      )
                                    : (
                                        <>
                                          <button
                                            type="button"
                                            data-move-direction="up"
                                            disabled={index === 0 || isRowActionDisabled}
                                            onClick={() => moveCharacter(index, index - 1, character, 'up')}
                                            aria-label={`Move ${character.name} up`}
                                            className={`${buttonStyles.icon} size-11`}
                                          >
                                            <IconArrowUp className="size-4" stroke={1.8} aria-hidden="true" />
                                          </button>

                                          <button
                                            type="button"
                                            data-move-direction="down"
                                            disabled={index === list.length - 1 || isRowActionDisabled}
                                            onClick={() => moveCharacter(index, index + 1, character, 'down')}
                                            aria-label={`Move ${character.name} down`}
                                            className={`${buttonStyles.icon} size-11`}
                                          >
                                            <IconArrowDown className="size-4" stroke={1.8} aria-hidden="true" />
                                          </button>

                                          <ActionMenuPopover
                                            triggerAriaLabel={`More actions for ${character.name}`}
                                            triggerDisabled={isRowActionDisabled}
                                            menuLabel={`Actions for ${character.name}`}
                                            menuMinWidthClass="min-w-40"
                                            menuZIndexClass="z-80"
                                            items={[
                                              {
                                                label: 'Rename',
                                                icon: <IconPencil className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />,
                                                transfersFocus: true,
                                                onSelect: () => {
                                                  pendingRenameReturnFocusIdRef.current = null
                                                  startEditingName(character)
                                                },
                                              },
                                              {
                                                label: 'Delete',
                                                tone: 'danger',
                                                icon: <IconTrash className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />,
                                                transfersFocus: true,
                                                onSelect: (trigger) => {
                                                  deleteReturnFocusRef.current = trigger
                                                    ?? (document.activeElement instanceof HTMLElement
                                                      ? document.activeElement
                                                      : null)
                                                  handleRequestDelete(character)
                                                },
                                              },
                                            ]}
                                          />
                                        </>
                                      )}
                                </div>
                              </div>
                            </div>

                            {index === list.length - 1 && dropIndicatorIndex === list.length && (
                              <DropIndicator offsetClass="bottom-0.5" />
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
            </div>
          </div>

          <DialogNoticeSlot />
          {isDataStale && (
            <FloatingNotice tone="warning">
              <p className="text-inherit">
                Character list is out of date. Refresh before making changes.
              </p>
              {onRetryRefresh && (
                <button
                  type="button"
                  onClick={onRetryRefresh}
                  className="mt-1 inline-flex items-center rounded-sm font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 pointer-coarse:min-h-11"
                >
                  Retry refresh
                </button>
              )}
            </FloatingNotice>
          )}
          {feedback && (
            <FloatingNotice
              placement={feedback.type === 'success'
                ? 'toast'
                : 'default'}
              tone={feedback.type}
              onDismiss={dismissFeedback}
            >
              {feedback.text}
            </FloatingNotice>
          )}

          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4 dark:border-gray-800">
            <p className="text-caption tabular-nums text-gray-500 dark:text-gray-400">
              {activeCount}
              {' active · '}
              {archivedCount}
              {' archived'}
            </p>
            <DialogClose asChild>
              <button
                type="button"
                disabled={isBusy}
                className={`${buttonStyles.secondary} min-w-20 shrink-0`}
              >
                Done
              </button>
            </DialogClose>
          </footer>
        </DialogContent>
      </Dialog>

      <CharacterDeleteDialog
        isOpen={Boolean(confirmingCharacter)}
        characterName={confirmingCharacter?.name ?? ''}
        commissionCount={confirmingCharacter?.commissionCount ?? 0}
        fallbackReturnFocusRef={createNameInputRef}
        returnFocusRef={deleteReturnFocusRef}
        isDeletePending={isDeletePending}
        onClose={closeConfirmDialog}
        onConfirm={() => {
          if (confirmingCharacter) {
            performDeleteCharacter(confirmingCharacter)
          }
        }}
      />
    </>
  )
}

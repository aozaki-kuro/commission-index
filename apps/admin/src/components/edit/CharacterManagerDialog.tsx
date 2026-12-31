import type { CharacterRow, CharacterStatus } from '@commission-index/domain'
import type { DialogProps } from '@commission-index/ui/dialog'
import type { FormEvent, RefObject } from 'react'
import { Button } from '@commission-index/ui/button'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@commission-index/ui/collapsible'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogCloseButton,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
} from '@commission-index/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@commission-index/ui/dropdown-menu'
import { Field, FieldLabel } from '@commission-index/ui/field'
import { Input } from '@commission-index/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@commission-index/ui/select'
import {
  IconArchiveFilled,
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconDeviceFloppy,
  IconDots,
  IconGripHorizontal,
  IconPencil,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useCharacterManager } from '../../hooks/useCharacterManager'
import { arrayMove, useNativeDragReorder } from '../../hooks/useNativeDragReorder'
import { isToastInteraction } from '../../hooks/useToast'
import { cn, focusOutlineClass } from '../../lib/cn'
import { useAdminNavigate } from '../../lib/navigation'
import { AdminInternalLink } from '../AdminInternalLink'
import { DropIndicator } from '../DropIndicator'
import { DialogNoticeSlot, FloatingNotice, FloatingNoticeProvider } from '../FloatingNotice'
import { ConfirmAlertDialog } from './ConfirmAlertDialog'
import { SortableDivider } from './SortableDivider'

type MoveDirection = 'down' | 'up'
type DialogOpenChangeHandler = NonNullable<DialogProps['onOpenChange']>

const statusOptions: Array<{ label: string, value: CharacterStatus }> = [
  { label: 'Active', value: 'active' },
  { label: 'Archived', value: 'archived' },
]

function CharacterRowActionMenu({
  characterName,
  disabled,
  onDelete,
  onRename,
}: {
  characterName: string
  disabled: boolean
  onDelete: (trigger: HTMLButtonElement | null) => void
  onRename: () => void
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const skipCloseFocusRef = useRef(false)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={(
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={`More actions for ${characterName}`}
          />
        )}
      >
        <IconDots className="size-4" stroke={1.8} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        positionerClassName="z-80"
        className="min-w-40"
        aria-label={`Actions for ${characterName}`}
        finalFocus={() => {
          if (skipCloseFocusRef.current) {
            skipCloseFocusRef.current = false
            return false
          }
          return true
        }}
      >
        <DropdownMenuItem
          onClick={() => {
            skipCloseFocusRef.current = true
            onRename()
          }}
        >
          <IconPencil className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />
          <span>Rename</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            skipCloseFocusRef.current = true
            onDelete(triggerRef.current)
          }}
        >
          <IconTrash className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />
          <span>Delete</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export interface CharacterManagerDialogProps {
  autoFocusCreate?: boolean
  characters: CharacterRow[]
  fallbackReturnFocusRef?: RefObject<HTMLElement | null>
  isDataStale?: boolean
  onDataChanged?: () => void
  onNavigate?: (path: string) => void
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
  onNavigate,
  onOpenChange,
  onRetryRefresh,
  open,
  returnFocusRef,
}: CharacterManagerDialogProps) {
  const contextNavigate = useAdminNavigate()
  const navigate = onNavigate ?? contextNavigate
  const [newName, setNewName] = useState('')
  const [newNameJa, setNewNameJa] = useState('')
  const [newNameZhTw, setNewNameZhTw] = useState('')
  const [showMoreNames, setShowMoreNames] = useState(false)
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
  useLayoutEffect(() => {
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
  useLayoutEffect(() => {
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

  const resetDialogState = () => {
    pendingRenameReturnFocusIdRef.current = null
    cancelEditing()
    dismissFeedback()
    setNewName('')
    setNewNameJa('')
    setNewNameZhTw('')
    setShowMoreNames(false)
    setNewStatus('active')
    setLastMove(null)
    setMoveAnnouncement('')
  }

  const handleOpenChange: DialogOpenChangeHandler = (nextOpen, eventDetails) => {
    if (nextOpen) {
      onOpenChange(true)
      return
    }
    if (eventDetails.reason === 'outside-press' && isToastInteraction(eventDetails.event?.target ?? null)) {
      eventDetails.cancel()
      return
    }
    if (isDismissLocked()) {
      eventDetails.cancel()
      return
    }
    if (eventDetails.reason === 'escape-key' && editing) {
      eventDetails.cancel()
      pendingRenameReturnFocusIdRef.current = editing.id
      cancelEditing()
      return
    }
    resetDialogState()
    onOpenChange(false)
  }

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = newName.trim()
    if (!trimmed || isCreateDisabled) {
      return
    }
    const created = await createCharacter(trimmed, newStatus, {
      nameJa: newNameJa,
      nameZhTw: newNameZhTw,
    })
    if (created) {
      setNewName('')
      setNewNameJa('')
      setNewNameZhTw('')
    }
  }

  const handleNavigateToAliases = (path: string) => {
    if (isDismissLocked()) {
      return
    }
    resetDialogState()
    onOpenChange(false)
    navigate(path)
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogPortal>
          <DialogBackdrop variant="default" data-dialog-overlay="sheet" />
          <DialogViewport variant="default" className="pointer-events-none p-0">
            <DialogPopup
              variant="default"
              aria-describedby={undefined}
              className="pointer-events-auto h-dvh max-h-dvh w-full max-w-none rounded-none border-0 sm:h-auto sm:max-h-[85dvh] sm:w-[calc(100%-2rem)] sm:max-w-xl sm:rounded-2xl sm:border"
              initialFocus={autoFocusCreate
                ? createNameInputRef
                : undefined}
              finalFocus={() => {
                const target = returnFocusRef?.current?.isConnected
                  ? returnFocusRef.current
                  : fallbackReturnFocusRef?.current?.isConnected
                    ? fallbackReturnFocusRef.current
                    : null
                return target ?? true
              }}
            >
              <FloatingNoticeProvider local>
                <DialogHeader className="pt-[max(1rem,env(safe-area-inset-top))] sm:pt-4">
                  <DialogTitle>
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
                      className="space-y-2.5"
                    >
                      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_8.5rem_auto]">
                        <div className="min-w-0">
                          <label htmlFor="manage-character-name" className="sr-only">
                            New character name
                          </label>
                          <Input
                            ref={createNameInputRef}
                            id="manage-character-name"
                            type="text"
                            name="name"
                            value={newName}
                            onChange={event => setNewName(event.target.value)}
                            placeholder="English / default name"
                            disabled={isCreateDisabled}
                            required
                            className="min-w-0"
                          />
                        </div>

                        <div className="min-w-0">
                          <label htmlFor="manage-character-status" className="sr-only">
                            New character status
                          </label>
                          <Select
                            items={statusOptions}
                            value={newStatus}
                            onValueChange={(value) => {
                              if (value) {
                                setNewStatus(value as CharacterStatus)
                              }
                            }}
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

                        <Button
                          type="submit"
                          disabled={isCreateDisabled || !newName.trim()}
                          className="min-w-20 shrink-0"
                        >
                          {isCreatePending
                            ? 'Adding…'
                            : 'Add'}
                        </Button>
                      </div>

                      <Collapsible open={showMoreNames} onOpenChange={setShowMoreNames}>
                        <CollapsibleTrigger
                          type="button"
                          disabled={isCreateDisabled}
                          className="group inline-flex items-center gap-1.5 rounded text-caption font-medium text-gray-600 transition-colors duration-[180ms] hover:text-gray-950 pointer-coarse:min-h-11 motion-reduce:transition-none dark:text-gray-400 dark:hover:text-gray-100"
                        >
                          <span>More names</span>
                          <IconChevronDown
                            className="size-3.5 shrink-0 transition-transform duration-[180ms] ease-[var(--ease-enter)] group-aria-expanded:rotate-180 motion-reduce:transition-none"
                            stroke={1.8}
                            aria-hidden="true"
                          />
                        </CollapsibleTrigger>
                        <CollapsiblePanel className="h-[var(--collapsible-panel-height)] overflow-hidden transition-[height,opacity] duration-[180ms] ease-[var(--ease-enter)] data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0 motion-reduce:transition-none">
                          <div className="grid gap-2.5 pt-2.5 sm:grid-cols-2">
                            <Field>
                              <FieldLabel htmlFor="manage-character-name-ja">
                                Japanese name
                              </FieldLabel>
                              <Input
                                id="manage-character-name-ja"
                                type="text"
                                name="nameJa"
                                value={newNameJa}
                                onChange={event => setNewNameJa(event.target.value)}
                                placeholder="Optional"
                                disabled={isCreateDisabled}
                                className="min-w-0"
                              />
                            </Field>
                            <Field>
                              <FieldLabel htmlFor="manage-character-name-zh-tw">
                                Traditional Chinese name
                              </FieldLabel>
                              <Input
                                id="manage-character-name-zh-tw"
                                type="text"
                                name="nameZhTw"
                                value={newNameZhTw}
                                onChange={event => setNewNameZhTw(event.target.value)}
                                placeholder="Optional"
                                disabled={isCreateDisabled}
                                className="min-w-0"
                              />
                            </Field>
                          </div>
                        </CollapsiblePanel>
                      </Collapsible>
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
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      {...dragHandleProps(index)}
                                      disabled={isRowActionDisabled}
                                      aria-label={`Drag ${character.name}`}
                                      className="enabled:cursor-grab enabled:active:cursor-grabbing max-sm:hidden"
                                    >
                                      <IconGripHorizontal className="size-4" stroke={1.8} aria-hidden="true" />
                                    </Button>

                                    <div className="flex min-w-0 flex-1 items-center gap-2">
                                      {isEditing
                                        ? (
                                            <div className="w-full min-w-0 flex-1">
                                              <Input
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
                                                className="min-w-0 font-medium"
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
                                                <Button
                                                  type="button"
                                                  variant="ghost"
                                                  size="icon"
                                                  data-rename-action="save"
                                                  onPointerDown={event => event.preventDefault()}
                                                  onClick={() => {
                                                    pendingRenameReturnFocusIdRef.current = character.id
                                                    submitRename()
                                                  }}
                                                  disabled={isRowActionDisabled}
                                                  aria-label={`Save name for ${character.name}`}
                                                >
                                                  <IconDeviceFloppy className="size-4" stroke={1.8} aria-hidden="true" />
                                                </Button>

                                                <Button
                                                  type="button"
                                                  variant="ghost"
                                                  size="icon"
                                                  data-rename-action="cancel"
                                                  onPointerDown={event => event.preventDefault()}
                                                  onClick={() => {
                                                    pendingRenameReturnFocusIdRef.current = character.id
                                                    cancelEditing()
                                                  }}
                                                  disabled={isDeletePending}
                                                  aria-label={`Cancel renaming ${character.name}`}
                                                >
                                                  <IconX className="size-4" stroke={1.8} aria-hidden="true" />
                                                </Button>
                                              </>
                                            )
                                          : (
                                              <>
                                                <Button
                                                  type="button"
                                                  variant="ghost"
                                                  size="icon"
                                                  data-move-direction="up"
                                                  disabled={index === 0 || isRowActionDisabled}
                                                  onClick={() => moveCharacter(index, index - 1, character, 'up')}
                                                  aria-label={`Move ${character.name} up`}
                                                >
                                                  <IconArrowUp className="size-4" stroke={1.8} aria-hidden="true" />
                                                </Button>

                                                <Button
                                                  type="button"
                                                  variant="ghost"
                                                  size="icon"
                                                  data-move-direction="down"
                                                  disabled={index === list.length - 1 || isRowActionDisabled}
                                                  onClick={() => moveCharacter(index, index + 1, character, 'down')}
                                                  aria-label={`Move ${character.name} down`}
                                                >
                                                  <IconArrowDown className="size-4" stroke={1.8} aria-hidden="true" />
                                                </Button>

                                                <CharacterRowActionMenu
                                                  characterName={character.name}
                                                  disabled={isRowActionDisabled}
                                                  onRename={() => {
                                                    pendingRenameReturnFocusIdRef.current = null
                                                    startEditingName(character)
                                                  }}
                                                  onDelete={(trigger) => {
                                                    deleteReturnFocusRef.current = trigger
                                                      ?? (document.activeElement instanceof HTMLElement
                                                        ? document.activeElement
                                                        : null)
                                                    handleRequestDelete(character)
                                                  }}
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
                      <Button
                        type="button"
                        variant="link"
                        onClick={onRetryRefresh}
                        className="mt-1 text-current pointer-coarse:min-h-11"
                      >
                        Retry refresh
                      </Button>
                    )}
                  </FloatingNotice>
                )}
                {feedback && (
                  <FloatingNotice
                    tone={feedback.type}
                    onDismiss={dismissFeedback}
                  >
                    {feedback.text}
                  </FloatingNotice>
                )}

                <DialogFooter className="flex-row flex-wrap items-center justify-between gap-3 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:justify-between sm:pb-4">
                  <p className="text-caption tabular-nums text-gray-500 dark:text-gray-400">
                    {activeCount}
                    {' active · '}
                    {archivedCount}
                    {' archived'}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <AdminInternalLink
                      href="/aliases"
                      onNavigate={handleNavigateToAliases}
                      className={cn(
                        'inline-flex min-h-9 items-center rounded-sm text-caption font-medium text-gray-600 no-underline transition-colors hover:text-gray-950 hover:opacity-100 pointer-coarse:min-h-11 dark:text-gray-400 dark:hover:text-gray-100',
                        focusOutlineClass,
                        isBusy && 'pointer-events-none opacity-50',
                      )}
                    >
                      Translations & aliases
                    </AdminInternalLink>
                    <DialogClose
                      render={(
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={isBusy}
                          className="min-w-20 shrink-0"
                        />
                      )}
                    >
                      Done
                    </DialogClose>
                  </div>
                </DialogFooter>
              </FloatingNoticeProvider>
            </DialogPopup>
          </DialogViewport>
        </DialogPortal>
      </Dialog>

      <ConfirmAlertDialog
        open={Boolean(confirmingCharacter)}
        title="Delete character?"
        description="This will remove the character and all associated commissions. This action cannot be undone."
        detail={confirmingCharacter
          ? (
              <p className="text-sm text-gray-700 [overflow-wrap:anywhere] dark:text-gray-200">
                <span className="font-semibold [overflow-wrap:anywhere]">{confirmingCharacter.name}</span>
                {' has '}
                <span className="tabular-nums">{confirmingCharacter.commissionCount}</span>
                {confirmingCharacter.commissionCount === 1
                  ? ' entry.'
                  : ' entries.'}
              </p>
            )
          : undefined}
        confirmLabel="Delete"
        pending={isDeletePending}
        fallbackReturnFocusRef={createNameInputRef}
        returnFocusRef={deleteReturnFocusRef}
        onCancel={closeConfirmDialog}
        onConfirm={() => {
          if (confirmingCharacter) {
            performDeleteCharacter(confirmingCharacter)
          }
        }}
      />
    </>
  )
}

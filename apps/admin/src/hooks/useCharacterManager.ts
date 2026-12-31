import type {
  CharacterRow,
  CharacterStatus,
} from '@commission-index/domain'
import type { FormState } from '../lib/formState'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import {
  addCharacterAction,
  deleteCharacterAction,
  renameCharacter,
  saveCharacterOrder,
} from '../lib/adminActions'
import { notifyDataUpdate } from '../lib/dataUpdateSignal'
import { INITIAL_FORM_STATE } from '../lib/formState'
import { markPendingRebuild } from '../lib/pendingRebuildSignal'
import { arrayMove } from './useNativeDragReorder'
import { useToast } from './useToast'

const DIVIDER_ID = 'divider'

export type CharacterListItem
  = | { data: CharacterRow, type: 'character' }
    | { id: typeof DIVIDER_ID, type: 'divider' }

export type CharacterFeedbackSource = 'create' | 'delete' | 'order' | 'rename'

type CharacterItem = Extract<CharacterListItem, { type: 'character' }>
type FormFeedback = { source?: CharacterFeedbackSource, text: string, type: 'error' } | null
type EditingState = { id: number, value: string } | null

interface CharacterOrderPayload {
  active: number[]
  archived: number[]
}

interface OrderWriteCallbacks {
  onError: (message: string) => void
  /** Called for every committed write; `isLatest` is false when a newer order is still queued. */
  onSaved: (isLatest: boolean) => void
}

interface QueuedOrderTask {
  kind: 'order'
  onError: (message: string) => void
  onSaved: (isLatest: boolean) => void
  payload: CharacterOrderPayload
  seq: number
}

interface QueuedMutationTask {
  kind: 'mutation'
  reject: (reason: unknown) => void
  resolve: (result: FormState) => void
  run: () => Promise<FormState>
}

type QueuedWriteTask = QueuedMutationTask | QueuedOrderTask

type ListAction
  = | { characterId: number, type: 'remove-character' }
    | { characterId: number, name: string, type: 'rename-character' }
    | { type: 'replace', value: CharacterListItem[], preserveOrder?: boolean }
    | { type: 'set', value: CharacterListItem[] }

/**
 * Single FIFO serial write queue across create, rename, delete, and reorder.
 * Unstarted reorder tasks coalesce into the tail ONLY when the tail is also an unstarted reorder;
 * non-reorder mutations act as coalescing barriers so causal order (e.g. reorder -> delete) is preserved.
 * Draining is decoupled from component mount lifetime so already-accepted writes always finish and notify.
 */
function createCharacterWriteQueue() {
  const queue: QueuedWriteTask[] = []
  let isRunning = false
  let latestOrderSeq = 0

  const drain = () => {
    if (isRunning) {
      return
    }
    isRunning = true

    void (async () => {
      try {
        while (queue.length > 0) {
          const task = queue.shift()!
          if (task.kind === 'order') {
            try {
              const result = await saveCharacterOrder(task.payload)
              if (result.status === 'success') {
                // A superseded order is still committed server-side; a later failure or unmount must not hide it.
                task.onSaved(task.seq === latestOrderSeq)
              }
              else if (result.status === 'error' && task.seq === latestOrderSeq) {
                task.onError(result.message ?? 'Unable to save character order.')
              }
            }
            catch {
              if (task.seq === latestOrderSeq) {
                task.onError('Unable to save character order.')
              }
            }
          }
          else {
            try {
              const result = await task.run()
              task.resolve(result)
            }
            catch (error) {
              task.reject(error)
            }
          }
        }
      }
      finally {
        isRunning = false
        if (queue.length > 0) {
          drain()
        }
      }
    })()
  }

  return {
    enqueueMutation(run: () => Promise<FormState>): Promise<FormState> {
      return new Promise<FormState>((resolve, reject) => {
        queue.push({
          kind: 'mutation',
          reject,
          resolve,
          run,
        })
        drain()
      })
    },
    enqueueOrder(payload: CharacterOrderPayload, callbacks: OrderWriteCallbacks) {
      const seq = ++latestOrderSeq
      const tail = queue.at(-1)
      if (tail && tail.kind === 'order') {
        tail.payload = payload
        tail.seq = seq
        tail.onError = callbacks.onError
        tail.onSaved = callbacks.onSaved
      }
      else {
        queue.push({
          kind: 'order',
          onError: callbacks.onError,
          onSaved: callbacks.onSaved,
          payload,
          seq,
        })
      }
      drain()
    },
  }
}

type CharacterWriteQueue = ReturnType<typeof createCharacterWriteQueue>

function mergeCharactersInLocalOrder(
  current: CharacterListItem[],
  incoming: CharacterListItem[],
): CharacterListItem[] {
  // Keep local drag/arrow order while an order write is in flight; still merge metadata, additions, and removals.
  const nextCharacters = new Map(incoming.flatMap(item => item.type === 'character'
    ? [
        [item.data.id, item] as const,
      ]
    : []))
  const knownIds = new Set(current.flatMap(item => item.type === 'character'
    ? [item.data.id]
    : []))
  const merged = current.flatMap<CharacterListItem>((item) => {
    if (item.type === 'divider') {
      return [item]
    }
    const replacement = nextCharacters.get(item.data.id)
    return replacement
      ? [replacement]
      : []
  })
  const added = incoming.filter(
    (item): item is CharacterItem => item.type === 'character' && !knownIds.has(item.data.id),
  )
  const dividerIndex = merged.findIndex(item => item.type === 'divider')
  if (dividerIndex === -1) {
    merged.push(...added)
  }
  else {
    merged.splice(dividerIndex, 0, ...added.filter(item => item.data.status === 'active'))
    merged.push(...added.filter(item => item.data.status === 'archived'))
  }
  return merged
}

function listReducer(state: CharacterListItem[], action: ListAction): CharacterListItem[] {
  if (action.type === 'replace' || action.type === 'set') {
    if (action.type === 'replace' && action.preserveOrder) {
      return mergeCharactersInLocalOrder(state, action.value)
    }
    return action.value
  }

  if (action.type === 'remove-character') {
    return state.filter(
      item => !(item.type === 'character' && item.data.id === action.characterId),
    )
  }

  return state.map(item =>
    item.type === 'character' && item.data.id === action.characterId
      ? {
          ...item,
          data: { ...item.data, name: action.name },
        }
      : item,
  )
}

export interface CreateCharacterOptions {
  nameJa?: string
  nameZhTw?: string
}

interface UseCharacterManagerParams {
  characters: CharacterRow[]
  isDataStale?: boolean
  isOpen?: boolean
  onDataChanged?: () => void
}

export function useCharacterManager({
  characters,
  isDataStale = false,
  isOpen = true,
  onDataChanged,
}: UseCharacterManagerParams) {
  const toast = useToast()

  const sortedCharacters = useMemo(
    () => characters.toSorted((left, right) => left.sortOrder - right.sortOrder),
    [characters],
  )

  const initialList = useMemo((): CharacterListItem[] => {
    const active = sortedCharacters.filter(character => character.status === 'active')
    const archived = sortedCharacters.filter(character => character.status === 'archived')

    return [
      ...active.map(character => ({ data: character, type: 'character' as const })),
      { id: DIVIDER_ID, type: 'divider' as const },
      ...archived.map(character => ({ data: character, type: 'character' as const })),
    ]
  }, [sortedCharacters])

  const [list, dispatchList] = useReducer(listReducer, initialList)
  const [feedback, setFeedback] = useState<FormFeedback>(null)
  const [prevOpen, setPrevOpen] = useState(isOpen)
  const [editing, setEditing] = useState<EditingState>(null)
  const mountedRef = useRef(true)
  const isOpenRef = useRef(isOpen)
  const writeQueueRef = useRef<CharacterWriteQueue | null>(null)
  const renameSessionRef = useRef(0)
  const renameRequestsRef = useRef(new Map<number, Promise<FormState>>())
  const pendingRenameCountRef = useRef(0)
  // The draft object in flight: Enter submits and the input stays mounted, so its blur must not PATCH again.
  const submittingRenameRef = useRef<EditingState>(null)
  const pendingOrderRef = useRef(false)
  const onDataChangedRef = useRef(onDataChanged)
  const [isCreatePending, setIsCreatePending] = useState(false)
  const [isDeletePending, setIsDeletePending] = useState(false)
  const [isRenamePending, setIsRenamePending] = useState(false)
  const [confirmingCharacter, setConfirmingCharacter] = useState<CharacterRow | null>(null)
  const createRequestIdRef = useRef(0)
  const activeCreateRequestIdRef = useRef<number | null>(null)
  const deleteRequestIdRef = useRef(0)
  const activeDeleteRequestIdRef = useRef<number | null>(null)

  if (prevOpen !== isOpen) {
    setPrevOpen(isOpen)
    if (isOpen) {
      setFeedback(null)
    }
  }

  if (isDataStale && confirmingCharacter !== null && !isDeletePending) {
    setConfirmingCharacter(null)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useLayoutEffect(() => {
    isOpenRef.current = isOpen
  }, [isOpen])

  useLayoutEffect(() => {
    onDataChangedRef.current = onDataChanged
  }, [onDataChanged])

  const reportError = useCallback((source: CharacterFeedbackSource, message: string) => {
    if (mountedRef.current && isOpenRef.current) {
      setFeedback({ source, text: message, type: 'error' })
    }
    else {
      toast.push({
        durationMs: 0,
        id: `character-${source}-error`,
        tone: 'error',
        message,
      })
    }
  }, [toast])

  const clearError = useCallback((source: CharacterFeedbackSource) => {
    toast.dismiss(`character-${source}-error`)
    if (mountedRef.current) {
      setFeedback(current => (current?.type === 'error' && current.source === source
        ? null
        : current))
    }
  }, [toast])

  const hasPendingMutation = useCallback(
    () => activeCreateRequestIdRef.current !== null
      || activeDeleteRequestIdRef.current !== null
      || pendingRenameCountRef.current > 0,
    [],
  )

  const getWriteQueue = useCallback(() => {
    writeQueueRef.current ??= createCharacterWriteQueue()
    return writeQueueRef.current
  }, [])

  const replaceList = useCallback((nextList: CharacterListItem[]) => {
    dispatchList({ type: 'replace', value: nextList, preserveOrder: pendingOrderRef.current })
  }, [])

  useLayoutEffect(() => {
    replaceList(initialList)
  }, [initialList, replaceList])

  const dismissFeedback = useCallback(() => setFeedback(null), [])
  const closeConfirmDialog = useCallback(() => setConfirmingCharacter(null), [])

  const createCharacter = useCallback(async (
    name: string,
    status: CharacterStatus,
    options?: CreateCharacterOptions,
  ): Promise<boolean> => {
    const trimmed = name.trim()
    if (!trimmed || isDataStale || activeCreateRequestIdRef.current !== null) {
      return false
    }

    const requestId = ++createRequestIdRef.current
    activeCreateRequestIdRef.current = requestId
    setIsCreatePending(true)
    setFeedback(current => (current?.type === 'error' && current.source === 'create'
      ? null
      : current))

    const formData = new FormData()
    formData.set('name', trimmed)
    formData.set('status', status)
    const trimmedNameJa = options?.nameJa?.trim()
    const trimmedNameZhTw = options?.nameZhTw?.trim()
    if (trimmedNameJa) {
      formData.set('nameJa', trimmedNameJa)
    }
    if (trimmedNameZhTw) {
      formData.set('nameZhTw', trimmedNameZhTw)
    }

    try {
      const result = await getWriteQueue().enqueueMutation(
        () => addCharacterAction(INITIAL_FORM_STATE, formData),
      )
      if (result.status === 'error') {
        reportError('create', result.message ?? 'Unable to save character.')
        return false
      }

      clearError('create')
      notifyDataUpdate()
      markPendingRebuild()
      if (mountedRef.current) {
        toast.push({
          id: 'character-create-success',
          tone: 'success',
          message: result.message || 'Character saved.',
        })
        onDataChangedRef.current?.()
      }
      return true
    }
    catch {
      reportError('create', 'Unable to save character.')
      return false
    }
    finally {
      if (activeCreateRequestIdRef.current === requestId) {
        activeCreateRequestIdRef.current = null
        if (mountedRef.current) {
          setIsCreatePending(false)
        }
      }
    }
  }, [
    clearError,
    getWriteQueue,
    isDataStale,
    reportError,
    toast,
  ])

  const handleRequestDelete = useCallback((character: CharacterRow) => {
    if (isDeletePending || isDataStale) {
      return
    }
    setConfirmingCharacter(character)
  }, [isDataStale, isDeletePending])

  const persistOrder = useCallback((currentList: CharacterListItem[]) => {
    const dividerIndex = currentList.findIndex(item => item.type === 'divider')
    if (dividerIndex === -1) {
      return
    }

    const activeIds = currentList
      .slice(0, dividerIndex)
      .filter((item): item is CharacterItem => item.type === 'character')
      .map(item => item.data.id)

    const archivedIds = currentList
      .slice(dividerIndex + 1)
      .filter((item): item is CharacterItem => item.type === 'character')
      .map(item => item.data.id)

    pendingOrderRef.current = true
    getWriteQueue().enqueueOrder(
      {
        active: activeIds,
        archived: archivedIds,
      },
      {
        onError: (message) => {
          pendingOrderRef.current = false
          reportError('order', message)
          if (mountedRef.current) {
            onDataChangedRef.current?.()
          }
        },
        onSaved: (isLatest) => {
          notifyDataUpdate()
          markPendingRebuild()
          if (!isLatest) {
            return
          }
          pendingOrderRef.current = false
          clearError('order')
          if (!mountedRef.current) {
            return
          }
          onDataChangedRef.current?.()
        },
      },
    )
  }, [clearError, getWriteQueue, reportError])

  const handleReorder = useCallback((fromIndex: number, toIndex: number) => {
    if (isDataStale) {
      return
    }
    const nextList = arrayMove(list, fromIndex, toIndex)
    dispatchList({ type: 'set', value: nextList })
    persistOrder(nextList)
  }, [isDataStale, list, persistOrder])

  const getCharacterStatus = useCallback((characterId: number): CharacterStatus => {
    const dividerIndex = list.findIndex(item => item.type === 'divider')
    const itemIndex = list.findIndex(
      item => item.type === 'character' && item.data.id === characterId,
    )

    if (dividerIndex === -1 || itemIndex === -1) {
      return 'active'
    }

    return itemIndex < dividerIndex
      ? 'active'
      : 'archived'
  }, [list])

  const startEditingName = useCallback((character: CharacterRow) => {
    renameSessionRef.current += 1
    setEditing({
      id: character.id,
      value: character.name,
    })
  }, [])

  const handleRenameChange = useCallback((value: string) => {
    renameSessionRef.current += 1
    setEditing(current => (current
      ? { ...current, value }
      : current))
  }, [])

  const cancelEditing = useCallback(() => {
    renameSessionRef.current += 1
    setEditing(null)
  }, [])

  const submitRename = useCallback(() => {
    const current = editing
    if (!current || isDataStale) {
      return
    }

    if (submittingRenameRef.current === current) {
      return
    }

    const trimmed = current.value.trim()
    if (!trimmed) {
      cancelEditing()
      return
    }

    const item = list.find(
      entry => entry.type === 'character' && entry.data.id === current.id,
    ) as CharacterItem | undefined
    if (!item) {
      setEditing(null)
      return
    }

    if (trimmed === item.data.name && !renameRequestsRef.current.has(current.id)) {
      setEditing(null)
      return
    }

    const status = getCharacterStatus(current.id)
    const submittedSession = ++renameSessionRef.current

    submittingRenameRef.current = current
    pendingRenameCountRef.current += 1
    setIsRenamePending(true)

    // Rename also sends status, so serialize it with reorder writes to avoid overwriting a later archive.
    const request = getWriteQueue().enqueueMutation(() => renameCharacter({
      id: current.id,
      name: trimmed,
      status,
    }))
    renameRequestsRef.current.set(current.id, request)

    request
      .then((result) => {
        if (result.status === 'error') {
          // Surface error even if user switched to another row's edit session, without closing newer drafts.
          if (renameSessionRef.current === submittedSession) {
            renameSessionRef.current += 1
          }
          reportError('rename', result.message ?? 'Unable to update character.')
          return
        }

        clearError('rename')
        notifyDataUpdate()
        markPendingRebuild()
        if (!mountedRef.current) {
          return
        }
        dispatchList({
          characterId: current.id,
          name: trimmed,
          type: 'rename-character',
        })
        if (renameSessionRef.current === submittedSession) {
          renameSessionRef.current += 1
          setEditing(latest => (latest === current
            ? null
            : latest))
        }
        toast.push({
          id: 'character-rename-success',
          tone: 'success',
          message: result.message || 'Character updated.',
        })
        if (!pendingOrderRef.current) {
          onDataChangedRef.current?.()
        }
      })
      .catch(() => {
        if (renameSessionRef.current === submittedSession) {
          renameSessionRef.current += 1
        }
        reportError('rename', 'Unable to update character.')
      })
      .finally(() => {
        if (renameRequestsRef.current.get(current.id) === request) {
          renameRequestsRef.current.delete(current.id)
        }
        if (submittingRenameRef.current === current) {
          submittingRenameRef.current = null
        }
        pendingRenameCountRef.current = Math.max(0, pendingRenameCountRef.current - 1)
        if (mountedRef.current) {
          setIsRenamePending(pendingRenameCountRef.current > 0)
        }
      })
  }, [
    cancelEditing,
    clearError,
    editing,
    getCharacterStatus,
    getWriteQueue,
    isDataStale,
    list,
    reportError,
    toast,
  ])

  const performDeleteCharacter = useCallback((character: CharacterRow) => {
    if (isDataStale || activeDeleteRequestIdRef.current !== null) {
      return
    }

    const requestId = ++deleteRequestIdRef.current
    activeDeleteRequestIdRef.current = requestId
    setIsDeletePending(true)
    setFeedback(current => (current?.type === 'error' && current.source === 'delete'
      ? null
      : current))
    setEditing(current => (current?.id === character.id
      ? null
      : current))

    // Shares the unified FIFO write queue so a delete runs strictly after any earlier queued reorder or rename.
    const request = getWriteQueue().enqueueMutation(() => deleteCharacterAction(character.id))
    void request
      .then((result) => {
        if (result.status === 'error') {
          reportError('delete', result.message ?? 'Unable to delete character.')
          return
        }

        clearError('delete')
        notifyDataUpdate()
        markPendingRebuild()
        if (!mountedRef.current) {
          return
        }
        dispatchList({ characterId: character.id, type: 'remove-character' })
        toast.push({
          id: 'character-delete-success',
          tone: 'success',
          message: result.message || 'Character deleted.',
        })
        onDataChangedRef.current?.()
      })
      .catch(() => {
        reportError('delete', 'Unable to delete character.')
      })
      .finally(() => {
        if (activeDeleteRequestIdRef.current === requestId) {
          activeDeleteRequestIdRef.current = null
          if (mountedRef.current) {
            setConfirmingCharacter(null)
            setIsDeletePending(false)
          }
        }
      })
  }, [
    clearError,
    getWriteQueue,
    isDataStale,
    reportError,
    toast,
  ])

  const orderedCharacters = useMemo(
    () => list.filter((item): item is CharacterItem => item.type === 'character').map(item => item.data),
    [list],
  )

  const dividerIndex = useMemo(
    () => list.findIndex(item => item.type === 'divider'),
    [list],
  )

  const activeCount = dividerIndex === -1
    ? 0
    : dividerIndex

  const archivedCount = dividerIndex === -1
    ? 0
    : list.length - dividerIndex - 1

  return {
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
  }
}

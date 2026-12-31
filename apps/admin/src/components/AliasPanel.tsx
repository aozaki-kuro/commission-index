import type { AliasSuggestionItem, AliasSuggestionKind } from '@commission-index/domain'
import type { FormState } from '../lib/formState'
import { Button } from '@commission-index/ui/button'
import { FieldLabel } from '@commission-index/ui/field'
import { Input } from '@commission-index/ui/input'
import { Skeleton } from '@commission-index/ui/skeleton'
import { Toggle } from '@commission-index/ui/toggle'
import { ToggleGroup } from '@commission-index/ui/toggle-group'
import { IconSparkles } from '@tabler/icons-react'
import { memo, useActionState, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useHasOpened } from '../hooks/useHasOpened'
import { useToast } from '../hooks/useToast'
import { suggestAdminAliases } from '../lib/adminApi'
import { notifyDataUpdate } from '../lib/dataUpdateSignal'
import { INITIAL_FORM_STATE } from '../lib/formState'
import { createLazyComponentLoader, useLazyComponent } from '../lib/lazyComponent'
import { markPendingRebuild } from '../lib/pendingRebuildSignal'
import { AliasSuggestionPopover } from './AliasSuggestionPopover'
import { hasNewSuggestedAliases, mergeSuggestedAliases } from './aliasSuggestionUtils'
import { FloatingNotice } from './FloatingNotice'
import { FormStatusIndicator } from './FormStatusIndicator'
import { SearchInput } from './SearchInput'
import { SubmitButton } from './SubmitButton'

const aliasSuggestionsDialogLoader = createLazyComponentLoader(() =>
  import('./AliasSuggestionsDialog').then(m => m.AliasSuggestionsDialog),
)

export interface AliasRow {
  key: string
  count: number
  initialValue: string
}

interface AliasPanelProps {
  rows: AliasRow[]
  formAction: (state: FormState, data: FormData) => FormState | Promise<FormState>
  title: string
  saveLabel: string
  errorFallback: string
  emptyMessage: string
  columnHeader: string
  placeholder?: string
  suggestionKind?: AliasSuggestionKind
  buildPayload: (rows: AliasRow[], drafts: Record<string, string>) => string
  isLoading?: boolean
  isUnavailable?: boolean
  onSaved?: () => void
}

const ALIAS_GRID_CLASSES = 'grid grid-cols-1 gap-x-6 @min-[54rem]/aliases:grid-cols-2 @min-[82rem]/aliases:grid-cols-3'

interface AliasRowItemProps {
  rowKey: string
  count: number
  inputId: string
  value: string
  isDirty: boolean
  placeholder?: string
  disabled: boolean
  showSuggestionControl: boolean
  suggestion: { item: AliasSuggestionItem, notice: string | null } | undefined
  isPopoverOpen: boolean
  isSuggesting: boolean
  onDraftChange: (rowKey: string, value: string) => void
  onPopoverOpenChange: (rowKey: string, open: boolean) => void
  onRequestSuggest: (rowKey: string) => void
  onAcceptSuggestion: (rowKey: string) => void
  onDismissSuggestion: (rowKey: string) => void
}

function AliasRowItemBase({
  rowKey,
  count,
  inputId,
  value,
  isDirty,
  placeholder,
  disabled,
  showSuggestionControl,
  suggestion,
  isPopoverOpen,
  isSuggesting,
  onDraftChange,
  onPopoverOpenChange,
  onRequestSuggest,
  onAcceptSuggestion,
  onDismissSuggestion,
}: AliasRowItemProps) {
  return (
    <div className="min-w-0 scroll-mt-48 border-b border-gray-200 py-3 md:scroll-mt-28 dark:border-gray-800">
      <div className="mb-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
        <FieldLabel htmlFor={inputId} className="min-w-0 text-sm font-medium [overflow-wrap:anywhere] text-gray-900 dark:text-gray-100">
          {rowKey}
          <span className="sr-only"> aliases</span>
        </FieldLabel>
        <span className="shrink-0 tabular-nums text-caption text-gray-500 dark:text-gray-400">
          {count}
          {' '}
          {count === 1
            ? 'work'
            : 'works'}
        </span>
      </div>

      <div className="flex min-w-0 items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <Input
            id={inputId}
            type="text"
            value={value}
            disabled={disabled}
            title={isDirty
              ? 'Unsaved change'
              : undefined}
            onChange={event => onDraftChange(rowKey, event.target.value)}
            className="scroll-mt-48 pr-8 md:scroll-mt-28"
            placeholder={placeholder}
          />
          {isDirty && (
            <span className="pointer-events-none absolute top-1/2 right-3 size-1.5 -translate-y-1/2 rounded-full bg-amber-600 dark:bg-amber-400">
              <span className="sr-only">Unsaved change</span>
            </span>
          )}
        </div>
        {showSuggestionControl && (
          <AliasSuggestionPopover
            term={rowKey}
            open={isPopoverOpen}
            onOpenChange={nextOpen => onPopoverOpenChange(rowKey, nextOpen)}
            suggestion={suggestion}
            isSuggesting={isSuggesting}
            disabled={disabled}
            onRequestSuggest={() => onRequestSuggest(rowKey)}
            onAccept={() => onAcceptSuggestion(rowKey)}
            onDismiss={() => onDismissSuggestion(rowKey)}
          />
        )}
      </div>
    </div>
  )
}

const AliasRowItem = memo(AliasRowItemBase)

export function AliasPanel({
  rows,
  formAction,
  title,
  saveLabel,
  errorFallback,
  emptyMessage,
  columnHeader,
  placeholder,
  suggestionKind,
  buildPayload,
  isLoading = false,
  isUnavailable = false,
  onSaved,
}: AliasPanelProps) {
  const id = useId()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [missingOnly, setMissingOnly] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<{ rows: AliasRow[], values: Record<string, string> }>({ rows, values: {} })
  const [suggestions, setSuggestions] = useState<Record<string, { item: AliasSuggestionItem, notice: string | null }>>({})
  const [openPopoverKey, setOpenPopoverKey] = useState<string | null>(null)
  const [suggestingKeys, setSuggestingKeys] = useState<Record<string, boolean>>({})
  const [batchDialogOpen, setBatchDialogOpen] = useState(false)
  const hasOpenedBatchDialog = useHasOpened(batchDialogOpen)
  const [batchSession, setBatchSession] = useState<{
    id: number
    targets: string[]
    currentValues: Record<string, string>
  } | null>(null)
  const batchDialogLoad = useLazyComponent(aliasSuggestionsDialogLoader, batchDialogOpen, batchSession?.id ?? 0)
  const [suggestError, setSuggestError] = useState<string | null>(null)

  const latestRowsRef = useRef(rows)
  useEffect(() => {
    latestRowsRef.current = rows
  }, [rows])
  const suggestMissingButtonRef = useRef<HTMLButtonElement | null>(null)
  const batchSessionIdRef = useRef(0)
  const activeControllersRef = useRef<Set<AbortController>>(new Set())
  const rowControllersRef = useRef<Map<string, AbortController>>(new Map())
  const rowRequestSeqRef = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    const controllers = activeControllersRef.current
    const rowControllers = rowControllersRef.current
    return () => {
      for (const controller of controllers) {
        controller.abort()
      }
      controllers.clear()
      rowControllers.clear()
    }
  }, [])

  const deferredQuery = useDeferredValue(query)

  const baseline = useMemo(
    () => Object.fromEntries(rows.map(row => [
      row.key,
      saved.rows === rows && Object.hasOwn(saved.values, row.key)
        ? saved.values[row.key]
        : row.initialValue,
    ])),
    [rows, saved],
  )
  const values = useMemo(() => ({
    ...baseline,
    ...drafts,
  }), [baseline, drafts])
  const valuesRef = useRef(values)
  useLayoutEffect(() => {
    valuesRef.current = values
  }, [values])
  const changedRows = useMemo(
    () => rows.filter(row => values[row.key] !== baseline[row.key]),
    [rows, values, baseline],
  )
  const preparedSearchRows = useMemo(
    () => rows.map(row => ({
      row,
      isMissingBaseline: baseline[row.key].trim() === '',
      searchText: `${row.key} ${baseline[row.key]}`.toLocaleLowerCase(),
    })),
    [rows, baseline],
  )
  const missingBaselineCount = useMemo(
    () => preparedSearchRows.reduce((count, item) => count + (item.isMissingBaseline ? 1 : 0), 0),
    [preparedSearchRows],
  )
  const missingDraftRows = useMemo(
    () => (suggestionKind
      ? rows.filter(row => values[row.key].trim() === '')
      : []),
    [rows, suggestionKind, values],
  )
  const rowsJson = useMemo(
    () => buildPayload(changedRows, values),
    [buildPayload, changedRows, values],
  )
  const normalizedQuery = deferredQuery.trim().toLocaleLowerCase()
  const visibleRows = useMemo(
    () => preparedSearchRows
      .filter(item =>
        (!missingOnly || item.isMissingBaseline)
        && (!normalizedQuery || item.searchText.includes(normalizedQuery)),
      )
      .map(item => item.row),
    [preparedSearchRows, missingOnly, normalizedQuery],
  )

  const [state, action, pending] = useActionState(async (previous: FormState, data: FormData) => {
    if (changedRows.length === 0)
      return previous
    // 批量接口逐行 upsert；只提交已编辑行，空字符串仍表示显式删除。
    const submitted = Object.fromEntries(changedRows.map(row => [row.key, values[row.key]]))
    let result: FormState
    try {
      result = await formAction(previous, data)
    }
    catch (error) {
      return {
        status: 'error' as const,
        message: error instanceof Error
          ? error.message
          : errorFallback,
      }
    }
    if (result.status === 'success') {
      setSaved(current => ({
        rows: latestRowsRef.current,
        values: {
          ...(current.rows === latestRowsRef.current
            ? current.values
            : {}),
          ...submitted,
        },
      }))
      setDrafts((current) => {
        const next = { ...current }
        for (const [key, value] of Object.entries(submitted)) {
          if (next[key] === value)
            delete next[key]
        }
        return next
      })
      for (const key of Object.keys(submitted)) {
        const nextSeq = (rowRequestSeqRef.current.get(key) ?? 0) + 1
        rowRequestSeqRef.current.set(key, nextSeq)
        const controller = rowControllersRef.current.get(key)
        if (controller) {
          rowControllersRef.current.delete(key)
          activeControllersRef.current.delete(controller)
          controller.abort()
        }
      }
      setSuggestingKeys((current) => {
        const next = { ...current }
        let changed = false
        for (const key of Object.keys(submitted)) {
          if (Object.hasOwn(next, key)) {
            delete next[key]
            changed = true
          }
        }
        return changed
          ? next
          : current
      })
      setSuggestions((current) => {
        const next = { ...current }
        for (const key of Object.keys(submitted)) {
          delete next[key]
        }
        return next
      })
      setOpenPopoverKey(current => (current && Object.hasOwn(submitted, current)
        ? null
        : current))
      notifyDataUpdate()
      markPendingRebuild()
      onSaved?.()
    }
    return result
  }, INITIAL_FORM_STATE)

  const suggestionsRef = useRef(suggestions)
  const suggestingKeysRef = useRef(suggestingKeys)
  const suggestGuardRef = useRef({ isLoading, isUnavailable, pending })
  useLayoutEffect(() => {
    suggestionsRef.current = suggestions
    suggestingKeysRef.current = suggestingKeys
    suggestGuardRef.current = { isLoading, isUnavailable, pending }
  }, [
    isLoading,
    isUnavailable,
    pending,
    suggestingKeys,
    suggestions,
  ])

  const cancelRowSuggestionRequest = useCallback((rowKey: string) => {
    const nextSeq = (rowRequestSeqRef.current.get(rowKey) ?? 0) + 1
    rowRequestSeqRef.current.set(rowKey, nextSeq)
    const controller = rowControllersRef.current.get(rowKey)
    if (controller) {
      rowControllersRef.current.delete(rowKey)
      activeControllersRef.current.delete(controller)
      controller.abort()
    }
    setSuggestingKeys((current) => {
      if (!current[rowKey]) {
        return current
      }
      const next = { ...current }
      delete next[rowKey]
      return next
    })
  }, [])

  const handleDraftChange = useCallback((rowKey: string, value: string) => {
    setDrafts(current => ({ ...current, [rowKey]: value }))
  }, [])

  const handlePopoverOpenChange = useCallback((rowKey: string, nextOpen: boolean) => {
    if (!nextOpen) {
      cancelRowSuggestionRequest(rowKey)
    }
    setOpenPopoverKey(nextOpen
      ? rowKey
      : null)
  }, [cancelRowSuggestionRequest])

  const handleSuggestRow = useCallback(async (rowKey: string) => {
    const { isLoading: loadingNow, isUnavailable: unavailableNow, pending: pendingNow } = suggestGuardRef.current
    if (!suggestionKind || loadingNow || unavailableNow || pendingNow || suggestingKeysRef.current[rowKey]) {
      return
    }

    const requestSeq = (rowRequestSeqRef.current.get(rowKey) ?? 0) + 1
    rowRequestSeqRef.current.set(rowKey, requestSeq)
    const controller = new AbortController()
    activeControllersRef.current.add(controller)
    rowControllersRef.current.set(rowKey, controller)
    setSuggestingKeys(current => ({ ...current, [rowKey]: true }))
    setSuggestError(null)

    const isStale = () => controller.signal.aborted || rowRequestSeqRef.current.get(rowKey) !== requestSeq

    try {
      const response = await suggestAdminAliases(suggestionKind, [rowKey], controller.signal)
      if (isStale()) {
        return
      }
      const matched = response.suggestions.find(item => item.term === rowKey) ?? response.suggestions[0]
      if (!matched) {
        return
      }

      if (matched.aliases.length === 0) {
        setSuggestions((current) => {
          const next = { ...current }
          delete next[rowKey]
          return next
        })
        setOpenPopoverKey(current => (current === rowKey
          ? null
          : current))
        toast.push({
          id: `alias-suggest:${rowKey}`,
          tone: 'neutral',
          message: matched.reason
            ? `${rowKey}: No alias suggested (${matched.reason}).`
            : `${rowKey}: No alias suggested.`,
        })
        return
      }

      if (!hasNewSuggestedAliases(valuesRef.current[rowKey] ?? '', matched.aliases, suggestionKind)) {
        setSuggestions((current) => {
          const next = { ...current }
          delete next[rowKey]
          return next
        })
        setOpenPopoverKey(current => (current === rowKey
          ? null
          : current))
        toast.push({
          id: `alias-suggest:${rowKey}`,
          tone: 'neutral',
          message: `${rowKey} already includes ${matched.aliases.join(', ')}.`,
        })
        return
      }

      setSuggestions(current => ({
        ...current,
        [rowKey]: {
          item: matched,
          notice: response.notice,
        },
      }))
      setOpenPopoverKey(rowKey)
    }
    catch (error) {
      if (isStale()) {
        return
      }
      setSuggestError(error instanceof Error
        ? error.message
        : 'Unable to generate alias suggestion.')
    }
    finally {
      activeControllersRef.current.delete(controller)
      if (rowControllersRef.current.get(rowKey) === controller) {
        rowControllersRef.current.delete(rowKey)
      }
      if (!isStale()) {
        setSuggestingKeys((current) => {
          const next = { ...current }
          delete next[rowKey]
          return next
        })
      }
    }
  }, [suggestionKind, toast])

  const handleAcceptSuggestion = useCallback((rowKey: string) => {
    cancelRowSuggestionRequest(rowKey)
    if (!suggestionKind) {
      return
    }
    const entry = suggestionsRef.current[rowKey]
    if (!entry || entry.item.aliases.length === 0) {
      return
    }
    const nextValue = mergeSuggestedAliases(valuesRef.current[rowKey] ?? '', entry.item.aliases, suggestionKind)
    setDrafts(current => ({ ...current, [rowKey]: nextValue }))
    setSuggestions((current) => {
      const next = { ...current }
      delete next[rowKey]
      return next
    })
    setOpenPopoverKey(null)
  }, [cancelRowSuggestionRequest, suggestionKind])

  const handleDismissSuggestion = useCallback((rowKey: string) => {
    cancelRowSuggestionRequest(rowKey)
    setSuggestions((current) => {
      const next = { ...current }
      delete next[rowKey]
      return next
    })
    setOpenPopoverKey(current => (current === rowKey
      ? null
      : current))
  }, [cancelRowSuggestionRequest])

  function handleApplyBatchSuggestions(entries: Array<{ key: string, aliases: string[] }>) {
    if (!suggestionKind || entries.length === 0) {
      return
    }
    for (const { key } of entries) {
      cancelRowSuggestionRequest(key)
    }
    setDrafts((current) => {
      const next = { ...current }
      for (const { key, aliases } of entries) {
        const existing = next[key] ?? baseline[key] ?? ''
        next[key] = mergeSuggestedAliases(existing, aliases, suggestionKind)
      }
      return next
    })
    setSuggestions((current) => {
      const next = { ...current }
      for (const { key } of entries) {
        delete next[key]
      }
      return next
    })
  }

  return (
    <form action={action} className="min-w-0 rounded-xl border border-gray-200 bg-card text-sm text-card-foreground dark:border-gray-800" aria-busy={isLoading || pending}>
      <input type="hidden" name="rowsJson" value={rowsJson} />
      <h2 className="sr-only">{title}</h2>

      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2.5 rounded-t-xl border-b border-gray-200/80 bg-white/85 px-4 py-3 backdrop-blur-xl sm:px-6 dark:border-gray-800 dark:bg-card/85">
        <div className="flex w-full max-w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
          <SearchInput
            id={`${id}-filter`}
            label={`Filter ${title.toLowerCase()}`}
            value={query}
            onValueChange={setQuery}
            disabled={isLoading || isUnavailable}
            placeholder={`Filter ${columnHeader.toLowerCase()} or alias`}
            className="w-full min-w-0 sm:w-56"
          />
          <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-start">
            <ToggleGroup
              variant="segmented"
              size="sm"
              aria-label="Filter entries"
              value={[
                missingOnly
                  ? 'missing'
                  : 'all',
              ]}
              onValueChange={(next) => {
                if (next.length > 0)
                  setMissingOnly(next[0] === 'missing')
              }}
              disabled={isLoading || isUnavailable}
              className="flex-wrap"
            >
              <Toggle value="all">All</Toggle>
              <Toggle value="missing" className="tabular-nums">
                {isLoading || isUnavailable
                  ? 'Missing'
                  : `Missing (${missingBaselineCount})`}
              </Toggle>
            </ToggleGroup>
            <span className="tabular-nums text-caption text-gray-500 dark:text-gray-400" aria-live="polite">
              {changedRows.length > 0
                ? `${changedRows.length} unsaved`
                : isLoading || isUnavailable
                  ? '— entries'
                  : `${visibleRows.length} of ${rows.length} entries`}
            </span>
          </div>
        </div>

        <div className="flex w-full max-w-full flex-wrap items-center gap-2 sm:w-auto">
          {suggestionKind && (
            <Button
              ref={suggestMissingButtonRef}
              type="button"
              variant="secondary"
              onMouseEnter={() => void aliasSuggestionsDialogLoader.load().catch(() => {})}
              onFocus={() => void aliasSuggestionsDialogLoader.load().catch(() => {})}
              onClick={() => {
                batchSessionIdRef.current += 1
                setBatchSession({
                  id: batchSessionIdRef.current,
                  targets: missingDraftRows.map(row => row.key),
                  currentValues: { ...values },
                })
                setBatchDialogOpen(true)
              }}
              disabled={pending || isLoading || isUnavailable || missingDraftRows.length === 0}
              className="grow tabular-nums sm:grow-0"
            >
              <IconSparkles className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />
              <span>{`Suggest missing (${missingDraftRows.length})`}</span>
            </Button>
          )}
          <SubmitButton
            disabled={pending || isLoading || isUnavailable || changedRows.length === 0}
            className="grow sm:grow-0"
          >
            {saveLabel}
          </SubmitButton>
        </div>
      </div>

      <div className="@container/aliases p-4 sm:p-6">
        {isLoading
          ? (
              <div aria-hidden="true" className={ALIAS_GRID_CLASSES}>
                {[0, 1, 2, 3, 4, 5].map(index => (
                  <div key={index} className="border-b border-gray-200 py-3 dark:border-gray-800">
                    <Skeleton animated className="mb-1.5 h-5 w-32 rounded" />
                    <Skeleton animated className="h-9 w-full rounded-lg pointer-coarse:min-h-11" />
                  </div>
                ))}
              </div>
            )
          : isUnavailable
            ? <p className="py-4 text-sm text-gray-500 dark:text-gray-400">Alias data is unavailable. Use the retry notice to load it.</p>
            : visibleRows.length === 0
              ? (
                  <p className="py-4 text-sm text-gray-500 dark:text-gray-400">
                    {rows.length === 0
                      ? emptyMessage
                      : missingOnly && !normalizedQuery
                        ? 'No entries are missing aliases.'
                        : 'No aliases match this filter.'}
                  </p>
                )
              : (
                  <div className={ALIAS_GRID_CLASSES}>
                    {visibleRows.map(row => (
                      <AliasRowItem
                        key={row.key}
                        rowKey={row.key}
                        count={row.count}
                        inputId={`${id}-${encodeURIComponent(row.key)}`}
                        value={values[row.key]}
                        isDirty={values[row.key] !== baseline[row.key]}
                        placeholder={placeholder}
                        disabled={pending}
                        showSuggestionControl={Boolean(suggestionKind)}
                        suggestion={suggestions[row.key]}
                        isPopoverOpen={openPopoverKey === row.key}
                        isSuggesting={Boolean(suggestingKeys[row.key])}
                        onDraftChange={handleDraftChange}
                        onPopoverOpenChange={handlePopoverOpenChange}
                        onRequestSuggest={handleSuggestRow}
                        onAcceptSuggestion={handleAcceptSuggestion}
                        onDismissSuggestion={handleDismissSuggestion}
                      />
                    ))}
                  </div>
                )}
      </div>

      {(() => {
        const AliasSuggestionsDialog = aliasSuggestionsDialogLoader.cache.Component
        if (!suggestionKind || !batchSession || !hasOpenedBatchDialog || !batchDialogLoad.isLoaded || !AliasSuggestionsDialog) {
          return null
        }
        return (
          <AliasSuggestionsDialog
            open={batchDialogOpen}
            onOpenChange={setBatchDialogOpen}
            kind={suggestionKind}
            session={batchSession}
            onApply={handleApplyBatchSuggestions}
            returnFocusRef={suggestMissingButtonRef}
          />
        )
      })()}

      {batchDialogOpen && batchDialogLoad.error !== null && (
        <FloatingNotice
          tone="error"
          onDismiss={() => {
            batchDialogLoad.clearError()
            setBatchDialogOpen(false)
          }}
        >
          <p className="text-inherit">Could not load the suggestion review dialog. Try again.</p>
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={batchDialogLoad.retry}
            className="mt-2 text-inherit decoration-current/60 pointer-coarse:min-h-11"
          >
            Try again
          </Button>
        </FloatingNotice>
      )}

      {suggestError && (
        <FloatingNotice tone="error" onDismiss={() => setSuggestError(null)}>
          {suggestError}
        </FloatingNotice>
      )}
      <FormStatusIndicator status={state.status} message={state.message} successLabel={`${title} saved`} errorFallback={errorFallback} />
    </form>
  )
}

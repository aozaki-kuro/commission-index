import type { AliasSuggestionItem, AliasSuggestionKind, AliasSuggestionSource } from '@commission-index/domain'
import type { FormState } from '../lib/formState'
import { normalizeAliases, normalizeKeywordAliases } from '@commission-index/domain'
import { IconSparkles, IconX } from '@tabler/icons-react'
import { useActionState, useEffect, useId, useRef, useState } from 'react'
import { adminSurfaceStyles, buttonStyles, formControlStyles } from '../app/ui'
import { suggestAdminAliases } from '../lib/adminApi'
import { notifyDataUpdate } from '../lib/dataUpdateSignal'
import { INITIAL_FORM_STATE } from '../lib/formState'
import { markPendingRebuild } from '../lib/pendingRebuildSignal'
import { FormStatusIndicator } from './FormStatusIndicator'
import { SubmitButton } from './SubmitButton'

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

const SUGGEST_BATCH_CHUNK_SIZE = 5
const ALIAS_GRID_CLASSES = 'grid grid-cols-1 gap-x-6 @min-[54rem]/aliases:grid-cols-2 @min-[82rem]/aliases:grid-cols-3'

const SUGGESTION_SOURCE_LABELS: Record<AliasSuggestionSource, string> = {
  link_handle: 'Link handle',
  kana: 'Kana reading',
  web_search: 'Web search',
  llm: 'Model (no web search)',
  none: 'No alias suggested',
}

function mergeSuggestedAliases(currentValue: string, incoming: string[], kind: AliasSuggestionKind): string {
  const merged = kind === 'creator'
    ? normalizeAliases([
        ...normalizeAliases(currentValue),
        ...incoming,
      ])
    : normalizeKeywordAliases([
        ...normalizeKeywordAliases(currentValue),
        ...incoming,
      ])
  return merged.join(', ')
}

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
  const [query, setQuery] = useState('')
  const [missingOnly, setMissingOnly] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<{ rows: AliasRow[], values: Record<string, string> }>({ rows, values: {} })
  const [suggestions, setSuggestions] = useState<Record<string, AliasSuggestionItem>>({})
  const [suggestingKeys, setSuggestingKeys] = useState<Record<string, boolean>>({})
  const [batchProgress, setBatchProgress] = useState<{ done: number, total: number } | null>(null)
  const [suggestionNotice, setSuggestionNotice] = useState<{ tone: 'info' | 'error', message: string } | null>(null)

  const latestRowsRef = useRef(rows)
  latestRowsRef.current = rows
  const activeControllersRef = useRef<Set<AbortController>>(new Set())

  useEffect(() => {
    const controllers = activeControllersRef.current
    return () => {
      for (const controller of controllers) {
        controller.abort()
      }
      controllers.clear()
    }
  }, [])

  const baseline = Object.fromEntries(rows.map(row => [
    row.key,
    saved.rows === rows && Object.hasOwn(saved.values, row.key)
      ? saved.values[row.key]
      : row.initialValue,
  ]))
  const values = {
    ...baseline,
    ...drafts,
  }
  const changedRows = rows.filter(row => values[row.key] !== baseline[row.key])
  const missingBaselineCount = rows.filter(row => baseline[row.key].trim() === '').length
  const missingDraftRows = rows.filter(row => values[row.key].trim() === '')
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const visibleRows = rows.filter(row =>
    (!missingOnly || baseline[row.key].trim() === '')
    && `${row.key} ${baseline[row.key]}`.toLocaleLowerCase().includes(normalizedQuery),
  )

  const isBatchRunning = batchProgress !== null
  const activeSuggestCount = Object.keys(suggestingKeys).length
  const rowKeys = new Set(rows.map(row => row.key))
  const activeSuggestions = Object.entries(suggestions).filter(([key]) => rowKeys.has(key))
  const actionableSuggestions = activeSuggestions.filter(([, item]) => item.aliases.length > 0)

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
      setSuggestions((current) => {
        const next = { ...current }
        for (const key of Object.keys(submitted)) {
          delete next[key]
        }
        return next
      })
      notifyDataUpdate()
      markPendingRebuild()
      onSaved?.()
    }
    return result
  }, INITIAL_FORM_STATE)

  async function handleSuggestRow(rowKey: string) {
    if (!suggestionKind || isLoading || isUnavailable || pending || isBatchRunning || suggestingKeys[rowKey]) {
      return
    }

    const controller = new AbortController()
    activeControllersRef.current.add(controller)
    setSuggestingKeys(current => ({ ...current, [rowKey]: true }))

    try {
      const response = await suggestAdminAliases(suggestionKind, [rowKey], controller.signal)
      const matched = response.suggestions.find(item => item.term === rowKey) ?? response.suggestions[0]
      if (matched) {
        setSuggestions(current => ({ ...current, [rowKey]: matched }))
      }
      setSuggestionNotice(response.notice
        ? { tone: 'info', message: response.notice }
        : null)
    }
    catch (error) {
      if (controller.signal.aborted) {
        return
      }
      setSuggestionNotice({
        tone: 'error',
        message: error instanceof Error
          ? error.message
          : 'Unable to generate alias suggestion.',
      })
    }
    finally {
      activeControllersRef.current.delete(controller)
      setSuggestingKeys((current) => {
        const next = { ...current }
        delete next[rowKey]
        return next
      })
    }
  }

  async function handleSuggestMissing() {
    if (!suggestionKind || isLoading || isUnavailable || pending || isBatchRunning || activeSuggestCount > 0) {
      return
    }

    const targets = missingDraftRows.map(row => row.key)
    if (targets.length === 0) {
      return
    }

    const controller = new AbortController()
    activeControllersRef.current.add(controller)
    setBatchProgress({ done: 0, total: targets.length })
    setSuggestionNotice(null)

    let doneCount = 0
    let latestInfoNotice: string | null = null

    try {
      for (let offset = 0; offset < targets.length; offset += SUGGEST_BATCH_CHUNK_SIZE) {
        const chunk = targets.slice(offset, offset + SUGGEST_BATCH_CHUNK_SIZE)
        setSuggestingKeys((current) => {
          const next = { ...current }
          for (const key of chunk) {
            next[key] = true
          }
          return next
        })

        const response = await suggestAdminAliases(suggestionKind, chunk, controller.signal)
        const mapped: Record<string, AliasSuggestionItem> = {}
        for (const key of chunk) {
          const found = response.suggestions.find(item => item.term === key)
          if (found) {
            mapped[key] = found
          }
        }
        setSuggestions(current => ({
          ...current,
          ...mapped,
        }))
        if (response.notice) {
          latestInfoNotice = response.notice
        }

        setSuggestingKeys((current) => {
          const next = { ...current }
          for (const key of chunk) {
            delete next[key]
          }
          return next
        })

        doneCount += chunk.length
        setBatchProgress({ done: doneCount, total: targets.length })
      }

      setSuggestionNotice(latestInfoNotice
        ? { tone: 'info', message: latestInfoNotice }
        : null)
    }
    catch (error) {
      if (controller.signal.aborted) {
        return
      }
      const message = error instanceof Error
        ? error.message
        : 'Unable to generate alias suggestions.'
      setSuggestionNotice({
        tone: 'error',
        message: doneCount > 0
          ? `Stopped after partial suggestions: ${message}`
          : message,
      })
    }
    finally {
      activeControllersRef.current.delete(controller)
      setSuggestingKeys({})
      setBatchProgress(null)
    }
  }

  function handleAcceptSuggestion(rowKey: string) {
    if (!suggestionKind) {
      return
    }
    const item = suggestions[rowKey]
    if (!item || item.aliases.length === 0) {
      return
    }
    const nextValue = mergeSuggestedAliases(values[rowKey] ?? '', item.aliases, suggestionKind)
    setDrafts(current => ({ ...current, [rowKey]: nextValue }))
    setSuggestions((current) => {
      const next = { ...current }
      delete next[rowKey]
      return next
    })
  }

  function handleDismissSuggestion(rowKey: string) {
    setSuggestions((current) => {
      const next = { ...current }
      delete next[rowKey]
      return next
    })
  }

  function handleAcceptAllSuggestions() {
    if (!suggestionKind || actionableSuggestions.length === 0) {
      return
    }
    setDrafts((current) => {
      const next = { ...current }
      for (const [key, item] of actionableSuggestions) {
        const existing = next[key] ?? baseline[key] ?? ''
        next[key] = mergeSuggestedAliases(existing, item.aliases, suggestionKind)
      }
      return next
    })
    setSuggestions((current) => {
      const next = { ...current }
      for (const [key] of actionableSuggestions) {
        delete next[key]
      }
      return next
    })
  }

  function handleDismissAllSuggestions() {
    setSuggestions({})
    setSuggestionNotice(null)
  }

  return (
    <form action={action} className={`${adminSurfaceStyles} space-y-4 min-w-0`} aria-busy={isLoading || pending}>
      <input type="hidden" name="rowsJson" value={buildPayload(changedRows, values)} />
      <h2 className="sr-only">{title}</h2>

      <div className="admin-glass sticky top-3 z-10 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-gray-200 px-3.5 py-2.5 shadow-sm dark:border-gray-800">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <label htmlFor={`${id}-filter`} className="sr-only">
            {`Filter ${title.toLowerCase()}`}
          </label>
          <input
            id={`${id}-filter`}
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            disabled={isLoading || isUnavailable}
            placeholder={`Filter ${columnHeader.toLowerCase()} or alias`}
            className={`${formControlStyles} min-w-0 sm:w-56`}
          />
          <div role="group" aria-label="Filter entries" className="inline-flex flex-wrap items-center gap-1">
            <button
              type="button"
              aria-pressed={!missingOnly}
              disabled={isLoading || isUnavailable}
              onClick={() => setMissingOnly(false)}
              className={buttonStyles.ghostToggle}
            >
              All
            </button>
            <button
              type="button"
              aria-pressed={missingOnly}
              disabled={isLoading || isUnavailable}
              onClick={() => setMissingOnly(true)}
              className={`${buttonStyles.ghostToggle} tabular-nums`}
            >
              {isLoading || isUnavailable
                ? 'Missing'
                : `Missing (${missingBaselineCount})`}
            </button>
          </div>
          <span className="tabular-nums text-xs text-gray-500 dark:text-gray-400" aria-live="polite">
            {changedRows.length > 0
              ? `${changedRows.length} unsaved`
              : isLoading || isUnavailable
                ? '— entries'
                : `${visibleRows.length} of ${rows.length} entries`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {suggestionKind && (
            <button
              type="button"
              onClick={handleSuggestMissing}
              disabled={pending || isLoading || isUnavailable || isBatchRunning || activeSuggestCount > 0 || missingDraftRows.length === 0}
              className={`${buttonStyles.secondary} tabular-nums`}
            >
              <IconSparkles className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />
              <span>
                {isBatchRunning && batchProgress
                  ? `Suggesting ${batchProgress.done}/${batchProgress.total}…`
                  : `Suggest missing (${missingDraftRows.length})`}
              </span>
            </button>
          )}
          <fieldset disabled={pending || isLoading || isUnavailable || changedRows.length === 0} className="min-w-0">
            <SubmitButton>{saveLabel}</SubmitButton>
          </fieldset>
        </div>
      </div>

      {(activeSuggestions.length > 0 || suggestionNotice !== null) && (
        <div
          role={suggestionNotice?.tone === 'error'
            ? 'alert'
            : 'status'}
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${suggestionNotice?.tone === 'error'
            ? 'border-red-200 bg-red-50/70 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
            : 'border-gray-200 bg-gray-50/80 text-gray-700 dark:border-gray-800 dark:bg-gray-900/60 dark:text-gray-300'}`}
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            {suggestionNotice && <p className="font-medium text-inherit">{suggestionNotice.message}</p>}
            {activeSuggestions.length > 0 && (
              <p className="tabular-nums text-gray-600 dark:text-gray-400">
                {actionableSuggestions.length > 0
                  ? `${actionableSuggestions.length} ${actionableSuggestions.length === 1
                    ? 'suggestion'
                    : 'suggestions'} ready to review`
                  : `${activeSuggestions.length} checked, no aliases needed`}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {actionableSuggestions.length > 0 && (
              <button
                type="button"
                onClick={handleAcceptAllSuggestions}
                disabled={pending}
                className={buttonStyles.secondary}
              >
                Accept all
              </button>
            )}
            <button
              type="button"
              onClick={handleDismissAllSuggestions}
              disabled={pending}
              className={buttonStyles.ghost}
            >
              {activeSuggestions.length > 0
                ? 'Dismiss all'
                : 'Dismiss'}
            </button>
          </div>
        </div>
      )}

      <div className="@container/aliases">
        {isLoading
          ? (
              <div aria-hidden="true" className={`${ALIAS_GRID_CLASSES} py-1`}>
                {[0, 1, 2, 3, 4, 5].map(index => (
                  <div key={index} className="border-b border-gray-200 py-3 dark:border-gray-800">
                    <div className="mb-2 h-4 w-32 rounded bg-gray-100 motion-safe:animate-pulse dark:bg-gray-800" />
                    <div className="h-11 rounded-md bg-gray-100 motion-safe:animate-pulse dark:bg-gray-800" />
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
                    {visibleRows.map((row) => {
                      const inputId = `${id}-${encodeURIComponent(row.key)}`
                      const suggestion = suggestions[row.key]
                      const isSuggestingRow = Boolean(suggestingKeys[row.key])
                      const isDirty = values[row.key] !== baseline[row.key]

                      return (
                        <div key={row.key} className="min-w-0 scroll-mt-48 border-b border-gray-200 py-3 md:scroll-mt-28 dark:border-gray-800">
                          <div className="mb-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
                            <label htmlFor={inputId} className="min-w-0 text-sm font-medium [overflow-wrap:anywhere] text-gray-900 dark:text-gray-100">
                              {row.key}
                              <span className="sr-only"> aliases</span>
                            </label>
                            <span className="shrink-0 tabular-nums text-xs text-gray-500 dark:text-gray-400">
                              {row.count}
                              {' '}
                              {row.count === 1
                                ? 'work'
                                : 'works'}
                            </span>
                          </div>

                          <div className="flex min-w-0 items-center gap-1.5">
                            <div className="relative min-w-0 flex-1">
                              <input
                                id={inputId}
                                type="text"
                                value={values[row.key]}
                                disabled={pending}
                                onChange={event => setDrafts(current => ({ ...current, [row.key]: event.target.value }))}
                                className={`${formControlStyles} min-w-0 scroll-mt-48 pr-8 md:scroll-mt-28`}
                                placeholder={placeholder}
                              />
                              {isDirty && (
                                <span className="pointer-events-none absolute top-1/2 right-3 size-1.5 -translate-y-1/2 rounded-full bg-amber-600 dark:bg-amber-400" title="Unsaved change">
                                  <span className="sr-only">Unsaved change</span>
                                </span>
                              )}
                            </div>
                            {suggestionKind && (
                              <button
                                type="button"
                                onClick={() => handleSuggestRow(row.key)}
                                disabled={pending || isBatchRunning || isSuggestingRow}
                                aria-label={`Suggest alias for ${row.key}`}
                                title={`Suggest alias for ${row.key}`}
                                className={`${buttonStyles.icon} size-11 border border-gray-300 dark:border-gray-700`}
                              >
                                <IconSparkles
                                  className={`size-4 ${isSuggestingRow
                                    ? 'motion-safe:animate-pulse'
                                    : ''}`}
                                  stroke={1.8}
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                          </div>

                          {suggestion && (
                            <div className="mt-2 rounded-md border border-gray-200 bg-gray-50/80 px-3 py-2 text-xs dark:border-gray-800 dark:bg-gray-900/60">
                              {suggestion.aliases.length > 0
                                ? (
                                    <div className="space-y-2">
                                      <div className="min-w-0 space-y-0.5">
                                        <p className="font-medium [overflow-wrap:anywhere] text-gray-900 dark:text-gray-100">
                                          {suggestion.aliases.join(', ')}
                                        </p>
                                        <p className="text-gray-500 [overflow-wrap:anywhere] dark:text-gray-400">
                                          {`${SUGGESTION_SOURCE_LABELS[suggestion.source]} · ${suggestion.reason}`}
                                        </p>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleAcceptSuggestion(row.key)}
                                          disabled={pending}
                                          className={buttonStyles.secondary}
                                        >
                                          Accept
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDismissSuggestion(row.key)}
                                          disabled={pending}
                                          className={buttonStyles.ghost}
                                        >
                                          Dismiss
                                        </button>
                                      </div>
                                    </div>
                                  )
                                : (
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="min-w-0 text-gray-500 [overflow-wrap:anywhere] dark:text-gray-400">
                                        {suggestion.reason
                                          ? `${SUGGESTION_SOURCE_LABELS.none} · ${suggestion.reason}`
                                          : SUGGESTION_SOURCE_LABELS.none}
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => handleDismissSuggestion(row.key)}
                                        disabled={pending}
                                        aria-label={`Dismiss suggestion for ${row.key}`}
                                        title={`Dismiss suggestion for ${row.key}`}
                                        className={`${buttonStyles.icon} -mr-1 size-9 pointer-coarse:size-11`}
                                      >
                                        <IconX className="size-4" stroke={1.8} aria-hidden="true" />
                                      </button>
                                    </div>
                                  )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
      </div>

      <FormStatusIndicator status={state.status} message={state.message} successLabel={`${title} saved`} errorFallback={errorFallback} />
    </form>
  )
}

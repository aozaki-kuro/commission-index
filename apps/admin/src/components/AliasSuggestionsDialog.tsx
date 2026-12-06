import type { AliasSuggestionItem, AliasSuggestionKind } from '@commission-index/domain'
import type { RefObject } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buttonStyles } from '../app/ui'
import { useToast } from '../hooks/useToast'
import { suggestAdminAliases } from '../lib/adminApi'
import {
  hasNewSuggestedAliases,
  SUGGEST_BATCH_CHUNK_SIZE,
  SUGGESTION_SOURCE_LABELS,
} from './aliasSuggestionUtils'
import { DialogNoticeSlot, FloatingNotice } from './FloatingNotice'
import {
  Dialog,
  DialogClose,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'

export interface AliasSuggestionBatchSession {
  id: number
  targets: string[]
  currentValues: Record<string, string>
}

interface AliasSuggestionsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: AliasSuggestionKind
  session: AliasSuggestionBatchSession
  onApply: (entries: Array<{ key: string, aliases: string[] }>) => void
  returnFocusRef?: RefObject<HTMLButtonElement | null>
}

export function AliasSuggestionsDialog({
  open,
  onOpenChange,
  kind,
  session,
  onApply,
  returnFocusRef,
}: AliasSuggestionsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="h-[min(42rem,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)]"
        onCloseAutoFocus={(event) => {
          if (returnFocusRef?.current) {
            event.preventDefault()
            returnFocusRef.current.focus()
          }
        }}
      >
        <AliasSuggestionsDialogBody
          key={session.id}
          open={open}
          onOpenChange={onOpenChange}
          kind={kind}
          session={session}
          onApply={onApply}
        />
      </DialogContent>
    </Dialog>
  )
}

function AliasSuggestionsDialogBody({
  open,
  onOpenChange,
  kind,
  session,
  onApply,
}: Omit<AliasSuggestionsDialogProps, 'returnFocusRef'>) {
  const toast = useToast()
  const [resultsByTerm, setResultsByTerm] = useState<Record<string, AliasSuggestionItem>>({})
  const [selectedTerms, setSelectedTerms] = useState<Set<string>>(() => new Set())
  const [progress, setProgress] = useState<{ done: number, total: number } | null>(() =>
    session.targets.length > 0
      ? { done: 0, total: session.targets.length }
      : null,
  )
  const [infoNotice, setInfoNotice] = useState<string | null>(null)
  const [errorNotice, setErrorNotice] = useState<string | null>(null)
  const retryControllerRef = useRef<AbortController | null>(null)

  const runChunks = useCallback(async (
    pendingTerms: string[],
    totalTargets: number,
    initialDone: number,
    signal: AbortSignal,
  ) => {
    let doneCount = initialDone

    try {
      for (let offset = 0; offset < pendingTerms.length; offset += SUGGEST_BATCH_CHUNK_SIZE) {
        if (signal.aborted) {
          return
        }

        const chunk = pendingTerms.slice(offset, offset + SUGGEST_BATCH_CHUNK_SIZE)
        const response = await suggestAdminAliases(kind, chunk, signal)
        if (signal.aborted) {
          return
        }

        const mapped: Record<string, AliasSuggestionItem> = {}
        const newlyActionable: string[] = []

        for (const term of chunk) {
          const matched = response.suggestions.find(item => item.term === term) ?? {
            term,
            aliases: [],
            source: 'none' as const,
            reason: 'No alias suggested',
          }
          mapped[term] = matched
          if (hasNewSuggestedAliases(session.currentValues[term] ?? '', matched.aliases, kind)) {
            newlyActionable.push(term)
          }
        }

        setResultsByTerm(current => ({
          ...current,
          ...mapped,
        }))
        if (newlyActionable.length > 0) {
          setSelectedTerms(current => new Set([
            ...current,
            ...newlyActionable,
          ]))
        }
        if (response.notice) {
          setInfoNotice(response.notice)
        }

        doneCount += chunk.length
        setProgress({ done: doneCount, total: totalTargets })
      }

      setProgress(null)
    }
    catch (error) {
      if (signal.aborted) {
        return
      }
      setProgress(null)
      const message = error instanceof Error
        ? error.message
        : 'Unable to generate alias suggestions.'
      setErrorNotice(doneCount > 0
        ? `Stopped after partial suggestions: ${message}`
        : message)
    }
  }, [kind, session.currentValues])

  useEffect(() => {
    if (!open || session.targets.length === 0) {
      retryControllerRef.current?.abort()
      return
    }

    const controller = new AbortController()
    void runChunks(session.targets, session.targets.length, 0, controller.signal)

    return () => {
      controller.abort()
      retryControllerRef.current?.abort()
    }
  }, [open, runChunks, session.targets])

  const actionableTerms = useMemo(
    () => session.targets.filter((term) => {
      const item = resultsByTerm[term]
      return Boolean(item && hasNewSuggestedAliases(session.currentValues[term] ?? '', item.aliases, kind))
    }),
    [
      kind,
      resultsByTerm,
      session.currentValues,
      session.targets,
    ],
  )

  const remainingTerms = useMemo(
    () => session.targets.filter(term => !Object.hasOwn(resultsByTerm, term)),
    [resultsByTerm, session.targets],
  )

  const isRunning = progress !== null
  const selectedCount = actionableTerms.filter(term => selectedTerms.has(term)).length
  const allSelected = actionableTerms.length > 0 && selectedCount === actionableTerms.length

  function handleRetryRemaining() {
    if (isRunning || remainingTerms.length === 0) {
      return
    }
    retryControllerRef.current?.abort()
    const controller = new AbortController()
    retryControllerRef.current = controller
    const completedCount = session.targets.length - remainingTerms.length
    setErrorNotice(null)
    setProgress({ done: completedCount, total: session.targets.length })
    void runChunks(remainingTerms, session.targets.length, completedCount, controller.signal)
  }

  function handleToggleTerm(term: string) {
    setSelectedTerms((current) => {
      const next = new Set(current)
      if (next.has(term)) {
        next.delete(term)
      }
      else {
        next.add(term)
      }
      return next
    })
  }

  function handleToggleAll() {
    if (allSelected) {
      setSelectedTerms(new Set())
      return
    }
    setSelectedTerms(new Set(actionableTerms))
  }

  function handleApply() {
    const entries = actionableTerms
      .filter(term => selectedTerms.has(term))
      .map(term => ({
        key: term,
        aliases: resultsByTerm[term]!.aliases,
      }))
    if (entries.length === 0) {
      return
    }
    onApply(entries)
    onOpenChange(false)
    toast.push({
      id: 'alias-suggestions-applied',
      tone: 'success',
      message: `Applied ${entries.length} ${entries.length === 1
        ? 'suggestion'
        : 'suggestions'} to drafts.`,
    })
  }

  const dialogTitle = kind === 'creator'
    ? 'Suggest missing creator aliases'
    : 'Suggest missing keyword aliases'

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-base font-semibold text-gray-900 dark:text-gray-100">
          {dialogTitle}
        </DialogTitle>
        <DialogCloseButton />
      </DialogHeader>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <div className="shrink-0 space-y-3 border-b border-gray-200 px-5 py-4 dark:border-gray-800">
          <DialogDescription>
            Review suggested aliases before adding them to your unsaved drafts.
          </DialogDescription>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="tabular-nums text-sm font-medium text-gray-700 dark:text-gray-200" aria-live="polite">
              {isRunning && progress
                ? `Checking ${progress.done} of ${progress.total}…`
                : `${selectedCount} of ${actionableTerms.length} selected`}
            </p>
            {actionableTerms.length > 1 && (
              <button
                type="button"
                onClick={handleToggleAll}
                className={buttonStyles.ghost}
              >
                {allSelected
                  ? 'Clear'
                  : 'Select all'}
              </button>
            )}
          </div>
        </div>

        <section aria-label="Alias suggestion preview" className="min-h-24 flex-1 px-5 py-4">
          <div className="divide-y divide-gray-200 dark:divide-gray-800">
            {session.targets.map((term) => {
              const item = resultsByTerm[term]
              const isActionable = Boolean(
                item && hasNewSuggestedAliases(session.currentValues[term] ?? '', item.aliases, kind),
              )

              if (!item) {
                return (
                  <div key={term} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere] text-gray-700 dark:text-gray-300">
                      {term}
                    </span>
                    <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                      Checking…
                    </span>
                  </div>
                )
              }

              if (isActionable) {
                return (
                  <div key={term} className="py-3 first:pt-0 last:pb-0">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selectedTerms.has(term)}
                        onChange={() => handleToggleTerm(term)}
                        className="mt-1 size-4 shrink-0 rounded border-gray-300 accent-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 dark:border-gray-700 dark:accent-gray-100"
                      />
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span className="block text-sm font-medium [overflow-wrap:anywhere] text-gray-900 dark:text-gray-100">
                          {term}
                        </span>
                        <span className="block text-sm font-medium [overflow-wrap:anywhere] text-emerald-700 dark:text-emerald-300">
                          {item.aliases.join(', ')}
                        </span>
                        <span className="block text-xs [overflow-wrap:anywhere] text-gray-500 dark:text-gray-400">
                          {`${SUGGESTION_SOURCE_LABELS[item.source]} · ${item.reason}`}
                        </span>
                      </span>
                    </label>
                  </div>
                )
              }

              return (
                <div key={term} className="space-y-0.5 py-3 first:pt-0 last:pb-0">
                  <p className="text-sm font-medium [overflow-wrap:anywhere] text-gray-500 dark:text-gray-400">
                    {term}
                  </p>
                  <p className="text-xs [overflow-wrap:anywhere] text-gray-500 dark:text-gray-400">
                    {item.aliases.length > 0
                      ? `Already includes ${item.aliases.join(', ')}`
                      : item.reason
                        ? `${SUGGESTION_SOURCE_LABELS.none} · ${item.reason}`
                        : SUGGESTION_SOURCE_LABELS.none}
                  </p>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      <DialogNoticeSlot />
      {errorNotice && (
        <FloatingNotice tone="error" onDismiss={() => setErrorNotice(null)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{errorNotice}</span>
            {remainingTerms.length > 0 && !isRunning && (
              <button
                type="button"
                onClick={handleRetryRemaining}
                className={buttonStyles.secondary}
              >
                Retry remaining
              </button>
            )}
          </div>
        </FloatingNotice>
      )}
      {!errorNotice && infoNotice && (
        <FloatingNotice tone="neutral" onDismiss={() => setInfoNotice(null)}>
          {infoNotice}
        </FloatingNotice>
      )}

      <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-gray-200 px-5 py-4 dark:border-gray-800">
        <DialogClose asChild>
          <button
            type="button"
            className={`${buttonStyles.secondary} min-w-20 shrink-0`}
          >
            Cancel
          </button>
        </DialogClose>
        <button
          type="button"
          onClick={handleApply}
          disabled={isRunning || selectedCount === 0}
          className={`${buttonStyles.primary} min-w-40 shrink-0 tabular-nums`}
        >
          {`Apply ${selectedCount} ${selectedCount === 1
            ? 'suggestion'
            : 'suggestions'}`}
        </button>
      </footer>
    </>
  )
}

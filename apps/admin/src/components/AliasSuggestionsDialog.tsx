import type { AliasSuggestionItem, AliasSuggestionKind } from '@commission-index/domain'
import type { RefObject } from 'react'
import { Button } from '@commission-index/ui/button'
import { Checkbox } from '@commission-index/ui/checkbox'
import {
  Dialog,
  DialogClose,
  DialogCloseButton,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@commission-index/ui/dialog'
import { Spinner } from '@commission-index/ui/spinner'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { isToastInteraction, useToast } from '../hooks/useToast'
import { suggestAdminAliases } from '../lib/adminApi'
import {
  hasNewSuggestedAliases,
  SUGGEST_BATCH_CHUNK_SIZE,
  SUGGESTION_SOURCE_LABELS,
} from './aliasSuggestionUtils'
import { DialogNoticeSlot, FloatingNotice, FloatingNoticeProvider } from './FloatingNotice'

interface AliasSuggestionBatchSession {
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
    <Dialog
      open={open}
      onOpenChange={(nextOpen, eventDetails) => {
        if (!nextOpen && eventDetails.reason === 'outside-press' && isToastInteraction(eventDetails.event?.target ?? null)) {
          eventDetails.cancel()
          return
        }
        onOpenChange(nextOpen)
      }}
    >
      <DialogContent
        viewportClassName="p-0 sm:p-4"
        className="h-dvh max-h-dvh w-full max-w-none rounded-none border-0 sm:h-[min(42rem,85dvh)] sm:max-h-[85dvh] sm:w-full sm:max-w-2xl sm:rounded-2xl sm:border"
        finalFocus={() => returnFocusRef?.current ?? true}
      >
        <FloatingNoticeProvider local>
          <AliasSuggestionsDialogBody
            key={session.id}
            open={open}
            onOpenChange={onOpenChange}
            kind={kind}
            session={session}
            onApply={onApply}
          />
        </FloatingNoticeProvider>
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
  const checkboxId = useId()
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

  const dialogTitle = kind === 'character'
    ? 'Suggest missing Japanese names'
    : kind === 'creator'
      ? 'Suggest missing creator aliases'
      : 'Suggest missing keyword aliases'

  return (
    <>
      <DialogHeader className="pt-[max(1rem,env(safe-area-inset-top))] sm:pt-4">
        <DialogTitle>
          {dialogTitle}
        </DialogTitle>
        <DialogCloseButton />
      </DialogHeader>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-5 py-3 dark:border-gray-800">
          <p className="tabular-nums text-sm font-medium text-gray-700 dark:text-gray-200" aria-live="polite">
            {isRunning && progress
              ? `Checking ${progress.done} of ${progress.total}…`
              : `${selectedCount} of ${actionableTerms.length} selected`}
          </p>
          {actionableTerms.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleToggleAll}
            >
              {allSelected
                ? 'Clear'
                : 'Select all'}
            </Button>
          )}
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
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-caption text-gray-500 dark:text-gray-400">
                      <Spinner className="size-3.5" />
                      <span>Checking…</span>
                    </span>
                  </div>
                )
              }

              if (isActionable) {
                const termLabelId = `${checkboxId}-${encodeURIComponent(term)}`
                return (
                  <div key={term} className="py-3 first:pt-0 last:pb-0">
                    <label className="flex cursor-pointer items-start gap-3">
                      <Checkbox
                        checked={selectedTerms.has(term)}
                        onCheckedChange={() => handleToggleTerm(term)}
                        aria-labelledby={termLabelId}
                        className="mt-0.5 pointer-coarse:-my-3 pointer-coarse:-ml-3"
                      />
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span id={termLabelId} className="block text-sm font-medium [overflow-wrap:anywhere] text-gray-900 dark:text-gray-100">
                          {term}
                        </span>
                        <span className="block text-sm font-medium [overflow-wrap:anywhere] text-emerald-700 dark:text-emerald-300">
                          {item.aliases.join(', ')}
                        </span>
                        <span className="block text-caption [overflow-wrap:anywhere] text-gray-500 dark:text-gray-400">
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
                  <p className="text-caption [overflow-wrap:anywhere] text-gray-500 dark:text-gray-400">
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
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleRetryRemaining}
              >
                Retry remaining
              </Button>
            )}
          </div>
        </FloatingNotice>
      )}
      {!errorNotice && infoNotice && (
        <FloatingNotice tone="neutral" onDismiss={() => setInfoNotice(null)}>
          {infoNotice}
        </FloatingNotice>
      )}

      <DialogFooter className="flex-row flex-wrap items-center justify-end gap-3 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4">
        <DialogClose
          render={<Button type="button" variant="secondary" className="h-auto min-h-9 max-w-full shrink py-1.5 whitespace-normal text-center sm:min-w-20 sm:shrink-0 sm:whitespace-nowrap" />}
        >
          Cancel
        </DialogClose>
        <Button
          type="button"
          variant="default"
          onClick={handleApply}
          disabled={isRunning || selectedCount === 0}
          className="h-auto min-h-9 max-w-full shrink py-1.5 whitespace-normal text-center tabular-nums sm:min-w-40 sm:shrink-0 sm:whitespace-nowrap"
        >
          {`Apply ${selectedCount} ${selectedCount === 1
            ? 'suggestion'
            : 'suggestions'}`}
        </Button>
      </DialogFooter>
    </>
  )
}

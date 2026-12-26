import type { AdminCommissionSearchRow } from '@commission-index/domain'
import type { DialogProps } from '@commission-index/ui/dialog'
import type { RefObject } from 'react'
import { Button } from '@commission-index/ui/button'
import {
  Dialog,
  DialogClose,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@commission-index/ui/dialog'
import { Field, FieldLabel } from '@commission-index/ui/field'
import { Input } from '@commission-index/ui/input'
import { useCallback, useMemo, useState, useTransition } from 'react'
import { useToast } from '../../hooks/useToast'
import { getAdminApiUrl } from '../../lib/adminApi'
import {
  getCommissionAccessibleLabel,
  getCommissionDisplayLabel,
} from '../../lib/commissionPresentation'
import { parseCommissionLinks } from '../../lib/popularCommissions'
import { DialogNoticeSlot, FloatingNotice, FloatingNoticeProvider } from '../FloatingNotice'

interface KeywordReplacePopoverProps {
  commissionSearchRows: AdminCommissionSearchRow[]
  onComplete: () => void
  onOpenChange: (open: boolean) => void
  open: boolean
  returnFocusRef?: RefObject<HTMLElement | null>
}

type DialogOpenChangeHandler = NonNullable<DialogProps['onOpenChange']>

type MatchedCommission = AdminCommissionSearchRow & {
  displayLabel: string
  currentKeyword: string
  newKeyword: string
}

function isToastInteraction(target: EventTarget | null) {
  return target instanceof Element && target.closest('[data-notice-viewport="toast"]') !== null
}

function findMatches(
  rows: AdminCommissionSearchRow[],
  findTerm: string,
): MatchedCommission[] {
  if (!findTerm.trim())
    return []

  const needle = findTerm.trim().toLowerCase()
  const matches: MatchedCommission[] = []

  for (const row of rows) {
    if (!row.keyword)
      continue
    if (row.keyword.toLowerCase().includes(needle)) {
      matches.push({
        ...row,
        displayLabel: getCommissionDisplayLabel(row),
        currentKeyword: row.keyword,
        newKeyword: row.keyword,
      })
    }
  }

  return matches
}

function computeReplacement(
  currentKeyword: string,
  findTerm: string,
  replaceTerm: string,
): string {
  // 忽略大小写替换文字，保留其余关键词内容。
  const regex = new RegExp(
    findTerm.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    'gi',
  )
  // A function replacer keeps `$&` / `$$` in the typed text literal.
  const replacement = replaceTerm.trim()
  return currentKeyword.replace(regex, () => replacement)
}

export function KeywordReplacePopover({
  commissionSearchRows,
  onComplete,
  onOpenChange,
  open,
  returnFocusRef,
}: KeywordReplacePopoverProps) {
  const toast = useToast()
  const [findTerm, setFindTerm] = useState('')
  const [replaceTerm, setReplaceTerm] = useState('')
  const [isPending, startTransition] = useTransition()
  const [progress, setProgress] = useState<{ current: number, total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [completedIds, setCompletedIds] = useState<Set<number>>(() => new Set())

  const matches = useMemo(
    () => findMatches(commissionSearchRows, findTerm),
    [commissionSearchRows, findTerm],
  )

  const matchesWithPreview = useMemo(
    () => matches.filter(match => !completedIds.has(match.id)).map(m => ({
      ...m,
      newKeyword: computeReplacement(m.currentKeyword, findTerm, replaceTerm),
    })),
    [
      matches,
      findTerm,
      replaceTerm,
      completedIds,
    ],
  )

  const handleReplaceAll = useCallback(() => {
    if (matchesWithPreview.length === 0)
      return

    setError(null)
    setProgress({ current: 1, total: matchesWithPreview.length })
    startTransition(async () => {
      const savedIds: number[] = []
      const finishPartial = () => {
        setProgress(null)
        if (savedIds.length > 0) {
          setCompletedIds(previous => new Set([
            ...previous,
            ...savedIds,
          ]))
          onComplete()
        }
      }
      for (let i = 0; i < matchesWithPreview.length; i++) {
        const match = matchesWithPreview[i]
        setProgress({ current: i + 1, total: matchesWithPreview.length })

        try {
          const response = await fetch(
            getAdminApiUrl(`/api/admin/commissions/${match.id}`),
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                characterId: match.characterId,
                commissionDate: match.commissionDate,
                creatorName: match.creatorName,
                workGroupId: match.workGroupId,
                partNumber: match.partNumber,
                // Search rows carry the raw D1 JSON string; the PATCH contract is one URL per line.
                links: parseCommissionLinks(match.links).join('\n'),
                design: match.design ?? '',
                description: match.description ?? '',
                keyword: match.newKeyword,
                hidden: match.hidden,
              }),
            },
          )

          if (!response.ok) {
            const body = await response.json().catch(() => ({}))
            setError(`Failed on "${match.displayLabel}" (${match.publicId}): ${(body as { message?: string }).message ?? response.statusText}`)
            finishPartial()
            return
          }
          savedIds.push(match.id)
        }
        catch {
          setError(`Network error on "${match.displayLabel}" (${match.publicId})`)
          finishPartial()
          return
        }
      }

      // 全部成功后关闭；部分成功时保留预览与重试进度。
      setProgress(null)
      setFindTerm('')
      setReplaceTerm('')
      setCompletedIds(new Set())
      onOpenChange(false)
      toast.push({
        id: 'keyword-replace-success',
        tone: 'success',
        message: `Updated ${savedIds.length} ${savedIds.length === 1
          ? 'commission'
          : 'commissions'}.`,
      })
      onComplete()
    })
  }, [
    matchesWithPreview,
    onComplete,
    onOpenChange,
    toast,
  ])

  const handleOpenChange: DialogOpenChangeHandler = (isOpen, eventDetails) => {
    if (!isOpen) {
      if (eventDetails.reason === 'outside-press' && isToastInteraction(eventDetails.event?.target ?? null)) {
        eventDetails.cancel()
        return
      }
      if (isPending) {
        eventDetails.cancel()
        return
      }
    }
    onOpenChange(isOpen)
    if (!isOpen) {
      setFindTerm('')
      setReplaceTerm('')
      setProgress(null)
      setError(null)
      setCompletedIds(new Set())
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="h-[min(42rem,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)]"
        finalFocus={returnFocusRef
          ? () => returnFocusRef.current ?? true
          : undefined}
      >
        <FloatingNoticeProvider local>
          <DialogHeader>
            <DialogTitle>Replace keywords</DialogTitle>
            <DialogCloseButton disabled={isPending} />
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
            <div className="shrink-0 px-5 py-5">
              <DialogDescription>
                Preview changes across commission keywords before saving. Matching ignores letter case.
              </DialogDescription>
              <div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="keyword-replace-find">Find</FieldLabel>
                  <Input
                    id="keyword-replace-find"
                    type="text"
                    value={findTerm}
                    onChange={(event) => {
                      setFindTerm(event.target.value)
                      setCompletedIds(new Set())
                      setError(null)
                    }}
                    disabled={isPending}
                    placeholder="e.g. yukata"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="keyword-replace-with">Replace with</FieldLabel>
                  <Input
                    id="keyword-replace-with"
                    type="text"
                    value={replaceTerm}
                    onChange={(event) => {
                      setReplaceTerm(event.target.value)
                      setCompletedIds(new Set())
                      setError(null)
                    }}
                    disabled={isPending}
                    placeholder="e.g. kimono"
                  />
                </Field>
              </div>
            </div>
            <section aria-label="Replacement preview" className="min-h-24 flex-1 space-y-3 border-t border-gray-200 px-5 py-5 dark:border-gray-800">
              <p className="text-sm font-medium tabular-nums text-gray-700 dark:text-gray-200" aria-live="polite">
                {!findTerm.trim()
                  ? 'Enter text to preview the affected commissions.'
                  : matchesWithPreview.length === 0
                    ? 'No commissions match.'
                    : `${matchesWithPreview.length} commission${matchesWithPreview.length === 1
                      ? ''
                      : 's'} matched`}
              </p>
              <div className="divide-y divide-gray-200 dark:divide-gray-800">
                {matchesWithPreview.map(match => (
                  <article key={match.id} className="min-w-0 py-4 first:pt-0 last:pb-0">
                    <p className="truncate text-sm font-medium text-gray-800 dark:text-gray-100">{match.characterName}</p>
                    <p
                      className="mt-1 truncate text-xs tabular-nums text-gray-500 dark:text-gray-400"
                      title={`Public ID: ${match.publicId}`}
                      aria-label={getCommissionAccessibleLabel(match)}
                    >
                      {match.displayLabel}
                    </p>
                    <dl className="mt-3 grid min-w-0 grid-cols-2 gap-4 text-sm">
                      <div className="min-w-0">
                        <dt className="mb-1 text-xs text-gray-500 dark:text-gray-400">Before</dt>
                        <dd className="break-words text-gray-600 dark:text-gray-300">{match.currentKeyword}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="mb-1 text-xs text-gray-500 dark:text-gray-400">After</dt>
                        <dd className="break-words text-emerald-700 dark:text-emerald-300">{match.newKeyword}</dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            </section>
          </div>
          <DialogNoticeSlot />
          {error && <FloatingNotice tone="error" onDismiss={() => setError(null)}>{error}</FloatingNotice>}
          <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-gray-200 px-5 py-4 dark:border-gray-800">
            <DialogClose
              render={(
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isPending}
                  className="min-w-20 shrink-0"
                />
              )}
            >
              Cancel
            </DialogClose>
            <Button
              type="button"
              onClick={handleReplaceAll}
              disabled={isPending || matchesWithPreview.length === 0 || !replaceTerm.trim()}
              className="min-w-36 shrink-0 tabular-nums"
            >
              {isPending
                ? `Saving ${progress?.current ?? 0}/${progress?.total ?? matchesWithPreview.length}`
                : 'Replace all'}
            </Button>
          </footer>
        </FloatingNoticeProvider>
      </DialogContent>
    </Dialog>
  )
}

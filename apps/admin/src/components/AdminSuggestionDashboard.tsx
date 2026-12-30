import type { DragHandleProps } from '../hooks/useNativeDragReorder'
import { dedupeKeywords, MAX_FEATURED_KEYWORDS, normalizeKeyword, normalizeKeywordKey } from '@commission-index/domain'
import { Badge } from '@commission-index/ui/badge'
import { Button } from '@commission-index/ui/button'
import { Field, FieldLabel, FieldSet } from '@commission-index/ui/field'
import { Input } from '@commission-index/ui/input'
import { Separator } from '@commission-index/ui/separator'
import { Skeleton } from '@commission-index/ui/skeleton'
import { Toggle } from '@commission-index/ui/toggle'
import { IconArrowDown, IconArrowUp, IconGripHorizontal, IconX } from '@tabler/icons-react'
import { useActionState, useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { arrayMove, useNativeDragReorder } from '../hooks/useNativeDragReorder'
import { saveHomeFeaturedKeywordsAction } from '../lib/adminActions'
import { writeCachedAdminJson } from '../lib/adminApi'
import { notifyDataUpdate } from '../lib/dataUpdateSignal'
import { INITIAL_FORM_STATE } from '../lib/formState'
import { markPendingRebuild } from '../lib/pendingRebuildSignal'
import { DropIndicator } from './DropIndicator'
import { FormStatusIndicator } from './FormStatusIndicator'
import { SearchInput } from './SearchInput'
import { SubmitButton } from './SubmitButton'

interface AdminSuggestionDashboardProps {
  featuredKeywords: string[]
  keywordOptions: string[]
  isReady?: boolean
  isLoading?: boolean
}

const labelStyles = 'block text-sm font-semibold text-gray-900 dark:text-gray-100'

interface KeywordItemProps {
  dragHandleProps: DragHandleProps
  isDragging: boolean
  keyword: string
  index: number
  count: number
  onRemove: (keyword: string) => void
  onMove: (keyword: string, index: number, direction: MoveDirection, button: HTMLButtonElement) => void
}

type MoveDirection = 'up' | 'down'

function KeywordItem({ dragHandleProps, isDragging, keyword, index, count, onRemove, onMove }: KeywordItemProps) {
  return (
    <div className={`flex min-w-0 items-center gap-1 py-1.5 ${isDragging ? 'opacity-55' : ''}`}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="cursor-grab text-gray-500 active:cursor-grabbing max-sm:hidden dark:text-gray-400"
        aria-label={`Drag ${keyword}`}
        {...dragHandleProps}
      >
        <IconGripHorizontal className="size-4" stroke={1.8} aria-hidden="true" />
      </Button>
      <span className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-gray-200" title={keyword}>{keyword}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={index === 0}
        aria-label={`Move ${keyword} up`}
        data-move-keyword={keyword}
        data-move-direction="up"
        className="text-gray-500 dark:text-gray-400"
        onClick={event => onMove(keyword, index, 'up', event.currentTarget)}
      >
        <IconArrowUp className="size-4" stroke={1.8} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={index === count - 1}
        aria-label={`Move ${keyword} down`}
        data-move-keyword={keyword}
        data-move-direction="down"
        className="text-gray-500 dark:text-gray-400"
        onClick={event => onMove(keyword, index, 'down', event.currentTarget)}
      >
        <IconArrowDown className="size-4" stroke={1.8} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${keyword}`}
        className="text-gray-500 dark:text-gray-400"
        onClick={() => onRemove(keyword)}
      >
        <IconX className="size-4" stroke={1.8} aria-hidden="true" />
      </Button>
    </div>
  )
}

export function AdminSuggestionDashboard({ featuredKeywords, keywordOptions, isReady = true, isLoading = false }: AdminSuggestionDashboardProps) {
  const [selection, setSelection] = useState(() => ({
    source: featuredKeywords,
    values: dedupeKeywords(featuredKeywords, MAX_FEATURED_KEYWORDS),
    dirty: false,
  }))
  const [state, formAction, isPending] = useActionState(async (previous: typeof INITIAL_FORM_STATE, formData: FormData) => {
    const submittedKeywords = JSON.parse(formData.get('keywordsJson') as string) as string[]
    const result = await saveHomeFeaturedKeywordsAction(previous, formData)
    if (result.status === 'success') {
      writeCachedAdminJson('/api/admin/suggestion', {
        featuredKeywords: submittedKeywords,
        keywordOptions,
      })
      setSelection(current => current.values.length === submittedKeywords.length
        && current.values.every((keyword, index) => keyword === submittedKeywords[index])
        ? { ...current, dirty: false }
        : current)
      notifyDataUpdate()
      markPendingRebuild()
    }
    return result
  }, INITIAL_FORM_STATE)
  const [manualInput, setManualInput] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const deferredSearchInput = useDeferredValue(searchInput)
  // 冷启动与静默刷新只同步未编辑的配置，远端结果不能覆盖本地草稿。
  if (selection.source !== featuredKeywords) {
    setSelection(previous => ({
      source: featuredKeywords,
      values: previous.dirty
        ? previous.values
        : dedupeKeywords(featuredKeywords, MAX_FEATURED_KEYWORDS),
      dirty: previous.dirty,
    }))
  }
  const selectedKeywords = selection.values
  const selectedKeySet = useMemo(() => new Set(selectedKeywords.map(normalizeKeywordKey)), [selectedKeywords])
  const preparedKeywordOptions = useMemo(
    () => dedupeKeywords(keywordOptions).map(keyword => ({
      keyword,
      key: normalizeKeywordKey(keyword),
    })),
    [keywordOptions],
  )
  const filteredOptions = useMemo(() => {
    const query = normalizeKeywordKey(deferredSearchInput)
    if (!query)
      return preparedKeywordOptions.map(option => option.keyword)
    return preparedKeywordOptions
      .filter(option => option.key.includes(query))
      .map(option => option.keyword)
  }, [preparedKeywordOptions, deferredSearchInput])
  const canAddMore = selectedKeywords.length < MAX_FEATURED_KEYWORDS
  const normalizedManualInput = normalizeKeyword(manualInput)
  const canAddManual = canAddMore && !!normalizedManualInput && !selectedKeySet.has(normalizeKeywordKey(normalizedManualInput))
  const disabled = !isReady || isPending
  const handleReorder = useCallback((fromIndex: number, toIndex: number) => {
    setSelection(previous => ({
      ...previous,
      dirty: true,
      values: arrayMove(previous.values, fromIndex, toIndex),
    }))
  }, [])
  const orderListRef = useRef<HTMLDivElement>(null)
  const { containerProps, dragHandleProps, dragItemAttr, draggingIndex, dropIndicatorIndex } = useNativeDragReorder({
    itemCount: selectedKeywords.length,
    onReorder: handleReorder,
    disabled,
    scrollContainerRef: orderListRef,
  })
  const pendingMoveFocusRef = useRef<{ direction: MoveDirection, keyword: string } | null>(null)
  const [orderAnnouncement, setOrderAnnouncement] = useState('')
  const moveKeyword = (keyword: string, index: number, direction: MoveDirection, button: HTMLButtonElement) => {
    const toIndex = direction === 'up'
      ? index - 1
      : index + 1
    // React re-inserts the moved row, which drops focus; only restore it when the press came with focus (keyboard).
    if (button === document.activeElement)
      pendingMoveFocusRef.current = { direction, keyword }
    handleReorder(index, toIndex)
    setOrderAnnouncement(`${keyword} moved to position ${toIndex + 1} of ${selectedKeywords.length}.`)
  }
  useLayoutEffect(() => {
    const pending = pendingMoveFocusRef.current
    if (!pending)
      return
    pendingMoveFocusRef.current = null
    const controls = [
      ...orderListRef.current?.querySelectorAll<HTMLButtonElement>('button[data-move-direction]') ?? [],
    ]
      .filter(control => control.dataset.moveKeyword === pending.keyword && !control.disabled)
    // At either end the pressed control is now disabled, so fall back to the opposite one.
    const target = controls.find(control => control.dataset.moveDirection === pending.direction) ?? controls[0]
    target?.focus()
  }, [selectedKeywords])
  const addKeyword = (raw: string) => {
    const keyword = normalizeKeyword(raw)
    setSelection((previous) => {
      if (!keyword || previous.values.length >= MAX_FEATURED_KEYWORDS || previous.values.some(item => normalizeKeywordKey(item) === normalizeKeywordKey(keyword)))
        return previous
      return {
        ...previous,
        dirty: true,
        values: [...previous.values, keyword],
      }
    })
  }
  const removeKeyword = (keyword: string) => {
    setSelection(previous => ({
      ...previous,
      dirty: true,
      values: previous.values.filter(item => normalizeKeywordKey(item) !== normalizeKeywordKey(keyword)),
    }))
  }
  const addManual = () => {
    if (!canAddManual)
      return
    addKeyword(manualInput)
    setManualInput('')
  }

  return (
    <form
      action={formAction}
      aria-labelledby="featured-suggestions-title"
      className="min-w-0 space-y-6 rounded-xl border border-gray-200 bg-card p-4 text-sm text-card-foreground sm:p-6 dark:border-gray-800"
    >
      <input type="hidden" name="keywordsJson" value={JSON.stringify(selectedKeywords)} />
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4 dark:border-gray-800">
        <div className="min-w-0 space-y-1">
          <h2 id="featured-suggestions-title" className="text-base font-semibold text-gray-900 dark:text-gray-100">
            Search suggestions
          </h2>
          <p className="text-caption text-gray-500 dark:text-gray-400">
            Choose up to six keywords visitors see first on the home page.
          </p>
        </div>
        <Badge variant="secondary" className="tabular-nums text-caption font-normal text-gray-600 dark:text-gray-300">
          {isReady
            ? `${selectedKeywords.length} / ${MAX_FEATURED_KEYWORDS} selected`
            : '— / 6 selected'}
        </Badge>
      </header>
      <FieldSet disabled={disabled} aria-busy={!isReady && isLoading} className="min-w-0 gap-6">
        <div className="grid min-w-0 gap-8 @min-[48rem]/workspace:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <section className="min-w-0 space-y-3" aria-labelledby="suggestion-order-title">
            <div className="space-y-3" {...containerProps}>
              <div className="flex items-center justify-between gap-3">
                <h3 id="suggestion-order-title" className={labelStyles}>Display order</h3>
                <span className="text-caption text-gray-500 dark:text-gray-400">First to last</span>
              </div>
              <div ref={orderListRef} className="h-80 overflow-y-auto border-y border-gray-200 dark:border-gray-800">
                {!isReady
                  ? isLoading
                    ? (
                        <div className="divide-y divide-gray-200 dark:divide-gray-800">
                          <span className="sr-only">Loading featured keywords…</span>
                          {[0, 1, 2, 3].map(index => (
                            <div key={index} aria-hidden="true" className="flex items-center gap-2 py-2.5">
                              <Skeleton animated className="h-5 flex-1 rounded" />
                              <Skeleton animated className="size-8 rounded-md" />
                            </div>
                          ))}
                        </div>
                      )
                    : <p className="p-3 text-sm text-gray-500 dark:text-gray-400">Featured keywords are unavailable.</p>
                  : selectedKeywords.length === 0
                    ? <p className="p-3 text-sm text-gray-500 dark:text-gray-400">No featured keywords. Choose from the keyword pool or add your own below.</p>
                    : (
                        <div role="list" aria-label="Featured keyword order" className="min-h-full divide-y divide-gray-200 dark:divide-gray-800">
                          {selectedKeywords.map((keyword, index) => (
                            <div key={keyword} role="listitem" className="relative" {...dragItemAttr(index)}>
                              {dropIndicatorIndex === index && (
                                <DropIndicator offsetClass={index === 0
                                  ? 'top-0.5'
                                  : '-top-px'}
                                />
                              )}
                              <KeywordItem keyword={keyword} index={index} count={selectedKeywords.length} onRemove={removeKeyword} onMove={moveKeyword} dragHandleProps={dragHandleProps(index)} isDragging={draggingIndex === index} />
                              {index === selectedKeywords.length - 1 && dropIndicatorIndex === selectedKeywords.length && (
                                <DropIndicator offsetClass="bottom-0.5" />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
              </div>
            </div>
            <p className="sr-only" aria-live="polite" data-keyword-order-status>{orderAnnouncement}</p>
            <p className="text-caption text-gray-500 dark:text-gray-400">
              <span className="hidden sm:inline">Drag to reorder, or use the arrow buttons.</span>
              <span className="sm:hidden">Use the arrow buttons to reorder.</span>
            </p>
          </section>
          <section className="min-w-0 space-y-3 @min-[48rem]/workspace:border-l @min-[48rem]/workspace:border-gray-200 @min-[48rem]/workspace:pl-8 @min-[48rem]/workspace:dark:border-gray-800" aria-labelledby="suggestion-pool-title">
            <h3 id="suggestion-pool-title" className={labelStyles}>Keyword pool</h3>
            <div className="flex min-w-0 flex-col gap-4">
              <SearchInput
                value={searchInput}
                onValueChange={setSearchInput}
                preventEnterSubmit
                className="min-w-0 shrink-0"
                placeholder="Search keywords"
                aria-label="Search keywords"
              />
              <div className="h-40 overflow-y-auto pr-1">
                {!isReady
                  ? isLoading
                    ? (
                        <div className="flex flex-wrap gap-2">
                          <span className="sr-only">Loading keywords…</span>
                          {[0, 1, 2, 3, 4, 5].map(index => (
                            <Skeleton key={index} animated aria-hidden="true" className="h-8 w-20 rounded-lg" />
                          ))}
                        </div>
                      )
                    : <p className="text-sm text-gray-500 dark:text-gray-400">Keywords are unavailable.</p>
                  : filteredOptions.length === 0
                    ? <p className="text-sm text-gray-500 dark:text-gray-400">{searchInput ? 'No matching keywords.' : 'No keywords yet. Add one below.'}</p>
                    : (
                        <div className="flex flex-wrap gap-2">
                          {filteredOptions.map((keyword) => {
                            const isSelected = selectedKeySet.has(normalizeKeywordKey(keyword))
                            return (
                              <Toggle
                                key={keyword}
                                variant="outline"
                                size="sm"
                                pressed={isSelected}
                                onPressedChange={() => isSelected
                                  ? removeKeyword(keyword)
                                  : addKeyword(keyword)}
                                disabled={!isSelected && !canAddMore}
                                className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal break-words pointer-coarse:min-h-11"
                              >
                                {keyword}
                              </Toggle>
                            )
                          })}
                        </div>
                      )}
              </div>
            </div>
            <p className="text-caption text-gray-500 dark:text-gray-400">Select to add; select again to remove.</p>
            <Separator className="my-5" />
            <Field className="gap-2">
              <FieldLabel htmlFor="suggestion-manual" className={labelStyles}>Add a keyword</FieldLabel>
              <div className="flex min-w-0 gap-2.5">
                <Input
                  id="suggestion-manual"
                  type="text"
                  value={manualInput}
                  onChange={event => setManualInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addManual()
                    }
                  }}
                  className="min-w-0 flex-1"
                  placeholder="Enter a keyword"
                />
                <Button type="button" variant="secondary" onClick={addManual} disabled={!canAddManual} className="shrink-0">Add</Button>
              </div>
            </Field>
          </section>
        </div>
      </FieldSet>
      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-gray-200 pt-5 dark:border-gray-800">
        <div className="space-y-1">
          <p className="text-sm font-medium text-gray-700 dark:text-gray-200" aria-live="polite">{selection.dirty ? 'Unsaved changes' : 'Saved selection'}</p>
          <p className="text-caption text-gray-500 dark:text-gray-400">Save, then publish to update the home page.</p>
        </div>
        <SubmitButton disabled={!isReady}>Save suggestions</SubmitButton>
      </footer>
      <FormStatusIndicator status={state.status} message={state.message} successLabel="Suggestions saved" errorFallback="Unable to save featured keywords." />
    </form>
  )
}

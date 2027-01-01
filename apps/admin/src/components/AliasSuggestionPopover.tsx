import type { AliasSuggestionItem } from '@commission-index/domain'
import { Button } from '@commission-index/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@commission-index/ui/popover'
import { Spinner } from '@commission-index/ui/spinner'
import { IconRefresh, IconSparkles } from '@tabler/icons-react'
import { useState } from 'react'
import { SUGGESTION_SOURCE_LABELS } from './aliasSuggestionUtils'

interface SuggestionEntry { item: AliasSuggestionItem, notice: string | null }

interface AliasSuggestionPopoverProps {
  term: string
  itemLabel?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  suggestion: SuggestionEntry | undefined
  isSuggesting: boolean
  disabled: boolean
  onRequestSuggest: () => void
  onAccept: () => void
  onDismiss: () => void
}

export function AliasSuggestionPopover({
  term,
  itemLabel = 'alias',
  open,
  onOpenChange,
  suggestion,
  isSuggesting,
  disabled,
  onRequestSuggest,
  onAccept,
  onDismiss,
}: AliasSuggestionPopoverProps) {
  const [hasMountedPopover, setHasMountedPopover] = useState(
    () => isSuggesting || Boolean(suggestion) || open,
  )
  const [retainedSuggestion, setRetainedSuggestion] = useState<SuggestionEntry | undefined>(suggestion)

  if (!hasMountedPopover && (isSuggesting || Boolean(suggestion) || open)) {
    setHasMountedPopover(true)
  }
  if (suggestion && suggestion !== retainedSuggestion) {
    setRetainedSuggestion(suggestion)
  }

  // Keep untouched rows as a lightweight plain button to avoid hundreds of idle Base UI Popover trees.
  // Once a row begins suggesting, keep Popover mounted with a stable Trigger so first-open enter
  // transitions, exit animations, and trigger focus restoration stay intact.
  if (!hasMountedPopover) {
    return (
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="relative"
        disabled={disabled}
        aria-busy={false}
        aria-label={`Suggest ${itemLabel} for ${term}`}
        title={`Suggest ${itemLabel} for ${term}`}
        onClick={() => {
          setHasMountedPopover(true)
          onRequestSuggest()
        }}
      >
        <IconSparkles className="size-4" stroke={1.8} aria-hidden="true" />
      </Button>
    )
  }

  const popoverOpen = open && Boolean(suggestion)
  const activeSuggestion = suggestion ?? retainedSuggestion

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen && !suggestion) {
      onRequestSuggest()
      return
    }
    onOpenChange(nextOpen)
  }

  return (
    <Popover
      open={popoverOpen}
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen && !suggestion) {
          setRetainedSuggestion(undefined)
        }
      }}
    >
      <PopoverTrigger
        render={<Button type="button" variant="outline" size="icon" className="relative" />}
        disabled={disabled || isSuggesting}
        aria-busy={isSuggesting}
        aria-label={`Suggest ${itemLabel} for ${term}`}
        title={`Suggest ${itemLabel} for ${term}`}
      >
        {isSuggesting
          ? <Spinner className="size-4" />
          : <IconSparkles className="size-4" stroke={1.8} aria-hidden="true" />}
        {Boolean(suggestion) && !popoverOpen && (
          <span className="pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-amber-600 dark:bg-amber-400">
            <span className="sr-only">Suggestion available</span>
          </span>
        )}
      </PopoverTrigger>
      {activeSuggestion && (
        <PopoverContent
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="w-80 max-w-[calc(100vw-2rem)] p-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <PopoverTitle className="min-w-0 truncate text-caption font-medium tracking-normal text-gray-500 dark:text-gray-400">
                {term}
              </PopoverTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onRequestSuggest}
                disabled={disabled || isSuggesting}
                aria-label={`Regenerate suggestion for ${term}`}
                title={`Regenerate suggestion for ${term}`}
                className="-mr-1.5 pointer-coarse:-my-1.5 pointer-coarse:-mr-2.5"
              >
                <IconRefresh
                  className={`size-4 ${isSuggesting
                    ? 'motion-safe:animate-spin'
                    : ''}`}
                  stroke={1.8}
                  aria-hidden="true"
                />
              </Button>
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium [overflow-wrap:anywhere] text-gray-900 dark:text-gray-100">
                {activeSuggestion.item.aliases.join(', ')}
              </p>
              <p className="text-caption [overflow-wrap:anywhere] text-gray-500 dark:text-gray-400">
                {`${SUGGESTION_SOURCE_LABELS[activeSuggestion.item.source]} · ${activeSuggestion.item.reason}`}
              </p>
            </div>
            {activeSuggestion.notice && (
              <p className="text-caption [overflow-wrap:anywhere] text-amber-700 dark:text-amber-300">
                {activeSuggestion.notice}
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onDismiss}
                disabled={disabled}
              >
                Dismiss
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={onAccept}
                disabled={disabled}
              >
                Accept
              </Button>
            </div>
          </div>
        </PopoverContent>
      )}
    </Popover>
  )
}

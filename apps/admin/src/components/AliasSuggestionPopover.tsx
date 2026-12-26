import type { AliasSuggestionItem } from '@commission-index/domain'
import { Button, buttonVariants } from '@commission-index/ui/button'
import { cn } from '@commission-index/ui/cn'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@commission-index/ui/popover'
import { Spinner } from '@commission-index/ui/spinner'
import { IconRefresh, IconSparkles } from '@tabler/icons-react'
import { SUGGESTION_SOURCE_LABELS } from './aliasSuggestionUtils'

interface AliasSuggestionPopoverProps {
  term: string
  open: boolean
  onOpenChange: (open: boolean) => void
  suggestion: { item: AliasSuggestionItem, notice: string | null } | undefined
  isSuggesting: boolean
  disabled: boolean
  onRequestSuggest: () => void
  onAccept: () => void
  onDismiss: () => void
}

export function AliasSuggestionPopover({
  term,
  open,
  onOpenChange,
  suggestion,
  isSuggesting,
  disabled,
  onRequestSuggest,
  onAccept,
  onDismiss,
}: AliasSuggestionPopoverProps) {
  const isOpen = open && Boolean(suggestion)

  return (
    <Popover
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (!suggestion) {
          if (nextOpen) {
            onRequestSuggest()
          }
          return
        }
        onOpenChange(nextOpen)
      }}
    >
      <PopoverTrigger
        type="button"
        disabled={disabled || isSuggesting}
        aria-busy={isSuggesting}
        aria-label={`Suggest alias for ${term}`}
        title={`Suggest alias for ${term}`}
        className={cn(buttonVariants({ variant: 'outline', size: 'icon' }), 'relative')}
      >
        {isSuggesting
          ? <Spinner className="size-4 motion-reduce:animate-none" />
          : <IconSparkles className="size-4" stroke={1.8} aria-hidden="true" />}
        {suggestion && !isOpen && (
          <span className="pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-amber-600 dark:bg-amber-400">
            <span className="sr-only">Suggestion available</span>
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        className="w-80 max-w-[calc(100vw-2rem)] p-4"
      >
        {suggestion && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <PopoverTitle className="min-w-0 truncate text-xs font-medium tracking-normal text-gray-500 dark:text-gray-400">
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
                {suggestion.item.aliases.join(', ')}
              </p>
              <p className="text-xs [overflow-wrap:anywhere] text-gray-500 dark:text-gray-400">
                {`${SUGGESTION_SOURCE_LABELS[suggestion.item.source]} · ${suggestion.item.reason}`}
              </p>
            </div>
            {suggestion.notice && (
              <p className="text-xs [overflow-wrap:anywhere] text-amber-700 dark:text-amber-300">
                {suggestion.notice}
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
        )}
      </PopoverContent>
    </Popover>
  )
}

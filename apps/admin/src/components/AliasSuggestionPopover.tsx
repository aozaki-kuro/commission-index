import type { AliasSuggestionItem } from '@commission-index/domain'
import * as Popover from '@radix-ui/react-popover'
import { IconRefresh, IconSparkles } from '@tabler/icons-react'
import { buttonStyles } from '../app/ui'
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
    <Popover.Root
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
      <Popover.Trigger asChild>
        <button
          type="button"
          disabled={disabled || isSuggesting}
          aria-busy={isSuggesting}
          aria-label={`Suggest alias for ${term}`}
          title={`Suggest alias for ${term}`}
          className={`${buttonStyles.icon} relative size-11 border border-gray-300 dark:border-gray-700`}
        >
          <IconSparkles
            className={`size-4 ${isSuggesting
              ? 'motion-safe:animate-pulse'
              : ''}`}
            stroke={1.8}
            aria-hidden="true"
          />
          {suggestion && !isOpen && (
            <span className="pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-amber-600 dark:bg-amber-400">
              <span className="sr-only">Suggestion available</span>
            </span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="admin-surface z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 p-4 shadow-xl ring-1 ring-black/5 dark:border-gray-800 dark:ring-white/10"
        >
          {suggestion && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-xs font-medium text-gray-500 dark:text-gray-400">
                  {term}
                </p>
                <button
                  type="button"
                  onClick={onRequestSuggest}
                  disabled={disabled || isSuggesting}
                  aria-label={`Regenerate suggestion for ${term}`}
                  title={`Regenerate suggestion for ${term}`}
                  className={`${buttonStyles.icon} -mr-1.5 size-8 pointer-coarse:-my-1.5 pointer-coarse:-mr-2.5 pointer-coarse:size-11`}
                >
                  <IconRefresh
                    className={`size-4 ${isSuggesting
                      ? 'motion-safe:animate-spin'
                      : ''}`}
                    stroke={1.8}
                    aria-hidden="true"
                  />
                </button>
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
                <button
                  type="button"
                  onClick={onDismiss}
                  disabled={disabled}
                  className={buttonStyles.ghost}
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  onClick={onAccept}
                  disabled={disabled}
                  className={buttonStyles.primary}
                >
                  Accept
                </button>
              </div>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

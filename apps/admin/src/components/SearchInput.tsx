import type { InputProps } from '@commission-index/ui/input'
import { Button } from '@commission-index/ui/button'
import { Input } from '@commission-index/ui/input'
import { IconSearch, IconX } from '@tabler/icons-react'
import { cn } from '../lib/cn'

interface SearchInputProps extends Omit<InputProps, 'type' | 'value' | 'onChange' | 'onValueChange'> {
  value: string
  onValueChange: (value: string) => void
  label?: string
  showIcon?: boolean
  onClear?: () => void
  clearLabel?: string
  resultCount?: number | null
  resultCountSrSuffix?: string
  wrapperClassName?: string
  preventEnterSubmit?: boolean
}

export function SearchInput({
  id,
  value,
  onValueChange,
  label,
  showIcon = false,
  onClear,
  clearLabel = 'Clear search',
  resultCount = null,
  resultCountSrSuffix = ' results',
  wrapperClassName,
  preventEnterSubmit = false,
  className,
  onKeyDown,
  ...inputProps
}: SearchInputProps) {
  const hasChrome = showIcon || onClear !== undefined || resultCount !== null

  const input = (
    <Input
      {...inputProps}
      id={id}
      type="search"
      value={value}
      onChange={event => onValueChange(event.target.value)}
      onKeyDown={(event) => {
        if (preventEnterSubmit && event.key === 'Enter') {
          event.preventDefault()
        }
        onKeyDown?.(event)
      }}
      className={cn(
        hasChrome && 'pr-16 pl-9 [&::-webkit-search-cancel-button]:hidden',
        className,
      )}
    />
  )

  const srLabel = label && id
    ? (
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
      )
    : null

  if (!hasChrome && !wrapperClassName) {
    return (
      <>
        {srLabel}
        {input}
      </>
    )
  }

  return (
    <div className={wrapperClassName ?? 'relative min-w-0'}>
      {srLabel}
      {showIcon && (
        <IconSearch
          className="
            pointer-events-none absolute top-1/2 left-3 size-4
            -translate-y-1/2 text-gray-400 dark:text-gray-500
          "
          stroke={1.8}
          aria-hidden="true"
        />
      )}
      {input}
      {onClear && value
        ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onClear}
              aria-label={clearLabel}
              className="absolute top-1/2 right-1 -translate-y-1/2 text-gray-500 pointer-coarse:right-0 pointer-coarse:size-11 dark:text-gray-400"
            >
              <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
            </Button>
          )
        : null}
      {resultCount !== null && (
        <span aria-live="polite" className="pointer-events-none absolute top-1/2 right-9 -translate-y-1/2 text-caption tabular-nums text-gray-500 pointer-coarse:right-11 dark:text-gray-400">
          {resultCount}
          <span className="sr-only">{resultCountSrSuffix}</span>
        </span>
      )}
    </div>
  )
}

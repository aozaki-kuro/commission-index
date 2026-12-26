import type { InputProps } from '@commission-index/ui/input'
import { Button } from '@commission-index/ui/button'
import { Input } from '@commission-index/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@commission-index/ui/input-group'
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
  const hasEndAddon = resultCount !== null || Boolean(onClear && value)

  const handleKeyDown: SearchInputProps['onKeyDown'] = (event) => {
    if (preventEnterSubmit && event.key === 'Enter') {
      event.preventDefault()
    }
    onKeyDown?.(event)
  }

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
        <Input
          {...inputProps}
          id={id}
          type="search"
          value={value}
          onChange={event => onValueChange(event.target.value)}
          onKeyDown={handleKeyDown}
          className={className}
        />
      </>
    )
  }

  return (
    <InputGroup
      className={cn(
        'h-9 items-center pointer-coarse:min-h-11',
        wrapperClassName,
      )}
    >
      {srLabel}
      {showIcon && (
        <InputGroupAddon
          align="inline-start"
          className="pointer-events-none text-gray-400 dark:text-gray-500"
        >
          <IconSearch className="size-4" stroke={1.8} aria-hidden="true" />
        </InputGroupAddon>
      )}
      <InputGroupInput
        {...inputProps}
        id={id}
        type="search"
        value={value}
        onChange={event => onValueChange(event.target.value)}
        onKeyDown={handleKeyDown}
        className={cn(
          'h-full min-h-0 pointer-coarse:min-h-0 [&::-webkit-search-cancel-button]:hidden',
          showIcon && 'pl-2',
          hasEndAddon && 'pr-1.5',
          className,
        )}
      />
      {hasEndAddon && (
        <InputGroupAddon
          align="inline-end"
          className="gap-1 pr-1 pointer-coarse:pr-0"
        >
          {resultCount !== null && (
            <span
              aria-live="polite"
              className="pointer-events-none px-1 text-caption tabular-nums text-gray-500 dark:text-gray-400"
            >
              {resultCount}
              <span className="sr-only">{resultCountSrSuffix}</span>
            </span>
          )}
          {onClear && value
            ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={onClear}
                  aria-label={clearLabel}
                  className="text-gray-500 pointer-coarse:-my-px pointer-coarse:size-11 dark:text-gray-400"
                >
                  <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
                </Button>
              )
            : null}
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}

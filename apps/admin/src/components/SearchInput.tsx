import type { InputHTMLAttributes } from 'react'
import { IconSearch, IconX } from '@tabler/icons-react'
import { buttonStyles, formControlStyles } from '../app/ui'

interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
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
  const inputClassName = [
    formControlStyles,
    hasChrome
      ? 'pr-20 pl-9 [&::-webkit-search-cancel-button]:hidden'
      : null,
    className,
  ]
    .filter(Boolean)
    .join(' ')

  const input = (
    <input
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
      className={inputClassName}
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
            -translate-y-1/2 text-gray-400
          "
          stroke={1.8}
          aria-hidden="true"
        />
      )}
      {input}
      {onClear && value
        ? (
            <button
              type="button"
              onClick={onClear}
              aria-label={clearLabel}
              className={`${buttonStyles.icon} absolute top-1/2 right-0 size-11 -translate-y-1/2`}
            >
              <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
            </button>
          )
        : null}
      {resultCount !== null && (
        <span aria-live="polite" className="pointer-events-none absolute top-1/2 right-11 -translate-y-1/2 text-caption tabular-nums text-gray-500 dark:text-gray-400">
          {resultCount}
          <span className="sr-only">{resultCountSrSuffix}</span>
        </span>
      )}
    </div>
  )
}

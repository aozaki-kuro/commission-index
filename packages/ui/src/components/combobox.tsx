import type { VariantProps } from 'class-variance-authority'
import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox'
import { IconCheck } from '@tabler/icons-react'
import { cva } from 'class-variance-authority'
import { focusOutlineClass, mergeClassName } from '../lib/cn'

export const Combobox = ComboboxPrimitive.Root

export const comboboxInputVariants = cva(
  [
    'flex w-full min-w-0 text-base text-gray-900 placeholder:text-gray-500 transition-[border-color,background-color,color]',
    focusOutlineClass,
    'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
    'dark:text-gray-100 dark:placeholder:text-gray-400',
  ],
  {
    variants: {
      variant: {
        default:
          'rounded-lg border border-gray-300/90 bg-white aria-invalid:border-red-500 data-[invalid]:border-red-500 dark:border-gray-700 dark:bg-gray-900/70 dark:aria-invalid:border-red-400 dark:data-[invalid]:border-red-400',
        plain:
          'flex-1 rounded-lg border-0 bg-transparent',
      },
      size: {
        default: 'h-9 px-3 py-1.5 sm:text-sm pointer-coarse:min-h-11',
        sm: 'h-8 px-2.5 py-1 sm:text-caption pointer-coarse:min-h-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export type ComboboxInputProps = Omit<ComboboxPrimitive.Input.Props, 'size'>
  & VariantProps<typeof comboboxInputVariants>

export function ComboboxInput({
  className,
  size = 'default',
  variant = 'default',
  ...props
}: ComboboxInputProps) {
  return (
    <ComboboxPrimitive.Input
      data-slot="combobox-input"
      className={mergeClassName(comboboxInputVariants({ size, variant }), className)}
      {...props}
    />
  )
}

export type ComboboxListProps = ComboboxPrimitive.List.Props

export function ComboboxList({ className, ...props }: ComboboxListProps) {
  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      className={mergeClassName(
        'max-h-[min(18rem,var(--available-height,18rem))] overflow-y-auto p-1 empty:p-0',
        className,
      )}
      {...props}
    />
  )
}

export interface ComboboxItemProps extends ComboboxPrimitive.Item.Props {
  showIndicator?: boolean
}

export function ComboboxItem({
  children,
  className,
  showIndicator = true,
  ...props
}: ComboboxItemProps) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={mergeClassName(
        [
          'relative flex w-full cursor-default items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-gray-700 transition-colors select-none pointer-coarse:min-h-11',
          'data-[highlighted]:bg-gray-900/6 data-[highlighted]:text-gray-950',
          'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gray-500',
          'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
          'dark:text-gray-200 dark:data-[highlighted]:bg-white/10 dark:data-[highlighted]:text-white dark:focus-visible:outline-gray-400',
        ].join(' '),
        className,
      )}
      {...props}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {showIndicator && (
        <ComboboxPrimitive.ItemIndicator
          data-slot="combobox-item-indicator"
          className="flex shrink-0 items-center text-gray-900 dark:text-gray-100"
        >
          <IconCheck className="size-4" stroke={1.8} aria-hidden="true" />
        </ComboboxPrimitive.ItemIndicator>
      )}
    </ComboboxPrimitive.Item>
  )
}

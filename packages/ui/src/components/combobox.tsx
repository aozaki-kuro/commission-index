import type { VariantProps } from 'class-variance-authority'
import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox'
import { IconCheck, IconChevronDown, IconX } from '@tabler/icons-react'
import { cva } from 'class-variance-authority'
import { cn } from '../lib/cn'

function mergeClassName<State>(
  base: string,
  className: string | ((state: State) => string | undefined) | undefined,
): string | ((state: State) => string) {
  if (typeof className === 'function') {
    return (state: State) => cn(base, className(state))
  }
  return cn(base, className)
}

export const Combobox = ComboboxPrimitive.Root

export const useComboboxFilter = ComboboxPrimitive.useFilter

export const ComboboxValue = ComboboxPrimitive.Value

export const ComboboxCollection = ComboboxPrimitive.Collection

export const ComboboxGroup = ComboboxPrimitive.Group

export const ComboboxRow = ComboboxPrimitive.Row

export const ComboboxStatus = ComboboxPrimitive.Status

export type ComboboxInputGroupProps = ComboboxPrimitive.InputGroup.Props

export function ComboboxInputGroup({
  className,
  ...props
}: ComboboxInputGroupProps) {
  return (
    <ComboboxPrimitive.InputGroup
      data-slot="combobox-input-group"
      className={mergeClassName(
        [
          'group/combobox-input-group relative flex w-full min-w-0 items-center rounded-lg border border-gray-300/90 bg-white transition-[border-color,background-color]',
          'has-[[data-slot=combobox-input]:focus-visible]:outline-2 has-[[data-slot=combobox-input]:focus-visible]:outline-offset-2 has-[[data-slot=combobox-input]:focus-visible]:outline-gray-500',
          'has-[[data-slot=combobox-input][aria-invalid=true]]:border-red-500',
          'dark:border-gray-700 dark:bg-gray-900/70 dark:has-[[data-slot=combobox-input]:focus-visible]:outline-gray-400 dark:has-[[data-slot=combobox-input][aria-invalid=true]]:border-red-400',
        ].join(' '),
        className,
      )}
      {...props}
    />
  )
}

export const comboboxInputVariants = cva(
  [
    'flex w-full min-w-0 text-base text-gray-900 placeholder:text-gray-500 transition-[border-color,background-color,color]',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
    'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
    'dark:text-gray-100 dark:placeholder:text-gray-400 dark:focus-visible:outline-gray-400',
  ],
  {
    variants: {
      variant: {
        default:
          'rounded-lg border border-gray-300/90 bg-white aria-invalid:border-red-500 data-[invalid]:border-red-500 dark:border-gray-700 dark:bg-gray-900/70 dark:aria-invalid:border-red-400 dark:data-[invalid]:border-red-400',
        plain:
          'flex-1 rounded-lg border-0 bg-transparent group-data-[slot=combobox-input-group]/combobox-input-group:focus-visible:outline-hidden',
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

export type ComboboxTriggerProps = ComboboxPrimitive.Trigger.Props

export function ComboboxTrigger({
  children,
  className,
  ...props
}: ComboboxTriggerProps) {
  return (
    <ComboboxPrimitive.Trigger
      data-slot="combobox-trigger"
      className={mergeClassName(
        [
          'group/combobox-trigger inline-flex size-8 shrink-0 items-center justify-center rounded-md text-gray-500 transition-colors pointer-coarse:size-11',
          'hover:bg-gray-900/6 hover:text-gray-900',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
          'disabled:pointer-events-none disabled:opacity-50',
          'dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-100 dark:focus-visible:outline-gray-400',
        ].join(' '),
        className,
      )}
      {...props}
    >
      {children ?? (
        <IconChevronDown
          className="size-4 transition-[rotate] duration-150 group-data-[popup-open]/combobox-trigger:rotate-180 motion-reduce:transition-none"
          stroke={1.8}
          aria-hidden="true"
        />
      )}
    </ComboboxPrimitive.Trigger>
  )
}

export type ComboboxClearProps = ComboboxPrimitive.Clear.Props

export function ComboboxClear({
  children,
  className,
  ...props
}: ComboboxClearProps) {
  return (
    <ComboboxPrimitive.Clear
      data-slot="combobox-clear"
      aria-label="Clear"
      className={mergeClassName(
        [
          'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-gray-500 transition-colors pointer-coarse:size-11',
          'hover:bg-gray-900/6 hover:text-gray-900',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
          'disabled:pointer-events-none disabled:opacity-50',
          'dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-100 dark:focus-visible:outline-gray-400',
        ].join(' '),
        className,
      )}
      {...props}
    >
      {children ?? <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />}
    </ComboboxPrimitive.Clear>
  )
}

export interface ComboboxContentProps extends ComboboxPrimitive.Popup.Props {
  align?: ComboboxPrimitive.Positioner.Props['align']
  alignOffset?: ComboboxPrimitive.Positioner.Props['alignOffset']
  anchor?: ComboboxPrimitive.Positioner.Props['anchor']
  positionerClassName?: string
  side?: ComboboxPrimitive.Positioner.Props['side']
  sideOffset?: ComboboxPrimitive.Positioner.Props['sideOffset']
}

export function ComboboxContent({
  align = 'start',
  alignOffset = 0,
  anchor,
  children,
  className,
  positionerClassName,
  side = 'bottom',
  sideOffset = 6,
  ...props
}: ComboboxContentProps) {
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner
        data-slot="combobox-positioner"
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        side={side}
        sideOffset={sideOffset}
        className={cn('z-80', positionerClassName)}
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          className={mergeClassName(
            [
              'menu-glass w-[var(--anchor-width)] min-w-44 origin-[var(--transform-origin)] overflow-hidden text-gray-900 dark:text-gray-100',
              'transition-[opacity,scale] duration-150 ease-[var(--ease-enter)]',
              'data-[empty]:hidden',
              'data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0',
              'data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0',
              'motion-reduce:transition-none',
            ].join(' '),
            className,
          )}
          {...props}
        >
          {children}
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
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

export type ComboboxGroupLabelProps = ComboboxPrimitive.GroupLabel.Props

export function ComboboxGroupLabel({
  className,
  ...props
}: ComboboxGroupLabelProps) {
  return (
    <ComboboxPrimitive.GroupLabel
      data-slot="combobox-group-label"
      className={mergeClassName(
        'px-2.5 py-1.5 text-caption font-medium text-gray-500 dark:text-gray-400',
        className,
      )}
      {...props}
    />
  )
}

export type ComboboxEmptyProps = ComboboxPrimitive.Empty.Props

export function ComboboxEmpty({ className, ...props }: ComboboxEmptyProps) {
  return (
    <ComboboxPrimitive.Empty
      data-slot="combobox-empty"
      className={mergeClassName(
        'px-3 py-4 text-center text-caption text-gray-500 empty:hidden dark:text-gray-400',
        className,
      )}
      {...props}
    />
  )
}

export type ComboboxSeparatorProps = ComboboxPrimitive.Separator.Props

export function ComboboxSeparator({
  className,
  ...props
}: ComboboxSeparatorProps) {
  return (
    <ComboboxPrimitive.Separator
      data-slot="combobox-separator"
      className={mergeClassName('-mx-1 my-1 h-px bg-gray-200/80 dark:bg-gray-800', className)}
      {...props}
    />
  )
}

export type ComboboxChipsProps = ComboboxPrimitive.Chips.Props

export function ComboboxChips({ className, ...props }: ComboboxChipsProps) {
  return (
    <ComboboxPrimitive.Chips
      data-slot="combobox-chips"
      className={mergeClassName(
        'flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-gray-300/90 bg-white px-2.5 py-1 pointer-coarse:min-h-11 dark:border-gray-700 dark:bg-gray-900/70',
        className,
      )}
      {...props}
    />
  )
}

export type ComboboxChipProps = ComboboxPrimitive.Chip.Props

export function ComboboxChip({ className, ...props }: ComboboxChipProps) {
  return (
    <ComboboxPrimitive.Chip
      data-slot="combobox-chip"
      className={mergeClassName(
        'inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-100/90 px-2 py-0.5 text-caption text-gray-800 dark:border-gray-700 dark:bg-white/10 dark:text-gray-200',
        className,
      )}
      {...props}
    />
  )
}

export type ComboboxChipRemoveProps = ComboboxPrimitive.ChipRemove.Props

export function ComboboxChipRemove({
  children,
  className,
  ...props
}: ComboboxChipRemoveProps) {
  return (
    <ComboboxPrimitive.ChipRemove
      data-slot="combobox-chip-remove"
      className={mergeClassName(
        [
          'inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-gray-500 transition-colors pointer-coarse:size-11',
          'hover:bg-gray-900/8 hover:text-gray-900',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
          'dark:text-gray-400 dark:hover:bg-white/15 dark:hover:text-white dark:focus-visible:outline-gray-400',
        ].join(' '),
        className,
      )}
      {...props}
    >
      {children ?? <IconX className="size-3" stroke={1.8} aria-hidden="true" />}
    </ComboboxPrimitive.ChipRemove>
  )
}

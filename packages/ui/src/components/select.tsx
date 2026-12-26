import type { VariantProps } from 'class-variance-authority'
import { Select as SelectPrimitive } from '@base-ui/react/select'
import { IconCheck, IconChevronDown, IconChevronUp } from '@tabler/icons-react'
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

export const Select = SelectPrimitive.Root

export const SelectGroup = SelectPrimitive.Group

export type SelectValueProps = SelectPrimitive.Value.Props

export function SelectValue({ className, ...props }: SelectValueProps) {
  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      className={mergeClassName(
        'min-w-0 truncate data-[placeholder]:text-gray-500 dark:data-[placeholder]:text-gray-400',
        className,
      )}
      {...props}
    />
  )
}

export const selectTriggerVariants = cva(
  [
    'group/select-trigger inline-flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-gray-300/90 bg-white text-left text-gray-900 transition-[border-color,background-color,color] select-none',
    'hover:border-gray-400',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
    'aria-invalid:border-red-500 data-[invalid]:border-red-500',
    'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
    'dark:border-gray-700 dark:bg-gray-900/70 dark:text-gray-100 dark:hover:border-gray-600 dark:focus-visible:outline-gray-400 dark:aria-invalid:border-red-400 dark:data-[invalid]:border-red-400',
  ],
  {
    variants: {
      size: {
        default: 'h-9 px-3 text-sm pointer-coarse:min-h-11',
        sm: 'h-8 px-2.5 text-caption pointer-coarse:min-h-11',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
)

export type SelectTriggerProps = SelectPrimitive.Trigger.Props
  & VariantProps<typeof selectTriggerVariants>

export function SelectTrigger({
  className,
  size = 'default',
  children,
  ...props
}: SelectTriggerProps) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={mergeClassName(selectTriggerVariants({ size }), className)}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        data-slot="select-icon"
        className="flex shrink-0 items-center text-gray-400 dark:text-gray-500"
      >
        <IconChevronDown
          className="size-4 transition-[rotate] duration-150 group-data-[popup-open]/select-trigger:rotate-180 motion-reduce:transition-none"
          stroke={1.8}
          aria-hidden="true"
        />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

export interface SelectContentProps extends SelectPrimitive.Popup.Props {
  align?: SelectPrimitive.Positioner.Props['align']
  alignItemWithTrigger?: SelectPrimitive.Positioner.Props['alignItemWithTrigger']
  alignOffset?: SelectPrimitive.Positioner.Props['alignOffset']
  positionerClassName?: string
  side?: SelectPrimitive.Positioner.Props['side']
  sideOffset?: SelectPrimitive.Positioner.Props['sideOffset']
}

export function SelectContent({
  align = 'start',
  alignItemWithTrigger = false,
  alignOffset = 0,
  children,
  className,
  positionerClassName,
  side = 'bottom',
  sideOffset = 6,
  ...props
}: SelectContentProps) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Backdrop
        data-slot="select-backdrop"
        className="fixed inset-0 z-80"
      />
      <SelectPrimitive.Positioner
        data-slot="select-positioner"
        align={align}
        alignItemWithTrigger={alignItemWithTrigger}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className={cn('z-80', positionerClassName)}
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          className={mergeClassName(
            [
              'menu-glass min-w-[var(--anchor-width)] max-w-[min(var(--available-width),calc(100vw-1rem))] origin-[var(--transform-origin)] overflow-hidden text-gray-900 dark:text-gray-100',
              'transition-[opacity,scale] duration-150 ease-[var(--ease-enter)]',
              'data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0',
              'data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0',
              'motion-reduce:transition-none',
            ].join(' '),
            className,
          )}
          {...props}
        >
          <SelectScrollUpButton />
          <SelectPrimitive.List
            data-slot="select-list"
            className="max-h-[min(18rem,var(--available-height))] overflow-y-auto p-1"
          >
            {children}
          </SelectPrimitive.List>
          <SelectScrollDownButton />
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

export type SelectLabelProps = SelectPrimitive.GroupLabel.Props

export function SelectLabel({ className, ...props }: SelectLabelProps) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={mergeClassName(
        'px-2.5 py-1.5 text-caption font-medium text-gray-500 dark:text-gray-400',
        className,
      )}
      {...props}
    />
  )
}

export type SelectItemProps = SelectPrimitive.Item.Props

export function SelectItem({
  children,
  className,
  ...props
}: SelectItemProps) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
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
      <SelectPrimitive.ItemText className="min-w-0 truncate">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        data-slot="select-item-indicator"
        className="flex shrink-0 items-center text-gray-900 dark:text-gray-100"
      >
        <IconCheck className="size-4" stroke={1.8} aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

export type SelectSeparatorProps = SelectPrimitive.Separator.Props

export function SelectSeparator({ className, ...props }: SelectSeparatorProps) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={mergeClassName('-mx-1 my-1 h-px bg-gray-200/80 dark:bg-gray-800', className)}
      {...props}
    />
  )
}

export type SelectScrollUpButtonProps = SelectPrimitive.ScrollUpArrow.Props

export function SelectScrollUpButton({
  className,
  ...props
}: SelectScrollUpButtonProps) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={mergeClassName(
        'flex w-full cursor-default items-center justify-center py-1 text-gray-500 dark:text-gray-400',
        className,
      )}
      {...props}
    >
      <IconChevronUp className="size-3.5" stroke={1.8} aria-hidden="true" />
    </SelectPrimitive.ScrollUpArrow>
  )
}

export type SelectScrollDownButtonProps = SelectPrimitive.ScrollDownArrow.Props

export function SelectScrollDownButton({
  className,
  ...props
}: SelectScrollDownButtonProps) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={mergeClassName(
        'flex w-full cursor-default items-center justify-center py-1 text-gray-500 dark:text-gray-400',
        className,
      )}
      {...props}
    >
      <IconChevronDown className="size-3.5" stroke={1.8} aria-hidden="true" />
    </SelectPrimitive.ScrollDownArrow>
  )
}

export type SelectEmptyProps = SelectPrimitive.Empty.Props

export function SelectEmpty({ className, ...props }: SelectEmptyProps) {
  return (
    <SelectPrimitive.Empty
      data-slot="select-empty"
      className={mergeClassName(
        'px-3 py-4 text-center text-caption text-gray-500 empty:hidden dark:text-gray-400',
        className,
      )}
      {...props}
    />
  )
}

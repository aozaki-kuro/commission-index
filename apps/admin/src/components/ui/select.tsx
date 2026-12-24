import * as SelectPrimitive from '@radix-ui/react-select'
import { IconCheck, IconChevronDown } from '@tabler/icons-react'
import * as React from 'react'
import { formControlStyles } from '../../app/ui'
import { cn } from '../../lib/cn'

const Select = SelectPrimitive.Root
const SelectGroup = SelectPrimitive.Group
const SelectValue = SelectPrimitive.Value

function SelectTrigger({
  ref,
  className,
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> & {
  ref?: React.RefObject<React.ComponentRef<typeof SelectPrimitive.Trigger> | null>
}) {
  return (
    <SelectPrimitive.Trigger
      ref={ref}
      className={cn(
        formControlStyles,
        `
          flex min-w-0 items-center justify-between gap-2 text-left
          [&>span]:min-w-0 [&>span]:truncate
          enabled:hover:border-gray-400
          disabled:cursor-not-allowed disabled:opacity-70
          dark:enabled:hover:border-gray-600
          data-placeholder:text-gray-500 dark:data-placeholder:text-gray-400
        `,
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <IconChevronDown className="size-4 shrink-0 text-gray-400" stroke={1.8} aria-hidden="true" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName

function SelectContent({
  ref,
  className,
  children,
  position = 'popper',
  ...props
}: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content> & {
  ref?: React.RefObject<React.ComponentRef<typeof SelectPrimitive.Content> | null>
}) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        ref={ref}
        className={cn(
          `
            admin-surface relative z-80 min-w-32 overflow-hidden rounded-xl border
            border-gray-200 p-1 text-gray-900 shadow-xl
            dark:border-gray-800 dark:text-gray-100
          `,
          className,
        )}
        position={position}
        {...props}
      >
        <SelectPrimitive.Viewport
          className={cn(
            'max-h-64 overflow-y-auto p-0',
            position === 'popper'
            && `
              h-(--radix-select-trigger-height) w-full
              min-w-(--radix-select-trigger-width)
            `,
          )}
        >
          {children}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}
SelectContent.displayName = SelectPrimitive.Content.displayName

function SelectLabel({
  ref,
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label> & {
  ref?: React.RefObject<React.ComponentRef<typeof SelectPrimitive.Label> | null>
}) {
  return (
    <SelectPrimitive.Label
      ref={ref}
      className={cn(
        'px-3 py-1.5 text-caption font-medium text-gray-500 dark:text-gray-400',
        className,
      )}
      {...props}
    />
  )
}
SelectLabel.displayName = SelectPrimitive.Label.displayName

function SelectItem({
  ref,
  className,
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item> & {
  ref?: React.RefObject<React.ComponentRef<typeof SelectPrimitive.Item> | null>
}) {
  return (
    <SelectPrimitive.Item
      ref={ref}
      className={cn(
        `
          relative flex w-full items-center justify-between gap-3
          rounded-md px-3 py-2 text-sm text-gray-700 transition-colors
          select-none pointer-coarse:min-h-11
          focus:bg-gray-900/5 focus:text-gray-900
          focus-visible:outline-2 focus-visible:-outline-offset-2
          data-disabled:pointer-events-none data-disabled:opacity-50
          dark:text-gray-100
          dark:focus:bg-white/10 dark:focus:text-gray-100
        `,
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator>
        <IconCheck className="size-4 shrink-0" stroke={1.8} aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}
SelectItem.displayName = SelectPrimitive.Item.displayName

function SelectSeparator({
  ref,
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator> & {
  ref?: React.RefObject<React.ComponentRef<typeof SelectPrimitive.Separator> | null>
}) {
  return (
    <SelectPrimitive.Separator
      ref={ref}
      className={cn(
        '-mx-1 my-1 h-px bg-gray-200 dark:bg-gray-800',
        className,
      )}
      {...props}
    />
  )
}
SelectSeparator.displayName = SelectPrimitive.Separator.displayName

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}

import { Toolbar as ToolbarPrimitive } from '@base-ui/react/toolbar'
import { focusOutlineClass, mergeClassName } from '../lib/cn'

export type ToolbarProps = ToolbarPrimitive.Root.Props

export function Toolbar({ className, ...props }: ToolbarProps) {
  return (
    <ToolbarPrimitive.Root
      data-slot="toolbar"
      className={mergeClassName(
        'flex min-w-0 items-center gap-1.5 data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch',
        className,
      )}
      {...props}
    />
  )
}

export type ToolbarButtonProps = ToolbarPrimitive.Button.Props

export function ToolbarButton({ className, ...props }: ToolbarButtonProps) {
  return (
    <ToolbarPrimitive.Button
      data-slot="toolbar-button"
      className={mergeClassName(
        `${focusOutlineClass} disabled:pointer-events-none disabled:opacity-50`,
        className,
      )}
      {...props}
    />
  )
}

export type ToolbarGroupProps = ToolbarPrimitive.Group.Props

export function ToolbarGroup({ className, ...props }: ToolbarGroupProps) {
  return (
    <ToolbarPrimitive.Group
      data-slot="toolbar-group"
      className={mergeClassName(
        'flex items-center gap-1 data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch',
        className,
      )}
      {...props}
    />
  )
}

export type ToolbarSeparatorProps = ToolbarPrimitive.Separator.Props

export function ToolbarSeparator({ className, ...props }: ToolbarSeparatorProps) {
  return (
    <ToolbarPrimitive.Separator
      data-slot="toolbar-separator"
      className={mergeClassName(
        'shrink-0 bg-gray-200 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-5 data-[orientation=vertical]:w-px dark:bg-gray-800',
        className,
      )}
      {...props}
    />
  )
}

export type ToolbarLinkProps = ToolbarPrimitive.Link.Props

export function ToolbarLink({ className, ...props }: ToolbarLinkProps) {
  return (
    <ToolbarPrimitive.Link
      data-slot="toolbar-link"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

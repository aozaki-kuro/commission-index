import type { ComponentProps } from 'react'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { IconCheck, IconChevronRight } from '@tabler/icons-react'
import { cn } from '../lib/cn'

const focusOutlineClass
  = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400'

function mergeClassName<State>(
  base: string,
  className?: string | ((state: State) => string | undefined),
) {
  return typeof className === 'function'
    ? (state: State) => cn(base, className(state))
    : cn(base, className)
}

const menuItemBaseClass = cn(
  'relative flex min-h-8 w-full cursor-default items-center gap-2 rounded-lg px-2.5 py-1.5 text-caption font-medium select-none transition-colors',
  'pointer-coarse:min-h-11',
  'data-disabled:pointer-events-none data-disabled:opacity-50',
  '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  focusOutlineClass,
)

export type DropdownMenuProps<Payload = unknown> = MenuPrimitive.Root.Props<Payload>

export function DropdownMenu<Payload = unknown>(props: DropdownMenuProps<Payload>) {
  return <MenuPrimitive.Root {...props} />
}

export function DropdownMenuTrigger({ className, ...props }: MenuPrimitive.Trigger.Props) {
  return (
    <MenuPrimitive.Trigger
      data-slot="dropdown-menu-trigger"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

export function DropdownMenuPortal(props: MenuPrimitive.Portal.Props) {
  return <MenuPrimitive.Portal {...props} />
}

export function DropdownMenuPositioner({ className, ...props }: MenuPrimitive.Positioner.Props) {
  return (
    <MenuPrimitive.Positioner
      className={mergeClassName(
        'isolate z-75 data-anchor-hidden:invisible',
        className,
      )}
      {...props}
    />
  )
}

type DropdownMenuPositionerForwardedProps = Pick<
  MenuPrimitive.Positioner.Props,
  | 'align'
  | 'alignOffset'
  | 'anchor'
  | 'arrowPadding'
  | 'collisionAvoidance'
  | 'collisionBoundary'
  | 'collisionPadding'
  | 'disableAnchorTracking'
  | 'positionMethod'
  | 'side'
  | 'sideOffset'
  | 'sticky'
>

export type DropdownMenuContentProps = MenuPrimitive.Popup.Props
  & DropdownMenuPositionerForwardedProps & {
    keepMounted?: boolean
    container?: MenuPrimitive.Portal.Props['container']
    positionerClassName?: MenuPrimitive.Positioner.Props['className']
  }

export function DropdownMenuContent({
  className,
  align = 'start',
  alignOffset = 0,
  anchor,
  arrowPadding,
  collisionAvoidance,
  collisionBoundary,
  collisionPadding = 8,
  disableAnchorTracking,
  positionMethod,
  side = 'bottom',
  sideOffset = 6,
  sticky,
  keepMounted,
  container,
  positionerClassName,
  ...props
}: DropdownMenuContentProps) {
  return (
    <DropdownMenuPortal keepMounted={keepMounted} container={container}>
      <DropdownMenuPositioner
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        arrowPadding={arrowPadding}
        collisionAvoidance={collisionAvoidance}
        collisionBoundary={collisionBoundary}
        collisionPadding={collisionPadding}
        disableAnchorTracking={disableAnchorTracking}
        positionMethod={positionMethod}
        side={side}
        sideOffset={sideOffset}
        sticky={sticky}
        className={positionerClassName}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={mergeClassName(
            cn(
              'menu-glass z-75 max-h-(--available-height) min-w-44 origin-(--transform-origin) overflow-x-hidden overflow-y-auto p-1 text-gray-900 dark:text-gray-100',
              'transition-[opacity,scale] duration-150 ease-(--ease-enter) data-starting-style:scale-[0.96] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-120 motion-reduce:transition-none',
              focusOutlineClass,
            ),
            className,
          )}
          {...props}
        />
      </DropdownMenuPositioner>
    </DropdownMenuPortal>
  )
}

export function DropdownMenuGroup(props: MenuPrimitive.Group.Props) {
  return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
}

export type DropdownMenuLabelProps = MenuPrimitive.GroupLabel.Props & {
  inset?: boolean
}

export function DropdownMenuLabel({
  className,
  inset = false,
  ...props
}: DropdownMenuLabelProps) {
  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      data-inset={inset || undefined}
      className={mergeClassName(
        cn(
          'px-2.5 py-1.5 text-2xs font-medium tracking-wide text-gray-500 uppercase select-none dark:text-gray-400',
          inset && 'pl-8',
        ),
        className,
      )}
      {...props}
    />
  )
}

export type DropdownMenuItemProps = MenuPrimitive.Item.Props & {
  inset?: boolean
  variant?: 'default' | 'destructive'
}

export function DropdownMenuItem({
  className,
  inset = false,
  variant = 'default',
  ...props
}: DropdownMenuItemProps) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset || undefined}
      data-variant={variant}
      className={mergeClassName(
        cn(
          menuItemBaseClass,
          inset && 'pl-8',
          variant === 'destructive'
            ? 'text-red-600 data-highlighted:bg-red-500/10 data-highlighted:text-red-700 dark:text-red-400 dark:data-highlighted:bg-red-500/15 dark:data-highlighted:text-red-300'
            : 'text-gray-800 data-highlighted:bg-gray-900/6 data-highlighted:text-gray-950 dark:text-gray-200 dark:data-highlighted:bg-white/10 dark:data-highlighted:text-white',
        ),
        className,
      )}
      {...props}
    />
  )
}

export type DropdownMenuLinkItemProps = MenuPrimitive.LinkItem.Props & {
  inset?: boolean
}

export function DropdownMenuLinkItem({
  className,
  inset = false,
  ...props
}: DropdownMenuLinkItemProps) {
  return (
    <MenuPrimitive.LinkItem
      data-slot="dropdown-menu-link-item"
      data-inset={inset || undefined}
      className={mergeClassName(
        cn(
          menuItemBaseClass,
          'text-gray-800 no-underline data-highlighted:bg-gray-900/6 data-highlighted:text-gray-950 dark:text-gray-200 dark:data-highlighted:bg-white/10 dark:data-highlighted:text-white',
          inset && 'pl-8',
        ),
        className,
      )}
      {...props}
    />
  )
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: MenuPrimitive.CheckboxItem.Props) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={mergeClassName(
        cn(
          menuItemBaseClass,
          'pl-8 text-gray-800 data-highlighted:bg-gray-900/6 data-highlighted:text-gray-950 dark:text-gray-200 dark:data-highlighted:bg-white/10 dark:data-highlighted:text-white',
        ),
        className,
      )}
      {...props}
    >
      <MenuPrimitive.CheckboxItemIndicator
        data-slot="dropdown-menu-checkbox-item-indicator"
        className="pointer-events-none absolute left-2.5 flex size-4 items-center justify-center text-gray-900 dark:text-gray-100"
      >
        <IconCheck className="size-3.5" stroke={1.8} aria-hidden="true" />
      </MenuPrimitive.CheckboxItemIndicator>
      {children}
    </MenuPrimitive.CheckboxItem>
  )
}

export function DropdownMenuRadioGroup(props: MenuPrimitive.RadioGroup.Props) {
  return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: MenuPrimitive.RadioItem.Props) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={mergeClassName(
        cn(
          menuItemBaseClass,
          'pl-8 text-gray-800 data-highlighted:bg-gray-900/6 data-highlighted:text-gray-950 dark:text-gray-200 dark:data-highlighted:bg-white/10 dark:data-highlighted:text-white',
        ),
        className,
      )}
      {...props}
    >
      <MenuPrimitive.RadioItemIndicator
        data-slot="dropdown-menu-radio-item-indicator"
        className="pointer-events-none absolute left-2.5 flex size-4 items-center justify-center text-gray-900 dark:text-gray-100"
      >
        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      </MenuPrimitive.RadioItemIndicator>
      {children}
    </MenuPrimitive.RadioItem>
  )
}

export function DropdownMenuSeparator({
  className,
  ...props
}: MenuPrimitive.Separator.Props) {
  return (
    <MenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={mergeClassName(
        'my-1 h-px bg-gray-200/80 dark:bg-gray-800',
        className,
      )}
      {...props}
    />
  )
}

export function DropdownMenuShortcut({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        'ml-auto font-mono text-2xs tracking-wide text-gray-500 dark:text-gray-400',
        className,
      )}
      {...props}
    />
  )
}

export function DropdownMenuSub(props: MenuPrimitive.SubmenuRoot.Props) {
  return <MenuPrimitive.SubmenuRoot {...props} />
}

export type DropdownMenuSubTriggerProps = MenuPrimitive.SubmenuTrigger.Props & {
  inset?: boolean
}

export function DropdownMenuSubTrigger({
  className,
  inset = false,
  children,
  ...props
}: DropdownMenuSubTriggerProps) {
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset || undefined}
      className={mergeClassName(
        cn(
          menuItemBaseClass,
          'text-gray-800 data-highlighted:bg-gray-900/6 data-highlighted:text-gray-950 data-popup-open:bg-gray-900/6 data-popup-open:text-gray-950 dark:text-gray-200 dark:data-highlighted:bg-white/10 dark:data-highlighted:text-white dark:data-popup-open:bg-white/10 dark:data-popup-open:text-white',
          inset && 'pl-8',
        ),
        className,
      )}
      {...props}
    >
      {children}
      <IconChevronRight
        className="ml-auto size-3.5 text-gray-500 dark:text-gray-400"
        stroke={1.8}
        aria-hidden="true"
      />
    </MenuPrimitive.SubmenuTrigger>
  )
}

export function DropdownMenuSubContent({
  className,
  align = 'start',
  alignOffset = -3,
  side = 'inline-end',
  sideOffset = 0,
  ...props
}: DropdownMenuContentProps) {
  return (
    <DropdownMenuContent
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={mergeClassName('w-auto min-w-36', className)}
      {...props}
    />
  )
}

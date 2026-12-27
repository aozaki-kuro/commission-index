import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { cn, focusOutlineClass, mergeClassName } from '../lib/cn'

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
    <MenuPrimitive.Portal keepMounted={keepMounted} container={container}>
      <MenuPrimitive.Positioner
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
        className={mergeClassName(
          'isolate z-75 data-anchor-hidden:invisible',
          positionerClassName,
        )}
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
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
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

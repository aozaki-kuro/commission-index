import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { cn, focusOutlineClass, mergeClassName } from '../lib/cn'

export type PopoverProps<Payload = unknown> = PopoverPrimitive.Root.Props<Payload>

export function Popover<Payload = unknown>(props: PopoverProps<Payload>) {
  return <PopoverPrimitive.Root {...props} />
}

export function PopoverTrigger({ className, ...props }: PopoverPrimitive.Trigger.Props) {
  return (
    <PopoverPrimitive.Trigger
      data-slot="popover-trigger"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

type PopoverPositionerForwardedProps = Pick<
  PopoverPrimitive.Positioner.Props,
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

export type PopoverContentProps = PopoverPrimitive.Popup.Props
  & PopoverPositionerForwardedProps & {
    keepMounted?: boolean
    container?: PopoverPrimitive.Portal.Props['container']
    positionerClassName?: PopoverPrimitive.Positioner.Props['className']
  }

export function PopoverContent({
  className,
  align = 'center',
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
}: PopoverContentProps) {
  return (
    <PopoverPrimitive.Portal keepMounted={keepMounted} container={container}>
      <PopoverPrimitive.Positioner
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
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={mergeClassName(
            cn(
              'menu-glass z-75 max-h-(--available-height) w-72 max-w-(--available-width) origin-(--transform-origin) overflow-y-auto overscroll-contain p-3.5 text-sm text-gray-900 dark:text-gray-100',
              'transition-[opacity,scale] duration-150 ease-(--ease-enter) data-starting-style:scale-[0.96] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-120 motion-reduce:transition-none',
              focusOutlineClass,
            ),
            className,
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

export function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={mergeClassName(
        'text-sm font-semibold tracking-tight text-gray-950 dark:text-gray-100',
        className,
      )}
      {...props}
    />
  )
}

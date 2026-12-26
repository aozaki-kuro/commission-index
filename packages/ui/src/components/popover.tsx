import type { ComponentProps } from 'react'
import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { IconX } from '@tabler/icons-react'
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

export function PopoverPortal(props: PopoverPrimitive.Portal.Props) {
  return <PopoverPrimitive.Portal {...props} />
}

export function PopoverPositioner({ className, ...props }: PopoverPrimitive.Positioner.Props) {
  return (
    <PopoverPrimitive.Positioner
      className={mergeClassName(
        'isolate z-75 data-anchor-hidden:invisible',
        className,
      )}
      {...props}
    />
  )
}

export function PopoverBackdrop({ className, ...props }: PopoverPrimitive.Backdrop.Props) {
  return (
    <PopoverPrimitive.Backdrop
      data-slot="popover-backdrop"
      className={mergeClassName('fixed inset-0 z-75', className)}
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
    <PopoverPortal keepMounted={keepMounted} container={container}>
      <PopoverPositioner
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
      </PopoverPositioner>
    </PopoverPortal>
  )
}

export function PopoverHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="popover-header"
      className={cn('flex flex-col gap-1', className)}
      {...props}
    />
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

export function PopoverDescription({
  className,
  ...props
}: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={mergeClassName(
        'text-caption/5 text-gray-600 dark:text-gray-300',
        className,
      )}
      {...props}
    />
  )
}

export function PopoverClose({ className, ...props }: PopoverPrimitive.Close.Props) {
  return (
    <PopoverPrimitive.Close
      data-slot="popover-close"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

export type PopoverCloseButtonProps = Omit<PopoverPrimitive.Close.Props, 'children'> & {
  label?: string
}

export function PopoverCloseButton({
  className,
  label = 'Close',
  ...props
}: PopoverCloseButtonProps) {
  return (
    <PopoverPrimitive.Close
      data-slot="popover-close-button"
      aria-label={label}
      className={mergeClassName(
        cn(
          'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-gray-600 transition-colors',
          'hover:bg-gray-900/6 hover:text-gray-950',
          'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
          'pointer-coarse:size-11',
          'dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white',
          focusOutlineClass,
        ),
        className,
      )}
      {...props}
    >
      <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
    </PopoverPrimitive.Close>
  )
}

export function PopoverArrow({ className, ...props }: PopoverPrimitive.Arrow.Props) {
  return (
    <PopoverPrimitive.Arrow
      data-slot="popover-arrow"
      className={mergeClassName('data-uncentered:hidden', className)}
      {...props}
    />
  )
}

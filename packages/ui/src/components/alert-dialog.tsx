import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { cn } from '../lib/cn'
import { Button, buttonVariants } from './button'

export type AlertDialogSize = 'sm' | 'default'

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

export type AlertDialogProps<Payload = unknown> = AlertDialogPrimitive.Root.Props<Payload>

export function AlertDialog<Payload = unknown>(props: AlertDialogProps<Payload>) {
  return <AlertDialogPrimitive.Root {...props} />
}

export function AlertDialogTrigger({ className, ...props }: AlertDialogPrimitive.Trigger.Props) {
  return (
    <AlertDialogPrimitive.Trigger
      data-slot="alert-dialog-trigger"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

export function AlertDialogPortal(props: AlertDialogPrimitive.Portal.Props) {
  return <AlertDialogPrimitive.Portal {...props} />
}

export type AlertDialogBackdropProps = AlertDialogPrimitive.Backdrop.Props

export function AlertDialogBackdrop({
  className,
  forceRender = true,
  ...props
}: AlertDialogBackdropProps) {
  return (
    <AlertDialogPrimitive.Backdrop
      data-slot="alert-dialog-backdrop"
      forceRender={forceRender}
      className={mergeClassName(
        'fixed inset-0 z-80 bg-black/45 backdrop-blur-xs transition-opacity duration-200 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none',
        className,
      )}
      {...props}
    />
  )
}

export function AlertDialogOverlay(props: AlertDialogBackdropProps) {
  return <AlertDialogBackdrop {...props} />
}

export function AlertDialogViewport({ className, ...props }: AlertDialogPrimitive.Viewport.Props) {
  return (
    <AlertDialogPrimitive.Viewport
      data-slot="alert-dialog-viewport"
      className={mergeClassName(
        'fixed inset-0 z-80 flex items-center justify-center p-4',
        className,
      )}
      {...props}
    />
  )
}

export type AlertDialogContentProps = AlertDialogPrimitive.Popup.Props & {
  size?: AlertDialogSize
  keepMounted?: boolean
  container?: AlertDialogPrimitive.Portal.Props['container']
  hideBackdrop?: boolean
  forceRenderBackdrop?: boolean
  backdropClassName?: AlertDialogPrimitive.Backdrop.Props['className']
  viewportClassName?: AlertDialogPrimitive.Viewport.Props['className']
}

export function AlertDialogContent({
  className,
  children,
  size = 'default',
  keepMounted,
  container,
  hideBackdrop = false,
  forceRenderBackdrop = true,
  backdropClassName,
  viewportClassName,
  ...props
}: AlertDialogContentProps) {
  return (
    <AlertDialogPortal keepMounted={keepMounted} container={container}>
      {!hideBackdrop && (
        <AlertDialogBackdrop
          forceRender={forceRenderBackdrop}
          className={backdropClassName}
        />
      )}
      <AlertDialogViewport className={viewportClassName}>
        <AlertDialogPrimitive.Popup
          data-slot="alert-dialog-content"
          data-size={size}
          className={mergeClassName(
            cn(
              'relative flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-y-auto overscroll-contain rounded-2xl border border-gray-200/80 bg-white p-6 text-gray-900 shadow-[0_20px_50px_rgba(0,0,0,0.2)]',
              size === 'sm'
                ? 'max-w-sm'
                : 'max-w-md',
              'transition-[opacity,scale] duration-200 ease-(--ease-enter) data-starting-style:scale-[0.97] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-150 motion-reduce:transition-none',
              'dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100 dark:shadow-[0_24px_60px_rgba(0,0,0,0.55)]',
              focusOutlineClass,
            ),
            className,
          )}
          {...props}
        >
          {children}
        </AlertDialogPrimitive.Popup>
      </AlertDialogViewport>
    </AlertDialogPortal>
  )
}

/** Optional slot for centered emblem/icon media (e.g. Web Age Gate crystal mark). */
export function AlertDialogMedia({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-media"
      className={cn('mb-4 flex items-center justify-center', className)}
      {...props}
    />
  )
}

export function AlertDialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  )
}

export function AlertDialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        'mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  )
}

export function AlertDialogTitle({ className, ...props }: AlertDialogPrimitive.Title.Props) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={mergeClassName(
        'text-base font-semibold tracking-tight text-gray-950 dark:text-gray-100',
        className,
      )}
      {...props}
    />
  )
}

export function AlertDialogDescription({
  className,
  ...props
}: AlertDialogPrimitive.Description.Props) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={mergeClassName(
        'text-sm/6 [overflow-wrap:anywhere] text-gray-600 dark:text-gray-300',
        className,
      )}
      {...props}
    />
  )
}

export type AlertDialogActionProps = ComponentProps<typeof Button>

export function AlertDialogAction({
  variant = 'default',
  size = 'default',
  ...props
}: AlertDialogActionProps) {
  return (
    <Button
      data-slot="alert-dialog-action"
      variant={variant}
      size={size}
      {...props}
    />
  )
}

export type AlertDialogCancelProps = AlertDialogPrimitive.Close.Props
  & VariantProps<typeof buttonVariants>

export function AlertDialogCancel({
  className,
  variant = 'secondary',
  size = 'default',
  ...props
}: AlertDialogCancelProps) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      className={mergeClassName(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

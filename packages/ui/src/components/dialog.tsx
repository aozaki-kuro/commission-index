import type { ComponentProps } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { IconX } from '@tabler/icons-react'
import { useEffect, useLayoutEffect, useState } from 'react'
import { cn } from '../lib/cn'

const useIsomorphicLayoutEffect = typeof window === 'undefined'
  ? useEffect
  : useLayoutEffect

export type DialogVariant = 'default' | 'spotlight' | 'crop' | 'fullscreen-menu'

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

const backdropVariantClasses: Record<DialogVariant, string> = {
  'default':
    'fixed inset-0 z-70 bg-black/45 backdrop-blur-md transition-opacity duration-200 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none',
  'crop':
    'fixed inset-0 z-75 bg-gray-950/35 backdrop-blur-xl transition-opacity duration-150 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none dark:bg-black/55',
  'spotlight': 'fixed inset-0 z-60',
  'fullscreen-menu': 'fixed inset-0 z-65',
}

const viewportVariantClasses: Record<DialogVariant, string> = {
  'default': 'fixed inset-0 z-70 flex items-center justify-center p-4',
  'crop': 'fixed inset-0 z-75 flex items-center justify-center sm:p-4',
  'spotlight': 'fixed inset-0 z-60',
  'fullscreen-menu': 'fixed inset-0 z-65',
}

const popupVariantClasses: Record<DialogVariant, string> = {
  'default': cn(
    'relative flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white text-gray-900 shadow-[0_20px_50px_rgba(0,0,0,0.18)]',
    'transition-[opacity,scale] duration-200 ease-(--ease-enter) data-starting-style:scale-[0.97] data-starting-style:opacity-0 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-ending-style:duration-150 motion-reduce:transition-none',
    'dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100 dark:shadow-[0_24px_60px_rgba(0,0,0,0.52)]',
    focusOutlineClass,
  ),
  // Zero scale or translate animation so ImageCropWorkspace measures exact layout geometry on open.
  'crop': cn(
    'relative flex h-full w-full flex-col overflow-hidden bg-white text-gray-900',
    'transition-opacity duration-150 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none',
    'sm:h-[min(90dvh,52rem)] sm:w-[min(92vw,64rem)] sm:rounded-2xl sm:border sm:border-gray-200/80 sm:shadow-[0_20px_50px_rgba(0,0,0,0.2)]',
    'dark:bg-gray-900 dark:text-gray-100 dark:sm:border-gray-800 dark:sm:shadow-[0_24px_60px_rgba(0,0,0,0.55)]',
    focusOutlineClass,
  ),
  // Unopinionated wrapper so Web's 720px GPU Spotlight & <48rem sheet drive preserved animations directly.
  'spotlight': focusOutlineClass,
  // Unopinionated full-screen wrapper so Web's mobile hamburger menu owns panel fade & row stagger.
  'fullscreen-menu': cn('fixed inset-0 z-65', focusOutlineClass),
}

export type DialogProps<Payload = unknown> = DialogPrimitive.Root.Props<Payload>

export function Dialog<Payload = unknown>({ open, ...props }: DialogProps<Payload>) {
  // Base UI skips `data-starting-style` when a Dialog mounts already `open={true}` (e.g., lazy modals
  // gated by `useHasOpened`). Deferring the initial `open` by one synchronous layout tick lets Base UI
  // run its own `false -> true` starting transition before the first paint so initial open animates cleanly.
  const [deferInitialOpen, setDeferInitialOpen] = useState(() => open === true)

  useIsomorphicLayoutEffect(() => {
    if (!deferInitialOpen) {
      return
    }
    let active = true
    queueMicrotask(() => {
      if (active) {
        setDeferInitialOpen(false)
      }
    })
    return () => {
      active = false
    }
  }, [deferInitialOpen])

  const resolvedOpen = open === undefined
    ? undefined
    : deferInitialOpen
      ? false
      : open

  return <DialogPrimitive.Root open={resolvedOpen} {...props} />
}

export function DialogTrigger({ className, ...props }: DialogPrimitive.Trigger.Props) {
  return (
    <DialogPrimitive.Trigger
      data-slot="dialog-trigger"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

export function DialogPortal(props: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal {...props} />
}

export function DialogClose({ className, ...props }: DialogPrimitive.Close.Props) {
  return (
    <DialogPrimitive.Close
      data-slot="dialog-close"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

export type DialogBackdropProps = DialogPrimitive.Backdrop.Props & {
  variant?: DialogVariant
}

export function DialogBackdrop({
  className,
  variant = 'default',
  forceRender,
  ...props
}: DialogBackdropProps) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-backdrop"
      data-dialog-variant={variant}
      forceRender={forceRender ?? variant === 'crop'}
      className={mergeClassName(backdropVariantClasses[variant], className)}
      {...props}
    />
  )
}

export function DialogOverlay(props: DialogBackdropProps) {
  return <DialogBackdrop {...props} />
}

export type DialogViewportProps = DialogPrimitive.Viewport.Props & {
  variant?: DialogVariant
}

export function DialogViewport({
  className,
  variant = 'default',
  ...props
}: DialogViewportProps) {
  return (
    <DialogPrimitive.Viewport
      data-slot="dialog-viewport"
      data-dialog-variant={variant}
      className={mergeClassName(viewportVariantClasses[variant], className)}
      {...props}
    />
  )
}

export type DialogPopupProps = DialogPrimitive.Popup.Props & {
  variant?: DialogVariant
}

export function DialogPopup({
  className,
  variant = 'default',
  ...props
}: DialogPopupProps) {
  return (
    <DialogPrimitive.Popup
      data-slot="dialog-content"
      data-dialog-variant={variant}
      className={mergeClassName(popupVariantClasses[variant], className)}
      {...props}
    />
  )
}

export type DialogCloseButtonProps = Omit<DialogPrimitive.Close.Props, 'children'> & {
  label?: string
}

export function DialogCloseButton({
  className,
  label = 'Close',
  ...props
}: DialogCloseButtonProps) {
  return (
    <DialogPrimitive.Close
      data-slot="dialog-close-button"
      aria-label={label}
      className={mergeClassName(
        cn(
          'inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-gray-600 transition-colors',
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
      <IconX className="size-4" stroke={1.8} aria-hidden="true" />
    </DialogPrimitive.Close>
  )
}

export type DialogContentProps = DialogPrimitive.Popup.Props & {
  variant?: DialogVariant
  showCloseButton?: boolean
  closeLabel?: string
  keepMounted?: boolean
  container?: DialogPrimitive.Portal.Props['container']
  hideBackdrop?: boolean
  forceRenderBackdrop?: boolean
  backdropClassName?: DialogPrimitive.Backdrop.Props['className']
  viewportClassName?: DialogPrimitive.Viewport.Props['className']
}

export function DialogContent({
  className,
  children,
  variant = 'default',
  showCloseButton = false,
  closeLabel = 'Close',
  keepMounted,
  container,
  hideBackdrop,
  forceRenderBackdrop,
  backdropClassName,
  viewportClassName,
  ...props
}: DialogContentProps) {
  const shouldHideBackdrop = hideBackdrop ?? variant === 'fullscreen-menu'

  return (
    <DialogPortal keepMounted={keepMounted} container={container}>
      {!shouldHideBackdrop && (
        <DialogBackdrop
          variant={variant}
          forceRender={forceRenderBackdrop}
          className={backdropClassName}
        />
      )}
      <DialogViewport variant={variant} className={viewportClassName}>
        <DialogPopup variant={variant} className={className} {...props}>
          {children}
          {showCloseButton && (
            <DialogCloseButton
              label={closeLabel}
              className="absolute top-3 right-3"
            />
          )}
        </DialogPopup>
      </DialogViewport>
    </DialogPortal>
  )
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        'flex shrink-0 items-center gap-3 border-b border-gray-200/80 px-5 py-4 dark:border-gray-800',
        className,
      )}
      {...props}
    />
  )
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        'flex shrink-0 flex-col-reverse justify-end gap-2 border-t border-gray-200/80 px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:pb-3.5 dark:border-gray-800',
        className,
      )}
      {...props}
    />
  )
}

export function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={mergeClassName(
        'min-w-0 flex-1 text-base font-semibold tracking-tight text-gray-950 dark:text-gray-100',
        className,
      )}
      {...props}
    />
  )
}

export function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={mergeClassName(
        'text-sm/6 text-gray-600 dark:text-gray-300',
        className,
      )}
      {...props}
    />
  )
}

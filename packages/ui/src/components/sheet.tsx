import type { ComponentProps } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { IconX } from '@tabler/icons-react'
import { cn } from '../lib/cn'

export type SheetSide = 'right' | 'left' | 'bottom'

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

const sheetSideClasses: Record<SheetSide, string> = {
  right:
    'inset-y-0 right-0 h-dvh w-full border-l sm:max-w-xl data-starting-style:translate-x-full data-ending-style:translate-x-full',
  left:
    'inset-y-0 left-0 h-dvh w-full border-r sm:max-w-xl data-starting-style:-translate-x-full data-ending-style:-translate-x-full',
  bottom:
    'inset-x-0 bottom-0 max-h-[90dvh] w-full rounded-t-2xl border-t data-starting-style:translate-y-full data-ending-style:translate-y-full',
}

export type SheetProps<Payload = unknown> = DialogPrimitive.Root.Props<Payload>

export function Sheet<Payload = unknown>(props: SheetProps<Payload>) {
  return <DialogPrimitive.Root {...props} />
}

export function SheetTrigger({ className, ...props }: DialogPrimitive.Trigger.Props) {
  return (
    <DialogPrimitive.Trigger
      data-slot="sheet-trigger"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

export function SheetPortal(props: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal {...props} />
}

export function SheetClose({ className, ...props }: DialogPrimitive.Close.Props) {
  return (
    <DialogPrimitive.Close
      data-slot="sheet-close"
      className={mergeClassName(focusOutlineClass, className)}
      {...props}
    />
  )
}

export type SheetBackdropProps = DialogPrimitive.Backdrop.Props

export function SheetBackdrop({ className, ...props }: SheetBackdropProps) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="sheet-backdrop"
      className={mergeClassName(
        'fixed inset-0 z-70 bg-black/45 backdrop-blur-xs transition-opacity duration-200 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none',
        className,
      )}
      {...props}
    />
  )
}

export function SheetOverlay(props: SheetBackdropProps) {
  return <SheetBackdrop {...props} />
}

export type SheetCloseButtonProps = Omit<DialogPrimitive.Close.Props, 'children'> & {
  label?: string
}

export function SheetCloseButton({
  className,
  label = 'Close',
  ...props
}: SheetCloseButtonProps) {
  return (
    <DialogPrimitive.Close
      data-slot="sheet-close-button"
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

export type SheetContentProps = DialogPrimitive.Popup.Props & {
  side?: SheetSide
  showCloseButton?: boolean
  closeLabel?: string
  keepMounted?: boolean
  container?: DialogPrimitive.Portal.Props['container']
  hideBackdrop?: boolean
  backdropClassName?: DialogPrimitive.Backdrop.Props['className']
}

export function SheetContent({
  className,
  children,
  side = 'right',
  showCloseButton = false,
  closeLabel = 'Close',
  keepMounted,
  container,
  hideBackdrop = false,
  backdropClassName,
  ...props
}: SheetContentProps) {
  return (
    <SheetPortal keepMounted={keepMounted} container={container}>
      {!hideBackdrop && <SheetBackdrop className={backdropClassName} />}
      <DialogPrimitive.Popup
        data-slot="sheet-content"
        data-sheet-side={side}
        className={mergeClassName(
          cn(
            'fixed z-70 flex flex-col overflow-hidden border-gray-200/80 bg-white text-gray-900 shadow-[0_20px_50px_rgba(0,0,0,0.2)]',
            'transition-[translate,opacity] duration-250 ease-(--ease-apple-spring) data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-200 motion-reduce:transition-none',
            'dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100 dark:shadow-[0_24px_60px_rgba(0,0,0,0.55)]',
            sheetSideClasses[side],
            focusOutlineClass,
          ),
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetCloseButton
            label={closeLabel}
            className="absolute top-3 right-3"
          />
        )}
      </DialogPrimitive.Popup>
    </SheetPortal>
  )
}

export function SheetHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-header"
      className={cn(
        'flex shrink-0 items-center gap-3 border-b border-gray-200/80 px-5 py-4 dark:border-gray-800',
        className,
      )}
      {...props}
    />
  )
}

export function SheetBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-body"
      className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', className)}
      {...props}
    />
  )
}

export function SheetFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        'flex shrink-0 flex-col-reverse gap-2 border-t border-gray-200/80 px-5 py-3.5 sm:flex-row sm:justify-end dark:border-gray-800',
        className,
      )}
      {...props}
    />
  )
}

export function SheetTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="sheet-title"
      className={mergeClassName(
        'min-w-0 flex-1 text-base font-semibold tracking-tight text-gray-950 dark:text-gray-100',
        className,
      )}
      {...props}
    />
  )
}

export function SheetDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="sheet-description"
      className={mergeClassName(
        'text-sm/6 text-gray-600 dark:text-gray-300',
        className,
      )}
      {...props}
    />
  )
}

import * as DialogPrimitive from '@radix-ui/react-dialog'
import { IconX } from '@tabler/icons-react'
import * as React from 'react'
import { buttonStyles } from '../../app/ui'
import { cn } from '../../lib/cn'
import { FloatingNoticeProvider } from '../FloatingNotice'

const Dialog = DialogPrimitive.Root
const DialogClose = DialogPrimitive.Close
const DialogPortal = DialogPrimitive.Portal

function DialogOverlay({
  ref,
  className,
  variant = 'default',
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay> & {
  ref?: React.RefObject<React.ComponentRef<typeof DialogPrimitive.Overlay> | null>
  variant?: DialogContentVariant
}) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      data-dialog-overlay={variant}
      className={cn(
        'fixed inset-0',
        variant === 'alert'
          ? 'z-80 data-[state=closed]:animate-none motion-safe:animate-[dialog-overlay-in_200ms_ease-out]'
          : cn(
              variant === 'crop'
                ? 'z-75'
                : 'z-60',
              'motion-safe:data-[state=open]:animate-[dialog-overlay-in_150ms_cubic-bezier(0.22,1,0.36,1)] motion-safe:data-[state=closed]:animate-[dialog-overlay-out_150ms_ease-out]',
            ),
        variant === 'crop'
          ? 'bg-gray-200/[0.18] backdrop-blur-[20px] backdrop-saturate-150 dark:bg-gray-900/[0.18]'
          : variant === 'alert'
            ? 'bg-black/40 backdrop-blur-[2px]'
            : 'bg-black/45 backdrop-blur-md',
        className,
      )}
      {...props}
    />
  )
}
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

type DialogContentVariant = 'alert' | 'crop' | 'default' | 'sheet'

const dialogContentBase = {
  // alert：沿用旧删除确认框的尺寸与入场动画；Radix 负责焦点与键盘行为。
  // 层级高于 sheet / default（z-70）：确认框可能从打开的编辑抽屉里弹出。
  alert: `
    fixed top-1/2 left-1/2 z-80 w-[calc(100%-2rem)] max-w-md
    -translate-x-1/2 -translate-y-1/2 rounded-2xl admin-surface shadow-xl
    p-6
    ring-1 ring-gray-900/10 dark:ring-white/10
    motion-safe:animate-[dialogEnter_240ms_cubic-bezier(0.25,1,0.5,1)]
  `,
  // crop：移动端全屏、桌面端大尺寸工作区；不做 scale 动画，避免破坏裁剪器测量。
  // 层级高于 sheet / default（z-70），但低于 alert（z-80）与 toast（z-90）。
  crop: `
    fixed inset-0 z-75 flex flex-col overflow-hidden border-gray-200
    bg-white dark:border-white/12 dark:bg-[#1c1c1e]
    motion-safe:data-[state=open]:animate-[dialog-crop-content-in_200ms_cubic-bezier(0.22,1,0.36,1)]
    motion-safe:data-[state=closed]:animate-[dialog-crop-content-out_150ms_ease-out]
    sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-[min(90dvh,52rem)]
    sm:w-[min(92vw,64rem)] sm:-translate-x-1/2 sm:-translate-y-1/2
    sm:rounded-2xl sm:border sm:shadow-xl
    sm:ring-1 sm:ring-black/8 dark:sm:ring-white/10
  `,
  // 默认：始终居中浮层
  default: `
    fixed top-1/2 left-1/2 z-70 flex max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl
    -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden
    rounded-2xl admin-surface shadow-xl ring-1 ring-black/10
    dark:ring-white/10
    motion-safe:data-[state=open]:animate-[dialog-content-in_200ms_cubic-bezier(0.22,1,0.36,1)]
    motion-safe:data-[state=closed]:animate-[dialog-content-out_150ms_ease-out]
  `,
  // sheet：移动端全屏，>=sm 退化为居中浮层；避免 vaul 那种 fixed+transform 触发的键盘异常。
  // 详情保持聚焦工作区，宽度独立于页面的侧栏与内容网格。
  sheet: `
    fixed inset-0 z-70 flex flex-col overflow-hidden admin-surface
    motion-safe:data-[state=open]:animate-[dialog-content-in_200ms_cubic-bezier(0.22,1,0.36,1)]
    motion-safe:data-[state=closed]:animate-[dialog-content-out_150ms_ease-out]
    sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[85dvh] sm:w-[calc(100%-2rem)] sm:max-w-3xl
    sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl
    sm:shadow-xl sm:ring-1 sm:ring-black/10 dark:sm:ring-white/10
  `,
} as const satisfies Record<DialogContentVariant, string>

function isToastInteraction(event: Event) {
  const target = event.target
  return target instanceof Element && target.closest('[data-notice-viewport="toast"]') !== null
}

function DialogContent({
  ref,
  className,
  children,
  variant = 'default',
  onOverlayClick,
  onPointerDownOutside,
  onInteractOutside,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  ref?: React.RefObject<React.ComponentRef<typeof DialogPrimitive.Content> | null>
  variant?: DialogContentVariant
  onOverlayClick?: () => void
}) {
  const overlayRef = React.useRef<HTMLDivElement>(null)
  return (
    <DialogPortal>
      <DialogOverlay
        ref={overlayRef}
        variant={variant}
        onClick={onOverlayClick && ((event) => {
          if (event.button === 0 && !event.ctrlKey && event.currentTarget.dataset.state === 'open')
            onOverlayClick()
        })}
      />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(dialogContentBase[variant], className)}
        onPointerDownOutside={(event) => {
          // A nested Select can take Radix's outside dismissal. Handle the backdrop on click once.
          if (isToastInteraction(event) || (onOverlayClick && event.target === overlayRef.current)) {
            event.preventDefault()
            return
          }
          onPointerDownOutside?.(event)
        }}
        onInteractOutside={(event) => {
          if (isToastInteraction(event)) {
            event.preventDefault()
            return
          }
          onInteractOutside?.(event)
        }}
        {...props}
      >
        <FloatingNoticeProvider local>{children}</FloatingNoticeProvider>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}
DialogContent.displayName = DialogPrimitive.Content.displayName

function DialogHeader({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center border-b border-gray-200 px-5 py-4 dark:border-gray-800',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

function DialogTitle({
  ref,
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title> & {
  ref?: React.RefObject<React.ComponentRef<typeof DialogPrimitive.Title> | null>
}) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn('min-w-0 flex-1', className)}
      {...props}
    />
  )
}
DialogTitle.displayName = DialogPrimitive.Title.displayName

function DialogDescription({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn('text-sm text-gray-600 dark:text-gray-300', className)}
      {...props}
    />
  )
}
DialogDescription.displayName = DialogPrimitive.Description.displayName

function DialogCloseButton({ className, disabled }: { className?: string, disabled?: boolean }) {
  return (
    <DialogClose asChild>
      <button
        type="button"
        disabled={disabled}
        className={cn(buttonStyles.icon, 'ml-3 size-11', className)}
        aria-label="Close"
      >
        <IconX className="size-4" stroke={1.8} aria-hidden="true" />
      </button>
    </DialogClose>
  )
}

interface ConfirmAlertDialogProps {
  cancelLabel?: string
  confirmLabel: string
  description: string
  detail?: React.ReactNode
  fallbackReturnFocusRef?: React.RefObject<HTMLElement | null>
  onCancel: () => void
  onConfirm: () => void
  open: boolean
  pending?: boolean
  returnFocusRef?: React.RefObject<HTMLElement | null>
  title: string
}

function ConfirmAlertDialog({
  cancelLabel = 'Cancel',
  confirmLabel,
  description,
  detail,
  fallbackReturnFocusRef,
  onCancel,
  onConfirm,
  open,
  pending = false,
  returnFocusRef,
  title,
}: ConfirmAlertDialogProps) {
  const cancelButtonRef = React.useRef<HTMLButtonElement | null>(null)
  const hasReturnFocusTarget = Boolean(returnFocusRef || fallbackReturnFocusRef)

  const resolveReturnFocusTarget = () => {
    if (returnFocusRef?.current?.isConnected) {
      return returnFocusRef.current
    }
    if (fallbackReturnFocusRef?.current?.isConnected) {
      return fallbackReturnFocusRef.current
    }
    return null
  }

  const handleClose = () => {
    if (pending) {
      return
    }
    onCancel()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen && !pending) {
          handleClose()
        }
      }}
    >
      <DialogContent
        role="alertdialog"
        aria-modal="true"
        variant="alert"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          cancelButtonRef.current?.focus()
        }}
        onCloseAutoFocus={hasReturnFocusTarget
          ? (event) => {
              const target = resolveReturnFocusTarget()
              if (target) {
                event.preventDefault()
                target.focus()
              }
            }
          : undefined}
        onEscapeKeyDown={(event) => {
          if (pending) {
            event.preventDefault()
          }
        }}
        onPointerDownOutside={(event) => {
          if (pending) {
            event.preventDefault()
          }
        }}
      >
        <DialogTitle className="text-base font-semibold text-gray-900 dark:text-gray-100">
          {title}
        </DialogTitle>
        {detail
          ? (
              <div className="mt-2 space-y-2">
                <DialogDescription>{description}</DialogDescription>
                {detail}
              </div>
            )
          : (
              <DialogDescription className="mt-2">
                {description}
              </DialogDescription>
            )}
        <div className="mt-5 flex justify-end gap-3">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={handleClose}
            disabled={pending}
            className={buttonStyles.secondary}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className={buttonStyles.danger}
          >
            {confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export {
  ConfirmAlertDialog,
  Dialog,
  DialogClose,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
}

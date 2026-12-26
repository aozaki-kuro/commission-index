import type { ReactNode, RefObject } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@commission-index/ui/alert-dialog'
import { useRef } from 'react'

export interface ConfirmAlertDialogProps {
  cancelLabel?: string
  confirmLabel: string
  description: string
  detail?: ReactNode
  fallbackReturnFocusRef?: RefObject<HTMLElement | null>
  onCancel: () => void
  onConfirm: () => void
  open: boolean
  pending?: boolean
  returnFocusRef?: RefObject<HTMLElement | null>
  title: string
}

export function ConfirmAlertDialog({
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
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null)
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

  return (
    <AlertDialog
      open={open}
      onOpenChange={(isOpen, eventDetails) => {
        if (!isOpen) {
          if (pending) {
            eventDetails.cancel()
            return
          }
          onCancel()
        }
      }}
    >
      <AlertDialogContent
        initialFocus={cancelButtonRef}
        finalFocus={hasReturnFocusTarget
          ? () => resolveReturnFocusTarget() ?? true
          : undefined}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
          {detail}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            ref={cancelButtonRef}
            type="button"
            disabled={pending}
          >
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            type="button"
            variant="destructive"
            onClick={onConfirm}
            disabled={pending}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

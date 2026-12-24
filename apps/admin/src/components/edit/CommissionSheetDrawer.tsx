import type { ReactNode, RefObject } from 'react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  ConfirmAlertDialog,
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'

/** Runs `action` now when the draft is clean, otherwise only after the user confirms discarding it. */
export type DiscardGuard = (action: () => void) => void

interface CommissionSheetDrawerProps {
  children: (controls: {
    onDirtyChange: (isDirty: boolean) => void
    onRequestClose: () => void
  }) => ReactNode
  discardDescription: string
  discardGuardRef?: RefObject<DiscardGuard | null>
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
  open: boolean
  title: ReactNode
  titleAriaLabel?: string
  titleAttr?: string
}

export function CommissionSheetDrawer({
  children,
  discardDescription,
  discardGuardRef,
  onClose,
  onCloseAutoFocus,
  open,
  title,
  titleAriaLabel,
  titleAttr,
}: CommissionSheetDrawerProps) {
  const isDirtyRef = useRef(false)
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | null>(null)
  const handleDirtyChange = useCallback((isDirty: boolean) => {
    isDirtyRef.current = isDirty
  }, [])
  const openRef = useRef(open)
  useLayoutEffect(() => {
    openRef.current = open
  }, [open])
  const guardDiscard = useCallback<DiscardGuard>((action) => {
    if (openRef.current && isDirtyRef.current) {
      setPendingDiscard(() => action)
      return
    }
    action()
  }, [])
  useLayoutEffect(() => {
    if (!discardGuardRef || !open)
      return
    discardGuardRef.current = guardDiscard
    return () => {
      if (discardGuardRef.current === guardDiscard)
        discardGuardRef.current = null
    }
  }, [discardGuardRef, guardDiscard, open])

  const handleRequestClose = useCallback(() => {
    guardDiscard(onClose)
  }, [guardDiscard, onClose])

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(isOpen) => {
          if (!isOpen)
            handleRequestClose()
        }}
      >
        <DialogContent
          variant="sheet"
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          onOverlayClick={handleRequestClose}
        >
          <DialogHeader className="pt-[max(1rem,env(safe-area-inset-top))] sm:pt-4">
            <DialogTitle
              aria-label={titleAriaLabel}
              title={titleAttr}
            >
              {title}
            </DialogTitle>
            <DialogCloseButton />
          </DialogHeader>
          {children({
            onDirtyChange: handleDirtyChange,
            onRequestClose: handleRequestClose,
          })}
        </DialogContent>
      </Dialog>
      <ConfirmAlertDialog
        open={pendingDiscard !== null}
        title="Discard unsaved changes?"
        description={discardDescription}
        cancelLabel="Keep editing"
        confirmLabel="Discard"
        onCancel={() => setPendingDiscard(null)}
        onConfirm={() => {
          const action = pendingDiscard
          setPendingDiscard(null)
          action?.()
        }}
      />
    </>
  )
}

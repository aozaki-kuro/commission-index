import type { ReactNode, RefObject } from 'react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { buttonStyles } from '../../app/ui'
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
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
  open,
  title,
  titleAriaLabel,
  titleAttr,
}: CommissionSheetDrawerProps) {
  const isDirtyRef = useRef(false)
  const keepEditingButtonRef = useRef<HTMLButtonElement | null>(null)
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | null>(null)
  const handleDirtyChange = useCallback((isDirty: boolean) => {
    isDirtyRef.current = isDirty
  }, [])
  const openRef = useRef(open)
  openRef.current = open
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
        <DialogContent variant="sheet" aria-describedby={undefined} onOverlayClick={handleRequestClose}>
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
      <Dialog
        open={pendingDiscard !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen)
            setPendingDiscard(null)
        }}
      >
        <DialogContent
          role="alertdialog"
          aria-modal="true"
          variant="alert"
          className="max-w-md p-6"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            keepEditingButtonRef.current?.focus()
          }}
        >
          <DialogTitle className="text-base font-semibold text-gray-900 dark:text-gray-100">
            Discard unsaved changes?
          </DialogTitle>
          <DialogDescription className="mt-2">
            {discardDescription}
          </DialogDescription>
          <div className="mt-5 flex justify-end gap-3">
            <button
              ref={keepEditingButtonRef}
              type="button"
              onClick={() => setPendingDiscard(null)}
              className={buttonStyles.secondary}
            >
              Keep editing
            </button>
            <button
              type="button"
              onClick={() => {
                const action = pendingDiscard
                setPendingDiscard(null)
                action?.()
              }}
              className={buttonStyles.danger}
            >
              Discard
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

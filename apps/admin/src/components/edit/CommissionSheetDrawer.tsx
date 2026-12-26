import type { DialogProps } from '@commission-index/ui/dialog'
import type { ReactNode, RefObject } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogCloseButton,
  DialogHeader,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
} from '@commission-index/ui/dialog'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { FloatingNoticeProvider } from '../FloatingNotice'
import { ConfirmAlertDialog } from './ConfirmAlertDialog'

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

type DialogOpenChangeHandler = NonNullable<DialogProps['onOpenChange']>

function isToastInteraction(target: EventTarget | null) {
  return target instanceof Element && target.closest('[data-notice-viewport="toast"]') !== null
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

  const handleDialogOpenChange = useCallback<DialogOpenChangeHandler>((isOpen, eventDetails) => {
    if (isOpen) {
      return
    }
    if (eventDetails.reason === 'outside-press' && isToastInteraction(eventDetails.event?.target ?? null)) {
      eventDetails.cancel()
      return
    }
    if (openRef.current && isDirtyRef.current) {
      eventDetails.cancel()
      setPendingDiscard(() => onClose)
      return
    }
    onClose()
  }, [onClose])

  const handleFinalFocus = useCallback(() => {
    if (!onCloseAutoFocus) {
      return true
    }
    let prevented = false
    const syntheticEvent = {
      preventDefault() {
        prevented = true
      },
      get defaultPrevented() {
        return prevented
      },
    } as Event
    onCloseAutoFocus(syntheticEvent)
    return !prevented
  }, [onCloseAutoFocus])

  return (
    <>
      <Dialog open={open} onOpenChange={handleDialogOpenChange}>
        <DialogPortal>
          <DialogBackdrop variant="default" data-dialog-overlay="sheet" />
          <DialogViewport variant="default" className="pointer-events-none p-0">
            <DialogPopup
              variant="default"
              aria-describedby={undefined}
              className="pointer-events-auto h-dvh max-h-dvh w-full max-w-none rounded-none border-0 sm:h-auto sm:max-h-[85dvh] sm:w-[calc(100%-2rem)] sm:max-w-3xl sm:rounded-2xl sm:border"
              finalFocus={onCloseAutoFocus
                ? handleFinalFocus
                : undefined}
            >
              <FloatingNoticeProvider local>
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
              </FloatingNoticeProvider>
            </DialogPopup>
          </DialogViewport>
        </DialogPortal>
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

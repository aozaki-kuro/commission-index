import type { AlertProps } from '@commission-index/ui/alert'
import type { ReactNode } from 'react'
import type { NoticeTone } from '../hooks/useToast'
import { Alert } from '@commission-index/ui/alert'
import { Button } from '@commission-index/ui/button'
import { ToastProvider, useToast } from '@commission-index/ui/toast'
import { IconX } from '@tabler/icons-react'
import { createContext, use, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../lib/cn'

interface NoticeViewportContextValue {
  viewport: HTMLDivElement | null
  isLocal: boolean
  registerLocalSlot: (node: HTMLDivElement | null) => void
}

const NoticeViewportContext = createContext<NoticeViewportContextValue>({
  viewport: null,
  isLocal: false,
  registerLocalSlot: () => {},
})

const pageToneClasses: Record<NoticeTone, string> = {
  neutral: 'text-gray-800 dark:text-gray-200',
  success: 'border-emerald-300/80 text-emerald-800 dark:border-emerald-700/70 dark:text-emerald-300',
  error: 'border-red-300/80 text-red-700 dark:border-red-800/80 dark:text-red-300',
  warning: 'border-amber-300/80 text-amber-900 dark:border-amber-700/70 dark:text-amber-200',
}

const dialogAlertVariant: Record<NoticeTone, Exclude<NonNullable<AlertProps['variant']>, 'glass'>> = {
  neutral: 'default',
  success: 'success',
  error: 'destructive',
  warning: 'warning',
}

function DismissButton({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      onClick={onDismiss}
      aria-label="Dismiss notification"
      className="-m-1 shrink-0 text-current/70 hover:text-current pointer-coarse:-m-2 pointer-coarse:size-11"
    >
      <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
    </Button>
  )
}

function DialogInlineNotice({
  children,
  tone,
  onDismiss,
}: {
  children: ReactNode
  tone: NoticeTone
  onDismiss?: () => void
}) {
  return (
    <Alert
      variant={dialogAlertVariant[tone]}
      role={tone === 'error'
        ? 'alert'
        : 'status'}
      aria-live={tone === 'error'
        ? 'assertive'
        : 'polite'}
      aria-atomic="true"
      className="min-h-0 max-h-48 overflow-y-auto rounded-none border-x-0 border-b-0 px-5 py-3 text-sm"
    >
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {onDismiss && <DismissButton onDismiss={onDismiss} />}
    </Alert>
  )
}

function PageNoticeCard({
  children,
  tone,
  onDismiss,
}: {
  children: ReactNode
  tone: NoticeTone
  onDismiss?: () => void
}) {
  return (
    <Alert
      variant="glass"
      role={tone === 'error'
        ? 'alert'
        : 'status'}
      aria-live={tone === 'error'
        ? 'assertive'
        : 'polite'}
      aria-atomic="true"
      className={cn(
        'pointer-events-auto min-h-0 max-w-full gap-3 overflow-y-auto px-4 py-3 text-sm',
        pageToneClasses[tone],
      )}
    >
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {onDismiss && <DismissButton onDismiss={onDismiss} />}
    </Alert>
  )
}

function DeclarativeToastBridge({
  children,
  tone,
  onDismiss,
}: {
  children: ReactNode
  tone: NoticeTone
  onDismiss?: () => void
}) {
  const toast = useToast()
  const toastId = `floating-notice:${useId()}`
  const onDismissRef = useRef(onDismiss)
  const hasPushedRef = useRef(false)
  const isProgrammaticDismissRef = useRef(false)

  useEffect(() => {
    onDismissRef.current = onDismiss
  }, [onDismiss])

  useEffect(() => {
    const durationMs = tone === 'error'
      ? 0
      : 2500
    const handleClose = () => {
      if (isProgrammaticDismissRef.current) {
        return
      }
      onDismissRef.current?.()
    }

    if (!hasPushedRef.current) {
      hasPushedRef.current = true
      isProgrammaticDismissRef.current = false
      toast.push({
        id: toastId,
        description: children,
        tone,
        durationMs,
        dismissible: Boolean(onDismissRef.current),
        onClose: handleClose,
      })
    }
    else {
      toast.update(toastId, {
        description: children,
        tone,
        durationMs,
        dismissible: Boolean(onDismissRef.current),
        onClose: handleClose,
      })
    }
  }, [
    children,
    toast,
    toastId,
    tone,
  ])

  useEffect(() => {
    return () => {
      if (hasPushedRef.current) {
        hasPushedRef.current = false
        isProgrammaticDismissRef.current = true
        toast.dismiss(toastId)
      }
    }
  }, [toast, toastId])

  return null
}

/** Places dialog-scoped notices immediately above a fixed footer so errors never cover action buttons. */
export function DialogNoticeSlot() {
  const { isLocal, registerLocalSlot } = use(NoticeViewportContext)
  if (!isLocal) {
    return null
  }

  return (
    <div
      ref={registerLocalSlot}
      data-notice-viewport="dialog"
      className="max-h-[min(14rem,35dvh)] shrink-0 overflow-y-auto overscroll-contain empty:hidden"
    />
  )
}

export function FloatingNoticeProvider({
  children,
  local = false,
}: {
  children: ReactNode
  local?: boolean
}) {
  const [fallbackViewport, setFallbackViewport] = useState<HTMLDivElement | null>(null)
  const [customLocalViewport, setCustomLocalViewport] = useState<HTMLDivElement | null>(null)

  const registerLocalSlot = useCallback((node: HTMLDivElement | null) => {
    setCustomLocalViewport(node)
  }, [])

  const activeViewport = local
    ? (customLocalViewport ?? fallbackViewport)
    : fallbackViewport

  const viewportContextValue = useMemo<NoticeViewportContextValue>(() => ({
    viewport: activeViewport,
    isLocal: local,
    registerLocalSlot,
  }), [
    activeViewport,
    local,
    registerLocalSlot,
  ])

  if (local) {
    return (
      <NoticeViewportContext value={viewportContextValue}>
        {children}
        {customLocalViewport === null && (
          <div
            ref={setFallbackViewport}
            data-notice-viewport="dialog"
            className="max-h-[min(14rem,35dvh)] shrink-0 overflow-y-auto overscroll-contain empty:hidden"
          />
        )}
      </NoticeViewportContext>
    )
  }

  return (
    <ToastProvider timeout={2500} limit={5} enablePersistentNotices={false}>
      <NoticeViewportContext value={viewportContextValue}>
        {children}
        <div
          ref={setFallbackViewport}
          data-notice-viewport="page"
          className="pointer-events-none fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 z-40 flex max-h-[calc(100dvh-2rem)] flex-col items-stretch gap-2 sm:left-auto sm:w-full sm:max-w-sm"
        />
      </NoticeViewportContext>
    </ToastProvider>
  )
}

export function FloatingNotice({
  children,
  tone = 'neutral',
  placement = 'default',
  onDismiss,
}: {
  children: ReactNode
  tone?: NoticeTone
  placement?: 'default' | 'toast'
  onDismiss?: () => void
}) {
  const { viewport, isLocal } = use(NoticeViewportContext)

  if (!children) {
    return null
  }

  if (placement === 'toast') {
    return (
      <DeclarativeToastBridge tone={tone} onDismiss={onDismiss}>
        {children}
      </DeclarativeToastBridge>
    )
  }

  if (!viewport) {
    return null
  }

  return createPortal(
    isLocal
      ? (
          <DialogInlineNotice tone={tone} onDismiss={onDismiss}>
            {children}
          </DialogInlineNotice>
        )
      : (
          <PageNoticeCard tone={tone} onDismiss={onDismiss}>
            {children}
          </PageNoticeCard>
        ),
    viewport,
  )
}

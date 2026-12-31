import type {
  ToastManager,
  ToastManagerAddOptions,
  ToastManagerUpdateOptions,
  ToastObject,
} from '@base-ui/react/toast'
import type { ReactNode, RefObject } from 'react'
import { Toast as ToastPrimitive } from '@base-ui/react/toast'
import { IconAlertCircle, IconAlertTriangle, IconCheck, IconX } from '@tabler/icons-react'
import { createContext, use, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { cn, focusOutlineClass, mergeClassName } from '../lib/cn'

export type ToastTone = 'neutral' | 'success' | 'error' | 'warning'

interface ToastData {
  tone?: ToastTone
  dismissible?: boolean
  hideIcon?: boolean
}

export interface ToastOptions {
  id?: string
  message?: ReactNode
  title?: ReactNode
  description?: ReactNode
  tone?: ToastTone
  /** Auto-dismiss delay in ms. Defaults to provider timeout (2500ms). Pass 0 to persist. */
  durationMs?: number
  dismissible?: boolean
  hideIcon?: boolean
  onClose?: () => void
  onRemove?: () => void
}

type ToastUpdateOptions = Partial<Omit<ToastOptions, 'id'>>

export interface ToastActions {
  push: (options: ToastOptions) => string
  dismiss: (id?: string) => void
  update: (id: string, options: ToastUpdateOptions) => void
}

const toneClasses: Record<ToastTone, string> = {
  neutral: 'text-gray-800 dark:text-gray-200',
  success: 'border-emerald-300/80 text-emerald-800 dark:border-emerald-700/70 dark:text-emerald-300',
  warning: 'border-amber-300/80 text-amber-900 dark:border-amber-700/70 dark:text-amber-200',
  error: 'border-red-300/80 text-red-700 dark:border-red-800/80 dark:text-red-300',
}

const viewportClassName
  = 'pointer-events-none fixed top-[max(1rem,env(safe-area-inset-top))] right-4 left-4 z-90 flex max-h-[calc(100dvh-2rem)] flex-col items-stretch gap-2 sm:left-auto sm:w-auto sm:min-w-60 sm:max-w-sm sm:items-end'

const noopToastActions: ToastActions = {
  push: options => options.id ?? '',
  dismiss: () => {},
  update: () => {},
}

const ToastActionsContext = createContext<ToastActions>(noopToastActions)

function toBaseToastAddOptions(
  options: ToastOptions,
  defaultTimeout: number,
): ToastManagerAddOptions<ToastData> {
  const tone = options.tone ?? 'success'
  return {
    id: options.id,
    title: options.title,
    description: options.description ?? options.message,
    type: tone,
    timeout: options.durationMs ?? defaultTimeout,
    priority: tone === 'error'
      ? 'high'
      : 'low',
    onClose: options.onClose,
    onRemove: options.onRemove,
    data: {
      tone,
      dismissible: options.dismissible ?? true,
      hideIcon: options.hideIcon ?? false,
    },
  }
}

function toBaseToastUpdateOptions(
  options: ToastUpdateOptions,
  prevData?: ToastData,
): ToastManagerUpdateOptions<ToastData> {
  const next: ToastManagerUpdateOptions<ToastData> = {}
  if (options.title !== undefined) {
    next.title = options.title
  }
  if (options.description !== undefined || options.message !== undefined) {
    next.description = options.description ?? options.message
  }
  if (options.tone !== undefined) {
    next.type = options.tone
    next.priority = options.tone === 'error'
      ? 'high'
      : 'low'
  }
  if (options.durationMs !== undefined) {
    next.timeout = options.durationMs
  }
  if (options.onClose !== undefined) {
    next.onClose = options.onClose
  }
  if (options.onRemove !== undefined) {
    next.onRemove = options.onRemove
  }
  if (
    options.tone !== undefined
    || options.dismissible !== undefined
    || options.hideIcon !== undefined
  ) {
    const nextData: ToastData = { ...prevData }
    if (options.tone !== undefined) {
      nextData.tone = options.tone
    }
    if (options.dismissible !== undefined) {
      nextData.dismissible = options.dismissible
    }
    if (options.hideIcon !== undefined) {
      nextData.hideIcon = options.hideIcon
    }
    next.data = nextData
  }
  return next
}

function ToastToneIcon({ tone }: { tone: ToastTone }) {
  if (tone === 'success') {
    return <IconCheck className="mt-0.5 size-4 shrink-0" stroke={1.8} aria-hidden="true" />
  }
  if (tone === 'error') {
    return <IconAlertCircle className="mt-0.5 size-4 shrink-0" stroke={1.8} aria-hidden="true" />
  }
  if (tone === 'warning') {
    return <IconAlertTriangle className="mt-0.5 size-4 shrink-0" stroke={1.8} aria-hidden="true" />
  }
  return null
}

function resolveToastTone(toast: ToastObject<ToastData>): ToastTone {
  const candidate = toast.data?.tone ?? toast.type
  if (
    candidate === 'neutral'
    || candidate === 'success'
    || candidate === 'error'
    || candidate === 'warning'
  ) {
    return candidate
  }
  return 'neutral'
}

const useIsomorphicLayoutEffect = typeof document !== 'undefined'
  ? useLayoutEffect
  : useEffect

interface ToastStoreActions {
  add: ReturnType<typeof ToastPrimitive.useToastManager<ToastData>>['add']
  close: ReturnType<typeof ToastPrimitive.useToastManager<ToastData>>['close']
  update: ReturnType<typeof ToastPrimitive.useToastManager<ToastData>>['update']
}

function ToastViewportRenderer({
  actionsRef,
  className,
}: {
  actionsRef: RefObject<ToastStoreActions | null>
  className?: ToastPrimitive.Viewport.Props['className']
}) {
  const { toasts, add, close, update } = ToastPrimitive.useToastManager<ToastData>()

  // Sync imperative store actions into the provider ref before sibling children effects run,
  // keeping ToastProvider and its children unsubscribed from `toasts` state changes.
  useIsomorphicLayoutEffect(() => {
    actionsRef.current = { add, close, update }
  }, [actionsRef, add, close, update])

  return (
    <ToastPrimitive.Portal>
      <ToastPrimitive.Viewport
        data-slot="toast-viewport"
        data-toast-viewport="top-right"
        data-notice-viewport="toast"
        className={mergeClassName(cn(viewportClassName, focusOutlineClass), className)}
      >
        {toasts.map((toast) => {
          const tone = resolveToastTone(toast)
          const showIcon = !toast.data?.hideIcon
          const dismissible = toast.data?.dismissible !== false

          return (
            <ToastPrimitive.Root
              key={toast.id}
              toast={toast}
              data-slot="toast-root"
              data-toast-tone={tone}
              swipeDirection={['right', 'up']}
              className={cn(
                'menu-glass pointer-events-auto relative flex w-full items-start gap-2.5 px-3.5 py-2.5 text-caption/5',
                'transition-[opacity,translate] duration-200 ease-(--ease-enter) data-starting-style:-translate-y-2 data-starting-style:opacity-0 data-ending-style:translate-x-4 data-ending-style:opacity-0 data-limited:pointer-events-none data-limited:opacity-0 motion-reduce:transition-none',
                toneClasses[tone],
                focusOutlineClass,
              )}
            >
              {showIcon && <ToastToneIcon tone={tone} />}
              <ToastPrimitive.Content
                data-slot="toast-content"
                className="flex min-w-0 flex-1 flex-col gap-0.5 break-words"
              >
                {toast.title != null
                  ? (
                      <>
                        <ToastPrimitive.Title
                          data-slot="toast-title"
                          className="text-caption font-semibold tracking-tight"
                        >
                          {toast.title}
                        </ToastPrimitive.Title>
                        {toast.description != null && (
                          <ToastPrimitive.Description
                            data-slot="toast-description"
                            className="text-caption/5"
                          >
                            {toast.description}
                          </ToastPrimitive.Description>
                        )}
                      </>
                    )
                  : toast.description != null
                    ? (
                        <ToastPrimitive.Title
                          data-slot="toast-title"
                          className={cn(
                            'text-caption/5 tracking-normal',
                            tone === 'success'
                              ? 'font-medium'
                              : 'font-normal',
                          )}
                        >
                          {toast.description}
                        </ToastPrimitive.Title>
                      )
                    : null}
              </ToastPrimitive.Content>
              {dismissible && (
                <ToastPrimitive.Close
                  data-slot="toast-close"
                  aria-label="Dismiss notification"
                  className={cn(
                    '-m-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-current/70 transition-colors',
                    'hover:bg-gray-900/6 hover:text-current dark:hover:bg-white/10',
                    'pointer-coarse:-m-2 pointer-coarse:size-11',
                    focusOutlineClass,
                  )}
                >
                  <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
                </ToastPrimitive.Close>
              )}
            </ToastPrimitive.Root>
          )
        })}
      </ToastPrimitive.Viewport>
    </ToastPrimitive.Portal>
  )
}

export interface ToastProviderProps {
  children: ReactNode
  /** Default auto-dismiss delay (ms) for top-right transient toasts. Defaults to 2500. */
  timeout?: number
  /** Maximum visible toasts per viewport before older ones become limited. Defaults to 5. */
  limit?: number
  /** Optional external Base UI toast manager. */
  toastManager?: ToastManager<ToastData>
  /**
   * @deprecated Persistent notices are now rendered via local Notice / FloatingNotice slots;
   * retained as a no-op for backward compatibility.
   */
  enablePersistentNotices?: boolean
  viewportClassName?: ToastPrimitive.Viewport.Props['className']
}

export function ToastProvider({
  children,
  timeout = 2500,
  limit = 5,
  toastManager,
  viewportClassName: customViewportClassName,
}: ToastProviderProps) {
  const actionsRef = useRef<ToastStoreActions | null>(null)

  const actions = useMemo<ToastActions>(
    () => ({
      push: options => actionsRef.current?.add(toBaseToastAddOptions(options, timeout)) ?? options.id ?? '',
      dismiss: id => actionsRef.current?.close(id),
      update: (id, options) => actionsRef.current?.update(id, prev => toBaseToastUpdateOptions(options, prev.data)),
    }),
    [timeout],
  )

  return (
    <ToastPrimitive.Provider timeout={timeout} limit={limit} toastManager={toastManager}>
      <ToastActionsContext value={actions}>
        <ToastViewportRenderer actionsRef={actionsRef} className={customViewportClassName} />
        {children}
      </ToastActionsContext>
    </ToastPrimitive.Provider>
  )
}

export function useToast(): ToastActions {
  return use(ToastActionsContext)
}

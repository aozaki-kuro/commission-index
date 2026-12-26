import type {
  ToastManager,
  ToastManagerAddOptions,
  ToastManagerPromiseOptions,
  ToastManagerUpdateOptions,
  ToastObject,
} from '@base-ui/react/toast'
import type { ComponentProps, ReactNode } from 'react'
import { Toast as ToastPrimitive } from '@base-ui/react/toast'
import { IconAlertCircle, IconAlertTriangle, IconCheck, IconX } from '@tabler/icons-react'
import { createContext, use, useCallback, useMemo } from 'react'
import { cn } from '../lib/cn'

export type ToastTone = 'neutral' | 'success' | 'error' | 'warning'
export type ToastPlacement = 'top-right' | 'bottom-right'

export interface ToastData {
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
  /** Auto-dismiss delay in ms. Defaults to provider timeout (2500ms top-right, 0 bottom-right). Pass 0 to persist. */
  durationMs?: number
  placement?: ToastPlacement
  dismissible?: boolean
  hideIcon?: boolean
  actionProps?: ComponentProps<'button'>
  onClose?: () => void
  onRemove?: () => void
}

export type ToastUpdateOptions = Partial<Omit<ToastOptions, 'id' | 'placement'>>

export interface ToastActions {
  push: (options: ToastOptions) => string
  dismiss: (id?: string) => void
  update: (id: string, options: ToastUpdateOptions) => void
  promise: <Value>(
    promiseValue: Promise<Value>,
    options: ToastManagerPromiseOptions<Value, ToastData>,
  ) => Promise<Value>
}

interface InternalManagerBridge {
  add: (options: ToastManagerAddOptions<ToastData>) => string
  close: (id?: string) => void
  update: (
    id: string,
    options:
      | ToastManagerUpdateOptions<ToastData>
      | ((prevToast: ToastObject<ToastData>) => ToastManagerUpdateOptions<ToastData>),
  ) => void
  promise: <Value>(
    promiseValue: Promise<Value>,
    options: ToastManagerPromiseOptions<Value, ToastData>,
  ) => Promise<Value>
}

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

const toneClasses: Record<ToastTone, string> = {
  neutral: 'text-gray-800 dark:text-gray-200',
  success: 'border-emerald-300/80 text-emerald-800 dark:border-emerald-700/70 dark:text-emerald-300',
  warning: 'border-amber-300/80 text-amber-900 dark:border-amber-700/70 dark:text-amber-200',
  error: 'border-red-300/80 text-red-700 dark:border-red-800/80 dark:text-red-300',
}

const viewportPlacementClasses: Record<ToastPlacement, string> = {
  'top-right':
    'pointer-events-none fixed top-[max(1rem,env(safe-area-inset-top))] right-4 left-4 z-90 flex max-h-[calc(100dvh-2rem)] flex-col items-stretch gap-2 sm:left-auto sm:w-auto sm:min-w-60 sm:max-w-sm sm:items-end',
  'bottom-right':
    'pointer-events-none fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 z-40 flex max-h-[calc(100dvh-2rem)] flex-col items-stretch gap-2 sm:left-auto sm:w-full sm:max-w-sm sm:items-end',
}

const rootPlacementMotionClasses: Record<ToastPlacement, string> = {
  'top-right': 'data-starting-style:-translate-y-2 data-ending-style:translate-x-4',
  'bottom-right': 'data-starting-style:translate-y-2 data-ending-style:translate-x-4',
}

const noopToastActions: ToastActions = {
  push: options => options.id ?? '',
  dismiss: () => {},
  update: () => {},
  promise: promiseValue => promiseValue,
}

const ToastActionsContext = createContext<ToastActions>(noopToastActions)
const TransientBridgeContext = createContext<InternalManagerBridge | null>(null)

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
    actionProps: options.actionProps,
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
  if (options.actionProps !== undefined) {
    next.actionProps = options.actionProps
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

export function ToastPortal(props: ToastPrimitive.Portal.Props) {
  return <ToastPrimitive.Portal {...props} />
}

export function ToastPositioner(props: ToastPrimitive.Positioner.Props) {
  return <ToastPrimitive.Positioner {...props} />
}

export function ToastArrow(props: ToastPrimitive.Arrow.Props) {
  return <ToastPrimitive.Arrow {...props} />
}

export type ToastViewportProps = ToastPrimitive.Viewport.Props & {
  placement?: ToastPlacement
}

export function ToastViewport({
  className,
  placement = 'top-right',
  ...props
}: ToastViewportProps) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      data-toast-viewport={placement}
      data-notice-viewport={placement === 'top-right'
        ? 'toast'
        : 'page'}
      className={mergeClassName(
        cn(viewportPlacementClasses[placement], focusOutlineClass),
        className,
      )}
      {...props}
    />
  )
}

export type ToastRootProps = ToastPrimitive.Root.Props & {
  tone?: ToastTone
  placement?: ToastPlacement
}

export function ToastRoot({
  className,
  tone = 'neutral',
  placement = 'top-right',
  swipeDirection,
  ...props
}: ToastRootProps) {
  const resolvedSwipeDirection = swipeDirection ?? (
    placement === 'top-right'
      ? ['right', 'up']
      : ['right', 'down']
  )

  return (
    <ToastPrimitive.Root
      data-slot="toast-root"
      data-toast-tone={tone}
      swipeDirection={resolvedSwipeDirection}
      className={mergeClassName(
        cn(
          'menu-glass pointer-events-auto relative flex w-full items-start gap-2.5 px-3.5 py-2.5 text-caption/5',
          'transition-[opacity,translate] duration-200 ease-(--ease-enter) data-starting-style:opacity-0 data-ending-style:opacity-0 data-limited:pointer-events-none data-limited:opacity-0 motion-reduce:transition-none',
          rootPlacementMotionClasses[placement],
          toneClasses[tone],
          focusOutlineClass,
        ),
        className,
      )}
      {...props}
    />
  )
}

export function ToastContent({ className, ...props }: ToastPrimitive.Content.Props) {
  return (
    <ToastPrimitive.Content
      data-slot="toast-content"
      className={mergeClassName('flex min-w-0 flex-1 flex-col gap-0.5 break-words', className)}
      {...props}
    />
  )
}

export function ToastTitle({ className, ...props }: ToastPrimitive.Title.Props) {
  return (
    <ToastPrimitive.Title
      data-slot="toast-title"
      className={mergeClassName('text-caption font-semibold tracking-tight', className)}
      {...props}
    />
  )
}

export function ToastDescription({ className, ...props }: ToastPrimitive.Description.Props) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={mergeClassName('text-caption/5', className)}
      {...props}
    />
  )
}

export function ToastAction({ className, ...props }: ToastPrimitive.Action.Props) {
  return (
    <ToastPrimitive.Action
      data-slot="toast-action"
      className={mergeClassName(
        cn(
          'mt-1.5 inline-flex h-7 w-fit items-center justify-center rounded-md border border-current/20 px-2.5 text-xs font-medium transition-colors',
          'hover:bg-gray-900/6 dark:hover:bg-white/10',
          'pointer-coarse:min-h-11',
          focusOutlineClass,
        ),
        className,
      )}
      {...props}
    />
  )
}

export type ToastCloseProps = Omit<ToastPrimitive.Close.Props, 'children'> & {
  label?: string
}

export function ToastClose({
  className,
  label = 'Dismiss notification',
  ...props
}: ToastCloseProps) {
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label={label}
      className={mergeClassName(
        cn(
          '-m-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-current/70 transition-colors',
          'hover:bg-gray-900/6 hover:text-current dark:hover:bg-white/10',
          'pointer-coarse:-m-2 pointer-coarse:size-11',
          focusOutlineClass,
        ),
        className,
      )}
      {...props}
    >
      <IconX className="size-3.5" stroke={1.8} aria-hidden="true" />
    </ToastPrimitive.Close>
  )
}

function ToastViewportRenderer({
  placement,
  className,
}: {
  placement: ToastPlacement
  className?: ToastViewportProps['className']
}) {
  const { toasts } = ToastPrimitive.useToastManager<ToastData>()

  return (
    <ToastPortal>
      <ToastViewport placement={placement} className={className}>
        {toasts.map((toast) => {
          const tone = resolveToastTone(toast)
          const showIcon = !toast.data?.hideIcon
          const dismissible = toast.data?.dismissible !== false

          return (
            <ToastRoot key={toast.id} toast={toast} tone={tone} placement={placement}>
              {showIcon && <ToastToneIcon tone={tone} />}
              <ToastContent>
                {toast.title != null
                  ? (
                      <>
                        <ToastTitle>{toast.title}</ToastTitle>
                        {toast.description != null && (
                          <ToastDescription>{toast.description}</ToastDescription>
                        )}
                      </>
                    )
                  : toast.description != null
                    ? (
                        <ToastTitle
                          className={cn(
                            'text-caption/5 tracking-normal',
                            tone === 'success'
                              ? 'font-medium'
                              : 'font-normal',
                          )}
                        >
                          {toast.description}
                        </ToastTitle>
                      )
                    : null}
                {toast.actionProps != null && <ToastAction />}
              </ToastContent>
              {dismissible && <ToastClose />}
            </ToastRoot>
          )
        })}
      </ToastViewport>
    </ToastPortal>
  )
}

function TransientToastBridge({
  children,
  defaultTimeout,
  enablePersistentNotices,
  noticeManager,
  limit,
  viewportClassName,
  noticeViewportClassName,
}: {
  children: ReactNode
  defaultTimeout: number
  enablePersistentNotices: boolean
  noticeManager?: ToastManager<ToastData>
  limit: number
  viewportClassName?: ToastViewportProps['className']
  noticeViewportClassName?: ToastViewportProps['className']
}) {
  const { add, close, update, promise } = ToastPrimitive.useToastManager<ToastData>()
  const transientBridge = useMemo<InternalManagerBridge>(
    () => ({ add, close, update, promise }),
    [add, close, update, promise],
  )

  const singleActions = useMemo<ToastActions>(
    () => ({
      push: options => add(toBaseToastAddOptions(options, defaultTimeout)),
      dismiss: id => close(id),
      update: (id, options) => update(id, prev => toBaseToastUpdateOptions(options, prev.data)),
      promise: (promiseValue, options) => promise(promiseValue, options),
    }),
    [
      add,
      close,
      defaultTimeout,
      promise,
      update,
    ],
  )

  if (!enablePersistentNotices) {
    return (
      <ToastActionsContext value={singleActions}>
        {children}
        <ToastViewportRenderer placement="top-right" className={viewportClassName} />
      </ToastActionsContext>
    )
  }

  return (
    <TransientBridgeContext value={transientBridge}>
      <ToastPrimitive.Provider timeout={0} limit={limit} toastManager={noticeManager}>
        <PersistentNoticeBridge
          defaultTimeout={defaultTimeout}
          noticeViewportClassName={noticeViewportClassName}
        >
          {children}
        </PersistentNoticeBridge>
      </ToastPrimitive.Provider>
      <ToastViewportRenderer placement="top-right" className={viewportClassName} />
    </TransientBridgeContext>
  )
}

function PersistentNoticeBridge({
  children,
  defaultTimeout,
  noticeViewportClassName,
}: {
  children: ReactNode
  defaultTimeout: number
  noticeViewportClassName?: ToastViewportProps['className']
}) {
  const transient = use(TransientBridgeContext)
  const { add, close, update, promise } = ToastPrimitive.useToastManager<ToastData>()

  const push = useCallback(
    (options: ToastOptions) => {
      if (options.placement === 'bottom-right') {
        return add(toBaseToastAddOptions(options, 0))
      }
      if (transient) {
        return transient.add(toBaseToastAddOptions(options, defaultTimeout))
      }
      return add(toBaseToastAddOptions(options, defaultTimeout))
    },
    [add, defaultTimeout, transient],
  )

  const dismiss = useCallback(
    (id?: string) => {
      transient?.close(id)
      close(id)
    },
    [close, transient],
  )

  const updateToast = useCallback(
    (id: string, options: ToastUpdateOptions) => {
      transient?.update(id, prev => toBaseToastUpdateOptions(options, prev.data))
      update(id, prev => toBaseToastUpdateOptions(options, prev.data))
    },
    [transient, update],
  )

  const promiseToast = useCallback(
    <Value,>(
      promiseValue: Promise<Value>,
      options: ToastManagerPromiseOptions<Value, ToastData>,
    ) => {
      if (transient) {
        return transient.promise(promiseValue, options)
      }
      return promise(promiseValue, options)
    },
    [promise, transient],
  )

  const actions = useMemo<ToastActions>(
    () => ({
      push,
      dismiss,
      update: updateToast,
      promise: promiseToast,
    }),
    [
      dismiss,
      promiseToast,
      push,
      updateToast,
    ],
  )

  return (
    <ToastActionsContext value={actions}>
      {children}
      <ToastViewportRenderer placement="bottom-right" className={noticeViewportClassName} />
    </ToastActionsContext>
  )
}

export interface ToastProviderProps {
  children: ReactNode
  /** Default auto-dismiss delay (ms) for top-right transient toasts. Defaults to 2500. */
  timeout?: number
  /** Maximum visible toasts per viewport before older ones become limited. Defaults to 5. */
  limit?: number
  /** Optional external Base UI toast manager for top-right transient toasts. */
  toastManager?: ToastManager<ToastData>
  /** Optional external Base UI toast manager for bottom-right persistent notices. */
  noticeManager?: ToastManager<ToastData>
  /** Mounts the bottom-right persistent notice viewport (`z-40`) alongside top-right toasts (`z-90`). Defaults to true. */
  enablePersistentNotices?: boolean
  viewportClassName?: ToastViewportProps['className']
  noticeViewportClassName?: ToastViewportProps['className']
}

export function ToastProvider({
  children,
  timeout = 2500,
  limit = 5,
  toastManager,
  noticeManager,
  enablePersistentNotices = true,
  viewportClassName,
  noticeViewportClassName,
}: ToastProviderProps) {
  return (
    <ToastPrimitive.Provider timeout={timeout} limit={limit} toastManager={toastManager}>
      <TransientToastBridge
        defaultTimeout={timeout}
        enablePersistentNotices={enablePersistentNotices}
        noticeManager={noticeManager}
        limit={limit}
        viewportClassName={viewportClassName}
        noticeViewportClassName={noticeViewportClassName}
      >
        {children}
      </TransientToastBridge>
    </ToastPrimitive.Provider>
  )
}

export function useToast(): ToastActions {
  return use(ToastActionsContext)
}

export const createToastManager = ToastPrimitive.createToastManager
export const useToastManager = ToastPrimitive.useToastManager

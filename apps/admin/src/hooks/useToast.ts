import type { ToastActions, ToastOptions, ToastTone } from '@commission-index/ui/toast'

export type NoticeTone = ToastTone
export type { ToastActions, ToastOptions }
export { useToast } from '@commission-index/ui/toast'

/** Returns true when a pointer target sits inside the root toast viewport so dialogs ignore it on outside-press. */
export function isToastInteraction(target: EventTarget | null) {
  return target instanceof Element && target.closest('[data-notice-viewport="toast"]') !== null
}

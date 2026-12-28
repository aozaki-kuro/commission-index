import { injectLazyStyleOnce } from '@lib/dom/injectLazyStyle'
import lazyUiCss from './lazyUi.css?inline'

/**
 * Synchronously injects the shared lazy-island Tailwind utility sheet into `document.head` once
 * per document when any closed-modal or deferred island evaluates on the client.
 */
export function ensureLazyUiStyle(): void {
  if (typeof window === 'undefined')
    return
  injectLazyStyleOnce('web-lazy-ui', lazyUiCss)
}

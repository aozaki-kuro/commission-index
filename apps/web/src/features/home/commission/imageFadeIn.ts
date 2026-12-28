/**
 * Fades commission images in once they finish loading and decoding.
 *
 * Hiding is gated on `html[data-image-fade=on]`, which is only set after this
 * module has marked already-loaded images — so without JS (or on a cached
 * reload) nothing is ever transparent. Uses `isImageActuallyLoaded()` so
 * default-locked `<img>` nodes without a `src` attribute are never falsely marked
 * as loaded before age confirmation promotes them.
 */

import { isImageActuallyLoaded } from './commissionImageKey'

const WRAPPER_SELECTOR = '[data-commission-image]'
const LOADED_ATTR = 'data-loaded'

interface MountImageFadeInOptions {
  doc?: Document
}

export function mountImageFadeIn({
  doc = document,
}: MountImageFadeInOptions = {}): () => void {
  let disposed = false

  for (const img of doc.querySelectorAll<HTMLImageElement>(`${WRAPPER_SELECTOR}:not([${LOADED_ATTR}]) > img`)) {
    if (isImageActuallyLoaded(img))
      img.parentElement?.setAttribute(LOADED_ATTR, '')
  }
  doc.documentElement.dataset.imageFade = 'on'

  const revealWrapper = (wrapper: HTMLElement) => {
    if (disposed || wrapper.hasAttribute(LOADED_ATTR))
      return
    wrapper.setAttribute(LOADED_ATTR, '')
  }

  // load/error do not bubble, so capture is the only way to observe them from the document.
  const handleImageEvent = (event: Event) => {
    const target = event.target
    if (!(target instanceof Element))
      return
    const wrapper = target.closest<HTMLElement>(WRAPPER_SELECTOR)
    if (!wrapper || wrapper.hasAttribute(LOADED_ATTR))
      return

    const isError = event.type === 'error'
    const img = target.tagName === 'IMG'
      ? (target as HTMLImageElement)
      : null

    // Ignore synthetic/stale events from locked images that have no promoted `src`.
    if (img && !(img.currentSrc || img.getAttribute('src')))
      return

    // Wait for async decoding before starting the reveal transition so the bitmap never pops in mid-fade.
    // Rejections (corrupt or aborted images) still reveal so nothing stays invisible.
    if (!isError && img && typeof img.decode === 'function') {
      void img.decode().then(
        () => revealWrapper(wrapper),
        () => revealWrapper(wrapper),
      )
      return
    }

    // An errored image must not stay invisible; its alt text and matte surface remain.
    revealWrapper(wrapper)
  }

  doc.addEventListener('load', handleImageEvent, true)
  doc.addEventListener('error', handleImageEvent, true)

  return () => {
    disposed = true
    doc.removeEventListener('load', handleImageEvent, true)
    doc.removeEventListener('error', handleImageEvent, true)
  }
}

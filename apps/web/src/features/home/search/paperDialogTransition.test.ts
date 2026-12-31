// @vitest-environment jsdom
import { createFakeAnimation, installJsdomDialogPolyfill, makeMockRect } from '@features/home/testUtils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  attachDialogLightDismissFallback,
  closeDialogAnimated,
  resetTopLayerTransitionCache,
} from './paperDialogTransition'

function createDialog() {
  const dialog = document.createElement('dialog')
  const closeSpy = vi.spyOn(dialog, 'close')
  document.body.appendChild(dialog)
  return { dialog, closeSpy }
}

describe('paperDialogTransition', () => {
  beforeEach(() => {
    installJsdomDialogPolyfill()
    resetTopLayerTransitionCache()
    document.body.innerHTML = ''
  })

  afterEach(() => {
    resetTopLayerTransitionCache()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('closes immediately via native dialog.close() when top-layer exit transitions are supported', async () => {
    const { dialog, closeSpy } = createDialog()
    dialog.showModal()

    await closeDialogAnimated(dialog, {
      supportsExit: () => true,
    })
    expect(closeSpy).toHaveBeenCalledOnce()
    expect(dialog.hasAttribute('data-closing')).toBe(false)
    expect(dialog.open).toBe(false)
  })

  it('runs data-closing animation fallback when unsupported and aborts cleanly if reopened mid-close', async () => {
    const { dialog, closeSpy } = createDialog()
    dialog.showModal()

    const first = createFakeAnimation()
    dialog.getAnimations = vi.fn(() => [first.anim])
    const closePromise = closeDialogAnimated(dialog, {
      supportsExit: () => false,
    })
    expect(dialog.hasAttribute('data-closing')).toBe(true)
    expect(closeSpy).not.toHaveBeenCalled()

    first.finish()
    await closePromise
    expect(dialog.hasAttribute('data-closing')).toBe(false)
    expect(closeSpy).toHaveBeenCalledOnce()

    // Reopen mid-close clears data-closing and aborts pending close.
    dialog.showModal()
    const second = createFakeAnimation()
    dialog.getAnimations = vi.fn(() => [second.anim])
    const secondPromise = closeDialogAnimated(dialog, {
      supportsExit: () => false,
    })
    dialog.removeAttribute('data-closing')
    second.finish()
    await secondPromise
    expect(closeSpy).toHaveBeenCalledOnce()
    expect(dialog.open).toBe(true)
  })

  it('enforces pointerdown+pointerup outside content bounds (including when closedBy is native)', () => {
    const hadClosedBy = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'closedBy')
    Object.defineProperty(HTMLDialogElement.prototype, 'closedBy', { configurable: true, value: 'any' })

    try {
      const { dialog } = createDialog()
      const inner = document.createElement('div')
      inner.className = 'paper-dialog-inner'
      dialog.appendChild(inner)
      vi.spyOn(inner, 'getBoundingClientRect').mockReturnValue(makeMockRect(40, 360, 400, 100))

      const onDismiss = vi.fn()
      const detach = attachDialogLightDismissFallback(dialog, { contentSelector: '.paper-dialog-inner', onDismiss })
      dialog.showModal()

      // Drag selection starting inside content and ending outside must NOT dismiss.
      inner.dispatchEvent(new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 200,
        clientY: 120,
      }))
      dialog.dispatchEvent(new MouseEvent('pointerup', {
        bubbles: true,
        button: 0,
        clientX: 20,
        clientY: 20,
      }))
      expect(onDismiss).not.toHaveBeenCalled()

      // Both down & up outside inner bounds dismisses even with native closedBy.
      dialog.dispatchEvent(new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 20,
        clientY: 20,
      }))
      dialog.dispatchEvent(new MouseEvent('pointerup', {
        bubbles: true,
        button: 0,
        clientX: 24,
        clientY: 22,
      }))
      expect(onDismiss).toHaveBeenCalledOnce()
      detach()
    }
    finally {
      if (hadClosedBy)
        Object.defineProperty(HTMLDialogElement.prototype, 'closedBy', hadClosedBy)
      else
        Reflect.deleteProperty(HTMLDialogElement.prototype, 'closedBy')
    }
  })
})

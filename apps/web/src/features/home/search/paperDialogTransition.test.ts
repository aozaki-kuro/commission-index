// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  attachDialogLightDismissFallback,
  closeDialogAnimated,
  resetTopLayerTransitionCache,
  supportsTopLayerExit,
} from './paperDialogTransition'

function createMockDialog(): HTMLDialogElement {
  const dialog = document.createElement('dialog')
  let isOpen = false
  Object.defineProperty(dialog, 'open', {
    configurable: true,
    get: () => isOpen,
  })
  dialog.showModal = vi.fn(() => {
    isOpen = true
    dialog.setAttribute('open', '')
  })
  dialog.close = vi.fn(() => {
    isOpen = false
    dialog.removeAttribute('open')
    dialog.dispatchEvent(new Event('close'))
  })
  document.body.appendChild(dialog)
  return dialog
}

describe('paperDialogTransition', () => {
  beforeEach(() => {
    resetTopLayerTransitionCache()
    document.body.innerHTML = ''
  })

  afterEach(() => {
    resetTopLayerTransitionCache()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('closes immediately via native dialog.close() when top-layer exit transitions are supported', async () => {
    const dialog = createMockDialog()
    dialog.showModal()

    await closeDialogAnimated(dialog, {
      supportsExit: () => true,
    })

    expect(dialog.close).toHaveBeenCalledOnce()
    expect(dialog.hasAttribute('data-closing')).toBe(false)
    expect(dialog.open).toBe(false)
  })

  it('runs data-closing animation fallback when top-layer exit is unsupported and aborts if reopened mid-close', async () => {
    const dialog = createMockDialog()
    dialog.showModal()

    let resolveAnim!: () => void
    const animFinished = new Promise<void>((resolve) => {
      resolveAnim = resolve
    })
    dialog.getAnimations = vi.fn(() => [
      { finished: animFinished } as unknown as Animation,
    ])

    const closePromise = closeDialogAnimated(dialog, {
      supportsExit: () => false,
    })
    expect(dialog.hasAttribute('data-closing')).toBe(true)
    expect(dialog.close).not.toHaveBeenCalled()

    resolveAnim()
    await closePromise
    expect(dialog.hasAttribute('data-closing')).toBe(false)
    expect(dialog.close).toHaveBeenCalledOnce()

    // Reopen mid-close: clearing data-closing aborts the pending close.
    dialog.showModal()
    let resolveSecond!: () => void
    const secondFinished = new Promise<void>((resolve) => {
      resolveSecond = resolve
    })
    dialog.getAnimations = vi.fn(() => [
      { finished: secondFinished } as unknown as Animation,
    ])
    const secondPromise = closeDialogAnimated(dialog, {
      supportsExit: () => false,
    })
    expect(dialog.hasAttribute('data-closing')).toBe(true)

    dialog.removeAttribute('data-closing')
    resolveSecond()
    await secondPromise
    expect(dialog.close).toHaveBeenCalledOnce()
    expect(dialog.open).toBe(true)
  })

  it('returns false from supportsTopLayerExit when CSS.supports overlay/allow-discrete is absent', () => {
    vi.stubGlobal('CSS', {
      supports: () => false,
    })
    expect(supportsTopLayerExit()).toBe(false)
  })

  it('falls back to pointerdown/pointerup outside bounds check when closedBy is unsupported', () => {
    const dialog = createMockDialog()
    const inner = document.createElement('div')
    inner.className = 'paper-dialog-inner'
    dialog.appendChild(inner)

    vi.spyOn(inner, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      right: 500,
      top: 40,
      bottom: 400,
      width: 400,
      height: 360,
      x: 100,
      y: 40,
      toJSON: () => ({}),
    })

    const onDismiss = vi.fn()
    const detach = attachDialogLightDismissFallback(dialog, {
      contentSelector: '.paper-dialog-inner',
      onDismiss,
      forceFallback: true,
    })

    dialog.showModal()

    // Pointer down inside content, pointer up outside -> drag selection must NOT dismiss.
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

    // Pointer down + up outside content -> dismisses.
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
  })

  it('keeps outer-margin bounds dismissal active when contentSelector is provided even if closedBy is natively supported', () => {
    const hadClosedBy = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'closedBy')
    Object.defineProperty(HTMLDialogElement.prototype, 'closedBy', {
      configurable: true,
      value: 'any',
    })

    try {
      const dialog = createMockDialog()
      const inner = document.createElement('div')
      inner.className = 'paper-dialog-inner'
      dialog.appendChild(inner)

      vi.spyOn(inner, 'getBoundingClientRect').mockReturnValue({
        left: 200,
        right: 900,
        top: 40,
        bottom: 600,
        width: 700,
        height: 560,
        x: 200,
        y: 40,
        toJSON: () => ({}),
      })

      const onDismiss = vi.fn()
      const detach = attachDialogLightDismissFallback(dialog, {
        contentSelector: '.paper-dialog-inner',
        onDismiss,
      })

      dialog.showModal()
      dialog.dispatchEvent(new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 40,
        clientY: 120,
      }))
      dialog.dispatchEvent(new MouseEvent('pointerup', {
        bubbles: true,
        button: 0,
        clientX: 42,
        clientY: 122,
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

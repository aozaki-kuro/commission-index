// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSpotlightTransition } from './browsePopoverClose'

describe('createSpotlightTransition', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = ''
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(min-width: 48rem)',
      })),
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('runs pure-GPU 210ms enter and 155ms unified-layer exit in lockstep with backdrop', async () => {
    const popup = document.createElement('div')
    const backdrop = document.createElement('div')
    document.body.append(backdrop, popup)

    let finishOpen!: () => void
    let finishClose!: () => void
    const openAnim = {
      finished: new Promise<void>(r => (finishOpen = r)),
      cancel: vi.fn(),
    } as unknown as Animation
    const closeAnim = {
      finished: new Promise<void>(r => (finishClose = r)),
      cancel: vi.fn(),
    } as unknown as Animation
    const backdropOpenAnim = {
      finished: Promise.resolve(),
      cancel: vi.fn(),
    } as unknown as Animation
    const backdropCloseAnim = {
      finished: Promise.resolve(),
      cancel: vi.fn(),
    } as unknown as Animation

    const popupAnimate = vi.fn().mockReturnValueOnce(openAnim).mockReturnValueOnce(closeAnim)
    const backdropAnimate = vi.fn().mockReturnValueOnce(backdropOpenAnim).mockReturnValueOnce(backdropCloseAnim)
    Object.assign(popup, { animate: popupAnimate })
    Object.assign(backdrop, { animate: backdropAnimate })

    const ctrl = createSpotlightTransition()
    ctrl.animateOpen(popup, backdrop)

    expect(popup.getAttribute('data-gpu-anim')).toBe('open')
    expect(popupAnimate).toHaveBeenCalledWith(
      [
        { transform: 'translateY(-7px) scale(0.978)', opacity: 0 },
        { transform: 'translateY(0px) scale(1)', opacity: 1 },
      ],
      expect.objectContaining({ duration: 210, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }),
    )
    expect(backdropAnimate).toHaveBeenCalledWith(
      [
        { opacity: 0 },
        { opacity: 1 },
      ],
      expect.objectContaining({ duration: 210, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }),
    )

    finishOpen()
    await Promise.resolve()
    expect(popup.hasAttribute('data-gpu-anim')).toBe(false)

    const onComplete = vi.fn()
    ctrl.animateClose(popup, backdrop, onComplete)
    expect(ctrl.isClosing()).toBe(true)
    expect(popup.hasAttribute('data-closing')).toBe(true)
    expect(popup.inert).toBe(true)
    expect(popupAnimate).toHaveBeenLastCalledWith(
      [
        { transform: 'translateY(0px) scale(1)', opacity: 1 },
        { transform: 'translateY(-4px) scale(0.985)', opacity: 0 },
      ],
      expect.objectContaining({ duration: 155, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' }),
    )

    finishClose()
    await Promise.resolve()
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(ctrl.isClosing()).toBe(false)
    expect(popup.inert).toBe(false)
    expect(popup.hasAttribute('data-closing')).toBe(false)
  })

  it('reverses mid-flight close cleanly from live computed transform and opacity', () => {
    const popup = document.createElement('div')
    const backdrop = document.createElement('div')
    document.body.append(backdrop, popup)

    const closeAnim = {
      finished: new Promise<void>(() => {}),
      cancel: vi.fn(),
    } as unknown as Animation
    const reverseAnim = {
      finished: new Promise<void>(() => {}),
      cancel: vi.fn(),
    } as unknown as Animation
    const popupAnimate = vi.fn().mockReturnValueOnce(closeAnim).mockReturnValueOnce(reverseAnim)
    Object.assign(popup, { animate: popupAnimate })

    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      transform: 'matrix(0.99, 0, 0, 0.99, 0, -2)',
      opacity: '0.45',
    } as CSSStyleDeclaration)

    const ctrl = createSpotlightTransition()
    const onComplete = vi.fn()
    ctrl.animateClose(popup, backdrop, onComplete)
    expect(ctrl.isClosing()).toBe(true)

    ctrl.animateOpen(popup, backdrop)
    expect(ctrl.isClosing()).toBe(false)
    expect(popup.hasAttribute('data-closing')).toBe(false)
    expect(popup.inert).toBe(false)
    expect(closeAnim.cancel).toHaveBeenCalledTimes(1)
    expect(popupAnimate).toHaveBeenLastCalledWith(
      [
        { transform: 'matrix(0.99, 0, 0, 0.99, 0, -2)', opacity: 0.45 },
        { transform: 'translateY(0px) scale(1)', opacity: 1 },
      ],
      expect.objectContaining({ duration: 210 }),
    )
    expect(onComplete).not.toHaveBeenCalled()

    ctrl.dispose(popup, backdrop)
  })

  it('waits for mobile [data-browse-surface] opacity transitionend before finishing close', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(width < 48rem)',
      })),
    )

    const popup = document.createElement('div')
    const surface = document.createElement('div')
    surface.setAttribute('data-browse-surface', 'true')
    popup.appendChild(surface)
    document.body.appendChild(popup)

    const ctrl = createSpotlightTransition()
    const onComplete = vi.fn()
    ctrl.animateClose(popup, null, onComplete)

    expect(ctrl.isClosing()).toBe(true)
    expect(onComplete).not.toHaveBeenCalled()

    const transitionEnd = new Event('transitionend', { bubbles: true })
    Object.defineProperty(transitionEnd, 'propertyName', { value: 'opacity' })
    surface.dispatchEvent(transitionEnd)

    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(ctrl.isClosing()).toBe(false)
  })

  it('keeps data-closing, data-gpu-anim, and fill:forwards intact until cancel when deferCleanup is true', async () => {
    const popup = document.createElement('div')
    const backdrop = document.createElement('div')
    document.body.append(backdrop, popup)

    let finishClose!: () => void
    const closeAnim = {
      finished: new Promise<void>(r => (finishClose = r)),
      cancel: vi.fn(),
    } as unknown as Animation
    const backdropCloseAnim = {
      finished: Promise.resolve(),
      cancel: vi.fn(),
    } as unknown as Animation
    Object.assign(popup, {
      animate: vi.fn(() => closeAnim),
    })
    Object.assign(backdrop, {
      animate: vi.fn(() => backdropCloseAnim),
    })

    const ctrl = createSpotlightTransition({ deferCleanup: true })
    const onComplete = vi.fn()
    ctrl.animateClose(popup, backdrop, onComplete)

    finishClose()
    await Promise.resolve()

    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(ctrl.isClosing()).toBe(false)
    // Cleanup is deferred until Base UI hides the popup so it never snaps back to opacity: 1.
    expect(closeAnim.cancel).not.toHaveBeenCalled()
    expect(popup.hasAttribute('data-closing')).toBe(true)
    expect(popup.getAttribute('data-gpu-anim')).toBe('close')
    expect(popup.inert).toBe(true)

    ctrl.cancel(popup, backdrop)
    expect(closeAnim.cancel).toHaveBeenCalledTimes(1)
    expect(popup.hasAttribute('data-closing')).toBe(false)
    expect(popup.hasAttribute('data-gpu-anim')).toBe(false)
    expect(popup.inert).toBe(false)
  })
})

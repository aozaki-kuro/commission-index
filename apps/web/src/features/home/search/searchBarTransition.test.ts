// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSearchBarTransition } from './searchBarTransition'

function makeRect(width: number, height = 32): DOMRect {
  return {
    left: 0,
    top: 0,
    width,
    height,
    right: width,
    bottom: height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }
}

describe('createSearchBarTransition', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function buildStripDom() {
    const popularRowEl = document.createElement('div')
    const browseTriggerEl = document.createElement('button')
    browseTriggerEl.innerHTML = '<svg></svg><span>Search & Tags</span><kbd>⌘K</kbd>'
    const keywordListEl = document.createElement('ul')
    const activePillEl = document.createElement('div')
    const activeEditEl = document.createElement('button')
    activeEditEl.innerHTML = '<svg></svg><span>Query</span><span>1 match</span>'
    const clearBtnEl = document.createElement('button')
    popularRowEl.append(browseTriggerEl, keywordListEl)
    activePillEl.append(activeEditEl, clearBtnEl)
    document.body.append(popularRowEl, activePillEl)
    return {
      popularRowEl,
      browseTriggerEl,
      keywordListEl,
      activePillEl,
      activeEditEl,
      clearBtnEl,
    }
  }

  it('contracts trigger right-to-left from active bar width while pulling featured tags in and cleans up on finish', async () => {
    const dom = buildStripDom()
    vi.spyOn(dom.browseTriggerEl, 'getBoundingClientRect').mockReturnValue(makeRect(156))

    let finishTrigger!: () => void
    const triggerAnim = {
      finished: new Promise<void>(r => (finishTrigger = r)),
      cancel: vi.fn(),
    } as unknown as Animation
    const triggerAnimate = vi.fn(() => triggerAnim)
    const listAnimate = vi.fn(() => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
    }) as unknown as Animation)
    const childAnimate = vi.fn(() => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
    }) as unknown as Animation)

    Object.assign(dom.browseTriggerEl, { animate: triggerAnimate })
    Object.assign(dom.keywordListEl, { animate: listAnimate })
    for (const child of dom.browseTriggerEl.children) {
      if (child.tagName.toLowerCase() !== 'svg')
        Object.assign(child, { animate: childAnimate })
    }

    const ctrl = createSearchBarTransition(dom)
    expect(ctrl.animateContractToIdle(672)).toBe(true)
    expect(ctrl.isAnimating()).toBe(true)
    expect(dom.popularRowEl.style.overflowX).toBe('clip')
    expect(triggerAnimate).toHaveBeenCalledWith(
      [
        { width: '672px' },
        { width: '156px' },
      ],
      expect.objectContaining({ duration: 280 }),
    )
    expect(childAnimate).toHaveBeenCalledWith(
      [
        { opacity: 0 },
        { opacity: 1 },
      ],
      expect.objectContaining({ duration: 160, delay: 0 }),
    )
    expect(listAnimate).toHaveBeenCalledWith(
      [
        { opacity: 0 },
        { opacity: 1 },
      ],
      expect.objectContaining({ duration: 220, delay: 20 }),
    )

    finishTrigger()
    await Promise.resolve()
    expect(ctrl.isAnimating()).toBe(false)
    expect(dom.popularRowEl.style.overflowX).toBe('')
  })

  it('skips strip transitions when prefers-reduced-motion is enabled', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    const dom = buildStripDom()
    vi.spyOn(dom.browseTriggerEl, 'getBoundingClientRect').mockReturnValue(makeRect(156))
    Object.assign(dom.browseTriggerEl, {
      animate: vi.fn(),
    })

    const ctrl = createSearchBarTransition(dom)
    expect(ctrl.animateContractToIdle(672)).toBe(false)
    expect(ctrl.isAnimating()).toBe(false)
  })
})

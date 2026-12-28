// @vitest-environment jsdom
import { HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, HAMBURGER_MENU_OPEN_CHANGE_EVENT } from '@features/home/events'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountFloatingButtonsAutoHide } from './floatingButtonsAutoHide'

describe('floatingButtonsAutoHide', () => {
  let originalScrollY: PropertyDescriptor | undefined
  let originalInnerHeight: PropertyDescriptor | undefined
  let originalScrollHeight: PropertyDescriptor | undefined
  let scrollY = 0
  let triggerTop = 580
  let pendingRafs: FrameRequestCallback[] = []

  const restoreDescriptor = (target: object, key: PropertyKey, descriptor?: PropertyDescriptor) => {
    if (descriptor)
      Object.defineProperty(target, key, descriptor)
    else
      Reflect.deleteProperty(target, key)
  }

  const flushRaf = () => {
    const callbacks = pendingRafs
    pendingRafs = []
    for (const cb of callbacks)
      cb(0)
  }

  beforeEach(() => {
    homeUiStore.reset()
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    scrollY = 0
    triggerTop = 580
    pendingRafs = []
    document.body.innerHTML = `
      <button id="search-browse-trigger" type="button">All</button>
      <div data-mobile-hamburger="true" data-mobile-hamburger-mounted="false" data-mobile-hamburger-open="false" data-floating-search-visible>
        <div data-mobile-floating-capsule="true">
          <button type="button" data-mobile-keyword-trigger="true">Tags</button>
          <button type="button" data-mobile-hamburger-toggle="true">Menu</button>
        </div>
      </div>
    `

    originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    originalScrollHeight = Object.getOwnPropertyDescriptor(document.documentElement, 'scrollHeight')
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => scrollY,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 664,
    })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 3000,
    })

    const trigger = document.getElementById('search-browse-trigger')!
    vi.spyOn(trigger, 'getBoundingClientRect').mockImplementation(() => ({
      top: triggerTop,
      bottom: triggerTop + 32,
      left: 16,
      right: 65,
      width: 49,
      height: 32,
      x: 16,
      y: triggerTop,
      toJSON: () => ({}),
    }))
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      pendingRafs.push(cb)
      return pendingRafs.length
    })
  })

  afterEach(() => {
    homeUiStore.reset()
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    restoreDescriptor(window, 'scrollY', originalScrollY)
    restoreDescriptor(window, 'innerHeight', originalInnerHeight)
    restoreDescriptor(document.documentElement, 'scrollHeight', originalScrollHeight)
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('hides the floating capsule until #search-browse-trigger scrolls past the top edge, including short viewports', () => {
    const hamburger = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!

    // Even when #search-browse-trigger starts below a short fold (top > innerHeight), bottom > 0 keeps it hidden.
    triggerTop = 700
    const dispose = mountFloatingButtonsAutoHide()
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(true)

    // Scrolling past the top edge clears the first-screen hide; nudging up reveals the capsule.
    triggerTop = -40
    scrollY = 820
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(false)
    expect(hamburger.hasAttribute('data-floating-hidden')).toBe(true)

    scrollY = 800
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(hamburger.hasAttribute('data-floating-hidden')).toBe(false)

    // Scrolling back above the tag row hides the capsule again.
    triggerTop = 320
    scrollY = 260
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(true)

    dispose()
  })

  it('syncs first-screen visibility with open state so close slides out in sync with the panel', () => {
    const hamburger = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!

    const dispose = mountFloatingButtonsAutoHide()
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(true)

    // Pre-open mount frame keeps the capsule hidden until open flips true.
    hamburger.dataset.mobileHamburgerMounted = 'true'
    window.dispatchEvent(new CustomEvent(HAMBURGER_MENU_MOUNTED_CHANGE_EVENT, {
      detail: { mounted: true },
    }))
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(true)

    // Opening reveals the × close button; closing re-hides it immediately while mounted fades out.
    hamburger.dataset.mobileHamburgerOpen = 'true'
    window.dispatchEvent(new CustomEvent(HAMBURGER_MENU_OPEN_CHANGE_EVENT, {
      detail: { open: true },
    }))
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(false)

    hamburger.dataset.mobileHamburgerOpen = 'false'
    window.dispatchEvent(new CustomEvent(HAMBURGER_MENU_OPEN_CHANGE_EVENT, {
      detail: { open: false },
    }))
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(true)

    dispose()
  })

  it('falls back to #commission-search when #search-browse-trigger is absent and reveals on keyboard focus in either capsule slot', () => {
    document.body.innerHTML = `
      <section id="commission-search"></section>
      <button id="outside" type="button">Outside</button>
      <div data-mobile-hamburger="true" data-mobile-hamburger-mounted="false" data-mobile-hamburger-open="false" data-floating-search-visible>
        <div data-mobile-floating-capsule="true">
          <button type="button" data-mobile-keyword-trigger="true">Tags</button>
          <button type="button" data-mobile-hamburger-toggle="true">Menu</button>
        </div>
      </div>
    `
    const searchSection = document.getElementById('commission-search')!
    vi.spyOn(searchSection, 'getBoundingClientRect').mockReturnValue({
      top: 400,
      bottom: 480,
      left: 0,
      right: 390,
      width: 390,
      height: 80,
      x: 0,
      y: 400,
      toJSON: () => ({}),
    })

    const hamburger = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const keywordTrigger = document.querySelector<HTMLButtonElement>('[data-mobile-keyword-trigger="true"]')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const outside = document.getElementById('outside')!
    vi.spyOn(keywordTrigger, 'matches').mockImplementation(selector => selector === ':focus-visible')
    vi.spyOn(toggle, 'matches').mockImplementation(selector => selector === ':focus-visible')

    const dispose = mountFloatingButtonsAutoHide()
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(true)

    keywordTrigger.focus()
    keywordTrigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(false)

    keywordTrigger.dispatchEvent(new FocusEvent('focusout', {
      bubbles: true,
      relatedTarget: toggle,
    }))
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(false)

    toggle.dispatchEvent(new FocusEvent('focusout', {
      bubbles: true,
      relatedTarget: outside,
    }))
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(true)

    dispose()
  })

  it('clears stale data-floating-hidden when transitioning mobile -> desktop -> mobile', () => {
    const mediaListeners: Array<(event: MediaQueryListEvent) => void> = []
    let isDesktop = false
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      get matches() {
        return isDesktop
      },
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        mediaListeners.push(listener)
      },
      removeEventListener: vi.fn(),
    })))

    const hamburger = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const dispose = mountFloatingButtonsAutoHide()

    // Scroll down past the trigger on mobile so the capsule auto-hides.
    triggerTop = -40
    scrollY = 820
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(hamburger.hasAttribute('data-floating-hidden')).toBe(true)
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(false)

    // Switch to desktop and scroll to the bottom; mobile listeners are detached.
    isDesktop = true
    for (const listener of mediaListeners)
      listener({ matches: true } as MediaQueryListEvent)
    scrollY = 2400
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(hamburger.hasAttribute('data-floating-hidden')).toBe(true)

    // Return to mobile: stale data-floating-hidden must be cleared immediately.
    isDesktop = false
    for (const listener of mediaListeners)
      listener({ matches: false } as MediaQueryListEvent)
    expect(hamburger.hasAttribute('data-floating-hidden')).toBe(false)
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(false)

    dispose()
  })

  it('notifies onSearchVisibleChange and avoids duplicate attachment on the same root', () => {
    const hamburger = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const visibilityUpdates: boolean[] = []
    const disposeFirst = mountFloatingButtonsAutoHide({
      onSearchVisibleChange: visible => visibilityUpdates.push(visible),
    })
    const disposeDuplicate = mountFloatingButtonsAutoHide()

    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(true)
    expect(visibilityUpdates.at(-1)).toBe(true)

    triggerTop = -40
    scrollY = 820
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(hamburger.hasAttribute('data-floating-search-visible')).toBe(false)
    expect(visibilityUpdates.at(-1)).toBe(false)

    // Disposing the duplicate no-op must not tear down the active listener.
    disposeDuplicate()
    scrollY = 800
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(hamburger.hasAttribute('data-floating-hidden')).toBe(false)

    disposeFirst()
  })

  it('clears stale data-floating-hidden when the bottom AgeGate dock finishes closing mid-page', () => {
    const hamburger = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const dispose = mountFloatingButtonsAutoHide()

    triggerTop = -40
    scrollY = 920
    window.dispatchEvent(new Event('scroll'))
    flushRaf()
    expect(hamburger.hasAttribute('data-floating-hidden')).toBe(true)

    window.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open: false },
    }))
    expect(hamburger.hasAttribute('data-floating-hidden')).toBe(false)

    dispose()
  })
})

// @vitest-environment jsdom
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGateMount'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MENU_TRANSITION_MS } from './constants'
import { mountMobileHamburgerMenu } from './mobileHamburgerMenu'

function mountFixture() {
  document.body.innerHTML = `
    <div id="main-shell"></div>
    <section id="a"></section>
    <button id="outside-btn" type="button">Outside</button>
    <button type="button" data-mobile-hamburger-inline-toggle="true" aria-expanded="false">Open nav</button>
    <div data-mobile-hamburger="true" data-mobile-hamburger-open-label="Open nav" data-mobile-hamburger-close-label="Close nav">
      <div data-mobile-floating-capsule="true">
        <button type="button" data-mobile-keyword-trigger="true">Tags</button>
        <button type="button" data-mobile-hamburger-toggle="true">
          <span data-mobile-hamburger-toggle-label>Open nav</span>
        </button>
      </div>
      <button type="button" data-mobile-hamburger-close="true" aria-label="Close nav" inert>Close</button>
      <button type="button" data-mobile-hamburger-backdrop="true"></button>
      <div data-mobile-hamburger-panel="true">
        <button type="button" data-mobile-hamburger-search-action="true">Search</button>
        <div data-mobile-nav-root="true">
          <div data-mobile-character-section="active">
            <button type="button" data-mobile-character-section-toggle="true" data-mobile-character-section-key="active">Active</button>
            <div data-mobile-character-section-panel="active"><div><div><a href="#a" data-mobile-nav-link="true" data-mobile-nav-section-id="a">A</a></div></div></div>
          </div>
          <div data-mobile-character-section="archived">
            <button type="button" data-mobile-character-section-toggle="true" data-mobile-character-section-key="archived">Archived</button>
            <div data-mobile-character-section-panel="archived" data-collapsed><div><div><a href="#b" data-mobile-nav-link="true" data-mobile-nav-section-id="b">B</a></div></div></div>
          </div>
        </div>
        <div data-mobile-hamburger-row="true"><button type="button">Lang</button></div>
      </div>
    </div>
  `
}

describe('mobileHamburgerMenu', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mountFixture()
    delete document.documentElement.dataset.ageGateOpen
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      media: '',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
  })

  afterEach(() => {
    vi.useRealTimers()
    Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    document.body.innerHTML = ''
    document.documentElement.className = ''
  })

  it('opens with scroll lock, focus move, and inert swapping while restoring opener focus when closing via the centered X', () => {
    const cleanup = mountMobileHamburgerMenu()
    const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const capsule = document.querySelector<HTMLElement>('[data-mobile-floating-capsule="true"]')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const inlineToggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-inline-toggle="true"]')!
    const closeButton = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-close="true"]')!
    const panel = document.querySelector<HTMLElement>('[data-mobile-hamburger-panel="true"]')!
    const searchAction = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-search-action="true"]')!
    const outsideBtn = document.getElementById('outside-btn')!

    expect(panel.hasAttribute('inert')).toBe(true)
    expect(capsule.hasAttribute('inert')).toBe(false)
    expect(closeButton.hasAttribute('inert')).toBe(true)
    toggle.click()

    expect(root.dataset.mobileHamburgerOpen).toBe('true')
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)
    expect(panel.hasAttribute('inert')).toBe(false)
    expect(capsule.hasAttribute('inert')).toBe(true)
    expect(closeButton.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(searchAction)

    // Focus on the centered close button restores focus to the capsule toggle opener.
    closeButton.focus()
    closeButton.click()
    expect(document.activeElement).toBe(toggle)
    expect(panel.hasAttribute('inert')).toBe(true)
    expect(capsule.hasAttribute('inert')).toBe(false)
    expect(closeButton.hasAttribute('inert')).toBe(true)
    vi.advanceTimersByTime(MENU_TRANSITION_MS)
    expect(root.dataset.mobileHamburgerMounted).toBe('false')

    // Opening from the masthead inline trigger restores focus to inlineToggle when closing via closeButton.
    inlineToggle.click()
    closeButton.focus()
    closeButton.click()
    expect(document.activeElement).toBe(inlineToggle)
    vi.advanceTimersByTime(MENU_TRANSITION_MS)

    // External focus stays untouched when closing.
    toggle.click()
    outsideBtn.focus()
    closeButton.click()
    expect(document.activeElement).toBe(outsideBtn)
    vi.advanceTimersByTime(MENU_TRANSITION_MS)
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
    cleanup()
  })

  it('runs search action on click rather than pointerdown and prevents scroll-aborted touch misfires', () => {
    const trackEvent = vi.fn()
    const jumpToSearch = vi.fn()
    const cleanup = mountMobileHamburgerMenu({
      deps: { trackEvent, jumpToSearch },
    })
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const searchAction = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-search-action="true"]')!

    toggle.click()
    const pointerDown = new Event('pointerdown', { bubbles: true, cancelable: true })
    searchAction.dispatchEvent(pointerDown)
    expect(pointerDown.defaultPrevented).toBe(true)
    expect(jumpToSearch).not.toHaveBeenCalled()

    searchAction.click()
    expect(jumpToSearch).toHaveBeenCalledWith({ topGap: 40, focusMode: 'immediate' })
    expect(trackEvent).toHaveBeenCalledOnce()
    cleanup()
  })

  it('settles WAAPI FLIP slide to update data-collapsed and disables toggle when age gate opens', async () => {
    const animateMock = vi.fn(() => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
    }) as unknown as Animation)
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: animateMock,
    })

    const cleanup = mountMobileHamburgerMenu()
    const capsule = document.querySelector<HTMLElement>('[data-mobile-floating-capsule="true"]')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-toggle="true"]')!
    const keywordTrigger = document.querySelector<HTMLButtonElement>('[data-mobile-keyword-trigger="true"]')!
    const closeButton = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-close="true"]')!
    const inlineToggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-inline-toggle="true"]')!
    const archivedToggle = document.querySelector<HTMLButtonElement>('[data-mobile-character-section-key="archived"]')!
    const activePanel = document.querySelector<HTMLElement>('[data-mobile-character-section-panel="active"]')!
    const archivedPanel = document.querySelector<HTMLElement>('[data-mobile-character-section-panel="archived"]')!

    toggle.click()
    archivedToggle.click()
    await vi.waitFor(() => {
      expect(activePanel.hasAttribute('data-collapsed')).toBe(true)
      expect(archivedPanel.hasAttribute('data-collapsed')).toBe(false)
    })

    window.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open: true },
    }))
    expect(capsule.hasAttribute('inert')).toBe(true)
    expect(toggle.disabled).toBe(true)
    expect(toggle.getAttribute('aria-hidden')).toBe('true')
    expect(keywordTrigger.disabled).toBe(true)
    expect(keywordTrigger.getAttribute('aria-hidden')).toBe('true')
    expect(closeButton.disabled).toBe(true)
    expect(closeButton.getAttribute('aria-hidden')).toBe('true')
    expect(inlineToggle.disabled).toBe(true)
    expect(inlineToggle.getAttribute('aria-hidden')).toBe('true')
    cleanup()
  })

  it('opens from the masthead inline trigger, returns focus to it on Escape, moves focus to jumped sections, and unlocks scroll on lg breakpoint change', () => {
    const mediaListeners: Array<(event: MediaQueryListEvent) => void> = []
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false,
      media: '',
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
        mediaListeners.push(listener)
      },
      removeEventListener: vi.fn(),
    })))

    const inlineToggle = document.querySelector<HTMLButtonElement>('[data-mobile-hamburger-inline-toggle="true"]')!
    const root = document.querySelector<HTMLElement>('[data-mobile-hamburger="true"]')!
    const navLink = document.querySelector<HTMLAnchorElement>('a[href="#a"]')!
    const sectionA = document.getElementById('a')!
    inlineToggle.dataset.pendingOpen = 'true'

    const cleanup = mountMobileHamburgerMenu()
    expect(inlineToggle.dataset.mobileHamburgerReady).toBe('true')
    expect(inlineToggle.dataset.pendingOpen).toBeUndefined()
    expect(root.dataset.mobileHamburgerOpen).toBe('true')
    expect(inlineToggle.getAttribute('aria-expanded')).toBe('true')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(inlineToggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(inlineToggle)

    vi.advanceTimersByTime(MENU_TRANSITION_MS)
    inlineToggle.click()
    navLink.focus()
    navLink.click()
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(document.activeElement).toBe(sectionA)

    vi.advanceTimersByTime(MENU_TRANSITION_MS)
    inlineToggle.click()
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)
    for (const listener of mediaListeners)
      listener({ matches: true } as MediaQueryListEvent)
    expect(root.dataset.mobileHamburgerOpen).toBe('false')
    expect(root.dataset.mobileHamburgerMounted).toBe('false')
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)

    cleanup()
    expect(inlineToggle.dataset.mobileHamburgerReady).toBeUndefined()
  })
})

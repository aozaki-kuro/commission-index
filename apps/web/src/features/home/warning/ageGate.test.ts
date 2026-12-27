// @vitest-environment jsdom
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AGE_CONFIRM_DURATION,
  AGE_GATE_SHIELD_HANDOFF_EVENT,
  AGE_GATE_SHOWN_TRACKED_ATTR,
  CONFIRMED_AGE_KEY,
  CONFIRMED_IN_MEMORY_FLAG,
  hasValidAgeConfirmation,
  readStoredAgeConfirmation,
  writeStoredAgeConfirmation,
} from './ageGate'
import { AGE_GATE_STATE_EVENT, mountAgeGatePreHydrationShield } from './ageGateMount'

const trackRybbitEvent = vi.fn()
vi.mock('@lib/analytics/track', () => ({
  trackRybbitEvent: (...args: unknown[]) => trackRybbitEvent(...args),
}))

function mountShieldDom() {
  document.body.innerHTML = `
    <header id="outside-header"><button type="button">Header</button></header>
    <main>
      <div id="content-sibling"><button type="button">Item</button></div>
      <div data-age-gate-shield="true">
        <div data-age-gate-overlay></div>
        <section data-age-gate-panel>
          <button type="button" data-age-gate-confirm>Confirm</button>
          <button type="button" data-age-gate-leave>Leave</button>
        </section>
      </div>
    </main>
    <div id="already-inert" inert></div>
  `
}

describe('ageGate decision and pre-hydration shield', () => {
  beforeEach(() => {
    trackRybbitEvent.mockReset()
    homeUiStore.reset()
    localStorage.clear()
    delete (window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    delete document.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR]
    document.documentElement.className = ''
    mountShieldDom()
  })

  afterEach(() => {
    homeUiStore.reset()
    delete (window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    delete document.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR]
    document.documentElement.className = ''
    document.body.innerHTML = ''
  })

  it('validates age confirmation timestamps, expiry, Lighthouse bypass, and memory flag', () => {
    const now = 1_700_000_000_000
    expect(hasValidAgeConfirmation({ userAgent: 'Mozilla', storedValue: null, now })).toBe(false)
    expect(hasValidAgeConfirmation({
      userAgent: 'Mozilla',
      storedValue: String(now - AGE_CONFIRM_DURATION),
      now,
    })).toBe(false)
    expect(hasValidAgeConfirmation({
      userAgent: 'Mozilla',
      storedValue: String(now - 1000),
      now,
    })).toBe(true)
    expect(hasValidAgeConfirmation({ userAgent: 'Chrome-Lighthouse', storedValue: null, now })).toBe(true)
    expect(hasValidAgeConfirmation({
      userAgent: 'Mozilla',
      storedValue: undefined,
      now,
      confirmedInMemory: true,
    })).toBe(true)
  })

  it('locks scroll, marks non-shield elements inert, traps focus, tracks shown, and releases cleanly on confirm', () => {
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'
    homeUiStore.setAgeGateOpen(true)

    const events: boolean[] = []
    const onGateState = (event: Event) => {
      events.push((event as CustomEvent<{ open: boolean }>).detail.open)
    }
    window.addEventListener(AGE_GATE_STATE_EVENT, onGateState)

    const cleanup = mountAgeGatePreHydrationShield()!
    const confirmBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!
    const leaveBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-leave]')!
    const header = document.getElementById('outside-header')!
    const sibling = document.getElementById('content-sibling')!
    const alreadyInert = document.getElementById('already-inert')!

    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)
    expect(document.documentElement.classList.contains('touch-none')).toBe(true)
    expect(header.hasAttribute('inert')).toBe(true)
    expect(sibling.hasAttribute('inert')).toBe(true)
    expect(alreadyInert.hasAttribute('inert')).toBe(true)
    expect(document.activeElement).toBe(confirmBtn)
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'shown' })

    const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.dispatchEvent(escapeEvent)
    expect(escapeEvent.defaultPrevented).toBe(true)

    const shiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    document.dispatchEvent(shiftTab)
    expect(document.activeElement).toBe(leaveBtn)

    const forwardTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    document.dispatchEvent(forwardTab)
    expect(document.activeElement).toBe(confirmBtn)

    confirmBtn.click()

    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)
    expect(document.documentElement.classList.contains('touch-none')).toBe(false)
    expect(header.hasAttribute('inert')).toBe(false)
    expect(sibling.hasAttribute('inert')).toBe(false)
    expect(alreadyInert.hasAttribute('inert')).toBe(true)
    expect(document.documentElement.dataset.ageGateInitial).toBeUndefined()
    expect(document.documentElement.dataset.ageGateOpen).toBe('false')
    expect(homeUiStore.getSnapshot().ageGateOpen).toBe(false)
    expect(Number(localStorage.getItem(CONFIRMED_AGE_KEY))).toBeGreaterThan(0)
    expect(trackRybbitEvent).toHaveBeenCalledTimes(2)
    expect(trackRybbitEvent).toHaveBeenNthCalledWith(1, 'age_gate', { action: 'shown' })
    expect(trackRybbitEvent).toHaveBeenNthCalledWith(2, 'age_gate', { action: 'confirmed' })
    expect(events).toEqual([false])

    window.removeEventListener(AGE_GATE_STATE_EVENT, onGateState)
    cleanup()
  })

  it('releases only its own inert and scroll locks on shield handoff without disturbing pre-existing inert', () => {
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'

    const cleanup = mountAgeGatePreHydrationShield()!
    const header = document.getElementById('outside-header')!
    const alreadyInert = document.getElementById('already-inert')!

    expect(header.hasAttribute('inert')).toBe(true)
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)

    window.dispatchEvent(new Event(AGE_GATE_SHIELD_HANDOFF_EVENT))

    expect(header.hasAttribute('inert')).toBe(false)
    expect(alreadyInert.hasAttribute('inert')).toBe(true)
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)
    expect(document.documentElement.classList.contains('touch-none')).toBe(false)

    cleanup()
  })

  it('degrades to in-memory confirmation when localStorage throws', () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    expect(readStoredAgeConfirmation(blocked)).toBeUndefined()
    expect(writeStoredAgeConfirmation(blocked, '123')).toBe(false)

    vi.stubGlobal('localStorage', {
      getItem: blocked,
      setItem: blocked,
    })
    const cleanup = mountAgeGatePreHydrationShield()!
    document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!.click()

    expect((window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]).toBe(true)
    expect(homeUiStore.getSnapshot().ageGateOpen).toBe(false)
    cleanup()
  })
})

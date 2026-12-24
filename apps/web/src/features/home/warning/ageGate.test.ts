// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AGE_CONFIRM_DURATION,
  CONFIRMED_AGE_KEY,
  CONFIRMED_IN_MEMORY_FLAG,
  hasValidAgeConfirmation,
  readStoredAgeConfirmation,
  writeStoredAgeConfirmation,
} from './ageGate'
import { AGE_GATE_STATE_EVENT, mountAgeGate } from './ageGateMount'

vi.mock('@lib/analytics/track', () => ({
  trackRybbitEvent: vi.fn(),
}))

function mountGateDom() {
  document.body.innerHTML = `
    <header id="outside-header"><button>Header</button></header>
    <main>
      <div id="content-sibling"><button>Item</button></div>
      <div data-age-gate-root data-state="closed" class="hidden">
        <div data-age-gate-overlay></div>
        <div data-age-gate-panel>
          <button type="button" data-age-gate-confirm>Confirm</button>
          <button type="button" data-age-gate-leave>Leave</button>
        </div>
      </div>
    </main>
    <div id="already-inert" inert></div>
  `
}

describe('ageGate decision and mount', () => {
  beforeEach(() => {
    localStorage.clear()
    delete (window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    mountGateDom()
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

  it('opens the gate when unconfirmed, marks ancestors siblings inert, and unlocks on confirm', () => {
    const events: boolean[] = []
    const onGateState = (e: Event) => {
      events.push((e as CustomEvent<{ open: boolean }>).detail.open)
    }
    window.addEventListener(AGE_GATE_STATE_EVENT, onGateState)

    const cleanup = mountAgeGate()!
    const root = document.querySelector<HTMLElement>('[data-age-gate-root]')!
    const confirmBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!
    const header = document.getElementById('outside-header')!
    const sibling = document.getElementById('content-sibling')!
    const alreadyInert = document.getElementById('already-inert')!

    expect(root.dataset.state).toBe('open')
    expect(header.hasAttribute('inert')).toBe(true)
    expect(sibling.hasAttribute('inert')).toBe(true)
    expect(document.activeElement).toBe(confirmBtn)

    confirmBtn.click()
    expect(root.dataset.state).toBe('closed')
    expect(header.hasAttribute('inert')).toBe(false)
    expect(sibling.hasAttribute('inert')).toBe(false)
    expect(alreadyInert.hasAttribute('inert')).toBe(true)
    expect(Number(localStorage.getItem(CONFIRMED_AGE_KEY))).toBeGreaterThan(0)
    expect(events).toEqual([true, false])
    window.removeEventListener(AGE_GATE_STATE_EVENT, onGateState)
    cleanup()
  })

  it('keeps focus trapped inside the panel and suppresses Escape dismissal while open', () => {
    const cleanup = mountAgeGate()!
    const confirmBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!
    const leaveBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-leave]')!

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
    const cleanup = mountAgeGate()!
    document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!.click()

    expect((window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]).toBe(true)
    expect(document.querySelector<HTMLElement>('[data-age-gate-root]')?.dataset.state).toBe('closed')
    cleanup()
  })
})

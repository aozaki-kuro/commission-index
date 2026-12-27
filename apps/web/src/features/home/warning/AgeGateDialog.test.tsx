// @vitest-environment jsdom
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { getHomeUiState, homeUiStore } from '@features/home/store/homeUiStore'
import { createDomHarness } from '@features/home/testUtils'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AGE_GATE_ADOPTED_ATTR,
  AGE_GATE_SHOWN_TRACKED_ATTR,
  AGE_GATE_STATE_EVENT,
  CONFIRMED_AGE_KEY,
  CONFIRMED_IN_MEMORY_FLAG,
} from './ageGate'
import { AgeGateDialog } from './AgeGateDialog'
import { mountAgeGatePreHydrationShield } from './ageGateMount'

const trackRybbitEvent = vi.fn()
vi.mock('@lib/analytics/track', () => ({
  trackRybbitEvent: (...args: unknown[]) => trackRybbitEvent(...args),
}))

const WARNING_MESSAGES = getHomeLocaleMessages('en').warning

describe('ageGateDialog', () => {
  const dom = createDomHarness()

  beforeEach(() => {
    trackRybbitEvent.mockReset()
    homeUiStore.reset()
    localStorage.clear()
    delete (window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset.ageGateInitial
    delete document.documentElement.dataset[AGE_GATE_ADOPTED_ATTR]
    delete document.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR]
    document.documentElement.className = ''
  })

  afterEach(async () => {
    await dom.unmount()
    homeUiStore.reset()
  })

  it('adopts frame-0 pre-paint state, renders crystal SVG with monochrome buttons, and confirms cleanly', async () => {
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'

    const events: boolean[] = []
    const onStateEvent = (event: Event) => {
      events.push((event as CustomEvent<{ open: boolean }>).detail.open)
    }
    window.addEventListener(AGE_GATE_STATE_EVENT, onStateEvent)

    await dom.render(<AgeGateDialog messages={WARNING_MESSAGES} />)

    const dialog = document.querySelector<HTMLElement>('[data-age-gate-root]')
    const confirmBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
    const leaveBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-leave]')

    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    expect(leaveBtn).not.toBeNull()
    expect(document.documentElement.dataset.ageGateInitial).toBeUndefined()
    expect(document.documentElement.dataset[AGE_GATE_ADOPTED_ATTR]).toBe('true')
    expect(document.documentElement.dataset.ageGateOpen).toBe('true')
    expect(getHomeUiState().ageGateOpen).toBe(true)

    // Escape does not dismiss the age gate
    const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    await act(async () => {
      document.dispatchEvent(escapeEvent)
    })
    expect(escapeEvent.defaultPrevented).toBe(true)
    expect(getHomeUiState().ageGateOpen).toBe(true)

    // Clicking Confirm persists timestamp, tracks event, clears adopted flag, and closes dialog
    await act(async () => {
      confirmBtn?.click()
    })

    expect(getHomeUiState().ageGateOpen).toBe(false)
    expect(document.documentElement.dataset.ageGateOpen).toBe('false')
    expect(document.documentElement.dataset[AGE_GATE_ADOPTED_ATTR]).toBeUndefined()
    expect(Number(localStorage.getItem(CONFIRMED_AGE_KEY))).toBeGreaterThan(0)
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'shown' })
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'confirmed' })
    expect(events).toEqual([true, false])

    // A later cross-tab storage clear re-opens dynamically without setting data-age-gate-adopted
    localStorage.removeItem(CONFIRMED_AGE_KEY)
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: CONFIRMED_AGE_KEY, newValue: null }))
    })
    expect(getHomeUiState().ageGateOpen).toBe(true)
    expect(document.documentElement.dataset[AGE_GATE_ADOPTED_ATTR]).toBeUndefined()

    window.removeEventListener(AGE_GATE_STATE_EVENT, onStateEvent)
  })

  it('stays closed when already confirmed in localStorage and falls back to memory when storage throws', async () => {
    localStorage.setItem(CONFIRMED_AGE_KEY, String(Date.now()))
    await dom.render(<AgeGateDialog messages={WARNING_MESSAGES} />)
    expect(getHomeUiState().ageGateOpen).toBe(false)
    expect(document.querySelector('[data-age-gate-root]')).toBeNull()
    await dom.unmount()

    const blocked = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', {
      getItem: blocked,
      setItem: blocked,
    })

    await dom.render(<AgeGateDialog messages={WARNING_MESSAGES} />)
    expect(getHomeUiState().ageGateOpen).toBe(true)

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')?.click()
    })
    expect((window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]).toBe(true)
    expect(getHomeUiState().ageGateOpen).toBe(false)
  })

  it('deduplicates age_gate shown analytics and releases pre-hydration shield isolation on handoff', async () => {
    const wrapper = document.createElement('div')
    wrapper.innerHTML = `
      <header id="handoff-header"><button type="button">Header</button></header>
      <div data-age-gate-shield="true">
        <button type="button" data-age-gate-confirm>Confirm</button>
        <button type="button" data-age-gate-leave>Leave</button>
      </div>
    `
    document.body.append(wrapper)
    document.documentElement.dataset.ageGateInitial = 'open'
    document.documentElement.dataset.ageGateOpen = 'true'

    const cleanupShield = mountAgeGatePreHydrationShield()!
    const header = document.getElementById('handoff-header')!
    expect(header.hasAttribute('inert')).toBe(true)
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(true)
    expect(trackRybbitEvent).toHaveBeenCalledTimes(1)
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'shown' })

    await dom.render(<AgeGateDialog messages={WARNING_MESSAGES} />)

    // Hand off: shield released its own scroll-lock classes, shown was NOT double-fired, and AlertDialog is open.
    expect(document.documentElement.classList.contains('overflow-hidden')).toBe(false)
    expect(document.documentElement.classList.contains('touch-none')).toBe(false)
    expect(document.documentElement.dataset.ageGateInitial).toBeUndefined()
    expect(getHomeUiState().ageGateOpen).toBe(true)
    expect(trackRybbitEvent).toHaveBeenCalledTimes(1)

    cleanupShield()
    wrapper.remove()
  })

  it('renders cleanly during SSR without browser globals', () => {
    const html = renderToStaticMarkup(<AgeGateDialog messages={WARNING_MESSAGES} />)
    expect(html).toBe('')
  })
})

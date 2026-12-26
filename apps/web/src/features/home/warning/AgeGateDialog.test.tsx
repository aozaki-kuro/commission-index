// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { getHomeUiState, homeUiStore } from '@features/home/store/homeUiStore'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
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

function createDomHarness() {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  const ensureMounted = () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    if (!container) {
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
    }
    return { container, root: root! }
  }

  return {
    async render(node: ReactNode) {
      const mounted = ensureMounted()
      await act(async () => mounted.root.render(node))
    },
    async unmount() {
      if (root) {
        const current = root
        root = null
        await act(async () => current.unmount())
      }
      container?.remove()
      container = null
    },
  }
}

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
    expect(document.documentElement.dataset.ageGateInitial).toBeUndefined()
    expect(document.documentElement.dataset.ageGateOpen).toBe('true')
    expect(getHomeUiState().ageGateOpen).toBe(true)

    // Scrollable modal & wrapping button footer for 320px / 200% zoom resilience
    const footer = dialog?.querySelector<HTMLElement>('[data-slot="alert-dialog-footer"]')
    expect(dialog?.className).toContain('overflow-y-auto')
    expect(dialog?.className).not.toContain('overflow-hidden')
    expect(footer?.className).toContain('flex-wrap')

    // Crystal mark SVG colors preserved
    expect(dialog?.innerHTML).toContain('#9D3757')
    expect(dialog?.innerHTML).toContain('#C15779')
    expect(dialog?.innerHTML).toContain('#F7EEF1')

    // Monochrome primary + secondary buttons (legacy blue/red pastel classes retired)
    expect(confirmBtn?.className).toContain('bg-gray-900')
    expect(confirmBtn?.className).not.toContain('bg-blue-100')
    expect(leaveBtn?.className).toContain('bg-gray-900/5')
    expect(leaveBtn?.className).not.toContain('bg-red-100')

    // Escape does not dismiss the age gate
    const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    await act(async () => {
      document.dispatchEvent(escapeEvent)
    })
    expect(escapeEvent.defaultPrevented).toBe(true)
    expect(getHomeUiState().ageGateOpen).toBe(true)

    // Clicking Confirm persists timestamp, tracks event, and closes dialog
    await act(async () => {
      confirmBtn?.click()
    })

    expect(getHomeUiState().ageGateOpen).toBe(false)
    expect(document.documentElement.dataset.ageGateOpen).toBe('false')
    expect(Number(localStorage.getItem(CONFIRMED_AGE_KEY))).toBeGreaterThan(0)
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'shown' })
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'confirmed' })
    expect(events).toEqual([true, false])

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

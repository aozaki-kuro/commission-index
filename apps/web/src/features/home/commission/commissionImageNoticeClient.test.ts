// @vitest-environment jsdom
import { AGE_GATE_STATE_EVENT } from '@features/home/warning/ageGate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountCommissionImageNoticeClient } from './commissionImageNoticeClient'
import { buildNoticeFromContextMenu } from './commissionImageNoticeShared'

describe('commissionImageNoticeClient', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.documentElement.dataset.ageConfirmed = 'true'
    document.body.innerHTML = `
      <div data-commission-image="true" data-commission-alt="© Artist &amp; Crystallize">
        <img alt="Kaede by Artist" />
      </div>
    `
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    delete document.documentElement.dataset.ageConfirmed
    document.body.innerHTML = ''
  })

  it('suppresses contextmenu notice while locked and drops queued initialNotice if revoked', () => {
    delete document.documentElement.dataset.ageConfirmed
    const img = document.querySelector('img')!
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 50,
    })
    Object.defineProperty(event, 'target', { value: img })

    expect(buildNoticeFromContextMenu(event, window)).toBeNull()
    expect(event.defaultPrevented).toBe(false)

    const cleanup = mountCommissionImageNoticeClient({ left: 64, top: 92, text: '© Artist & Crystallize' })
    expect(document.querySelector('[data-commission-image-notice="true"]')).toBeNull()
    cleanup()
  })

  it('clamps contextmenu coordinates inside the viewport', () => {
    const img = document.querySelector('img')!
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 2000,
      clientY: 2000,
    })
    Object.defineProperty(event, 'target', { value: img })

    const notice = buildNoticeFromContextMenu(event, { innerWidth: 500, innerHeight: 400 } as Window)
    expect(event.defaultPrevented).toBe(true)
    expect(notice).toEqual({
      left: 500 - 356,
      top: 400 - 120,
      text: '© Artist & Crystallize',
      transformOrigin: '356px 120px',
    })
  })

  it('renders status notice, auto-hides after 2200ms + 180ms fade, and dismisses on scroll or age-gate lock', () => {
    const cleanup = mountCommissionImageNoticeClient({
      left: 64,
      top: 92,
      text: '© Artist & Crystallize',
      transformOrigin: '14px 14px',
    })

    const noticeEl = document.querySelector<HTMLElement>('[data-commission-image-notice="true"]')
    expect(noticeEl).not.toBeNull()
    expect(noticeEl?.getAttribute('role')).toBe('status')
    expect(noticeEl?.getAttribute('aria-live')).toBe('polite')
    expect(noticeEl?.dataset.state).toBe('open')
    expect(noticeEl?.style.left).toBe('64px')
    expect(noticeEl?.style.top).toBe('92px')
    expect(noticeEl?.style.transformOrigin).toBe('14px 14px')
    expect(noticeEl?.textContent).toBe('© Artist & Crystallize')

    // Re-triggering with identical text skips redundant textContent writes (avoids duplicate live-region announcements).
    const textSetter = vi.fn()
    const origDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent')!
    Object.defineProperty(noticeEl!, 'textContent', {
      configurable: true,
      get() {
        return origDesc.get!.call(this)
      },
      set(value: string) {
        textSetter(value)
        origDesc.set!.call(this, value)
      },
    })
    document.querySelector('img')!.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 50,
    }))
    expect(textSetter).not.toHaveBeenCalled()
    delete (noticeEl as unknown as Record<string, unknown>).textContent

    vi.advanceTimersByTime(2200)
    expect(noticeEl?.dataset.state).toBe('closed')

    vi.advanceTimersByTime(180)
    expect(document.querySelector('[data-commission-image-notice="true"]')).toBeNull()

    const img = document.querySelector('img')!
    img.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 50,
    }))
    expect(document.querySelector('[data-commission-image-notice="true"]')?.textContent).toBe('© Artist & Crystallize')

    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(180)
    expect(document.querySelector('[data-commission-image-notice="true"]')).toBeNull()

    img.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 50,
    }))
    window.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open: true },
    }))
    vi.advanceTimersByTime(180)
    expect(document.querySelector('[data-commission-image-notice="true"]')).toBeNull()

    cleanup()
    expect(document.querySelector('[data-commission-image-notice-host="true"]')).toBeNull()
  })
})

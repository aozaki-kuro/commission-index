// @vitest-environment jsdom
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountCommissionImageNoticeClient } from './commissionImageNoticeClient'
import { buildNoticeFromContextMenu } from './commissionImageNoticeShared'

describe('imageCopyrightNotice & mountCommissionImageNoticeClient', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers()
    homeUiStore.reset()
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
    homeUiStore.reset()
    delete document.documentElement.dataset.ageConfirmed
    document.body.innerHTML = ''
  })

  it('suppresses contextmenu notice while age confirmation is still locked', () => {
    delete document.documentElement.dataset.ageConfirmed
    const img = document.querySelector('img')!
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 50,
    })
    Object.defineProperty(event, 'target', { value: img })

    const notice = buildNoticeFromContextMenu(event, window)
    expect(notice).toBeNull()
    expect(event.defaultPrevented).toBe(false)
  })

  it('drops a queued initialNotice if age confirmation was revoked while the client module loaded', async () => {
    delete document.documentElement.dataset.ageConfirmed
    let cleanup: (() => void) | null = null

    await act(async () => {
      cleanup = mountCommissionImageNoticeClient({
        left: 64,
        top: 92,
        text: '© Artist & Crystallize',
      })
    })

    expect(document.querySelector('[data-commission-image-notice="true"]')).toBeNull()

    await act(async () => {
      cleanup?.()
    })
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

    const notice = buildNoticeFromContextMenu(event, {
      innerWidth: 500,
      innerHeight: 400,
    } as Window)

    expect(event.defaultPrevented).toBe(true)
    expect(notice).toEqual({
      left: 500 - 356,
      top: 400 - 120,
      text: '© Artist & Crystallize',
      transformOrigin: '356px 120px',
    })
  })

  it('mounts a positioned frosted bookmark-slip status notice, auto-hides after 2200ms + 180ms fade, and dismisses on scroll', async () => {
    let cleanup: (() => void) | null = null

    await act(async () => {
      cleanup = mountCommissionImageNoticeClient({
        left: 64,
        top: 92,
        text: '© Artist & Crystallize',
      })
    })

    const noticeEl = document.querySelector<HTMLElement>('[data-commission-image-notice="true"]')
    expect(noticeEl).not.toBeNull()
    expect(noticeEl?.getAttribute('role')).toBe('status')
    expect(noticeEl?.className).toBe('copyright-notice is-open')
    expect(noticeEl?.dataset.state).toBe('open')
    expect(noticeEl?.style.left).toBe('64px')
    expect(noticeEl?.style.top).toBe('92px')
    expect(noticeEl?.style.background).toBe('')
    expect(noticeEl?.style.opacity).toBe('')
    expect(noticeEl?.textContent).toBe('© Artist & Crystallize')

    // Auto-hide starts at 2200ms (flips to closed state) and unmounts after 180ms fade.
    await act(async () => {
      vi.advanceTimersByTime(2200)
    })
    expect(noticeEl?.dataset.state).toBe('closed')
    expect(noticeEl?.className).toBe('copyright-notice')

    await act(async () => {
      vi.advanceTimersByTime(180)
    })
    expect(document.querySelector('[data-commission-image-notice="true"]')).toBeNull()

    // Subsequent contextmenu over [data-commission-image] reopens notice and scroll dismisses it.
    const img = document.querySelector('img')!
    await act(async () => {
      img.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 50,
      }))
    })
    expect(document.querySelector('[data-commission-image-notice="true"]')?.textContent).toBe('© Artist & Crystallize')

    await act(async () => {
      window.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(180)
    })
    expect(document.querySelector('[data-commission-image-notice="true"]')).toBeNull()

    await act(async () => {
      cleanup?.()
    })
    expect(document.querySelector('[data-commission-image-notice-host="true"]')).toBeNull()
  })
})

// @vitest-environment jsdom
import {
  encodeDeferredImageSrc,
  encodeDeferredImageSrcSet,
  promoteLockedCommissionDom,
} from '@features/home/commission/commissionImageKey'
import { COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AGE_CONFIRM_DURATION,
  AGE_CONFIRMED_ATTR,
  AGE_CONFIRMED_INITIAL_ATTR,
  AGE_GATE_ATTR,
  AGE_GATE_BOUND_ATTR,
  AGE_GATE_CLOSING_ATTR,
  AGE_GATE_EARLY_CONFIRMED_ATTR,
  AGE_GATE_SHOWN_TRACKED_ATTR,
  CONFIRMED_AGE_KEY,
  CONFIRMED_IN_MEMORY_FLAG,
  hasValidAgeConfirmation,
  isAgeGateOpen,
  readStoredAgeConfirmation,
  writeStoredAgeConfirmation,
} from './ageGate'
import { AGE_GATE_STATE_EVENT, mountAgeGateController } from './ageGateMount'

const trackRybbitEvent = vi.fn()
vi.mock('@lib/analytics/track', () => ({
  trackRybbitEvent: (...args: unknown[]) => trackRybbitEvent(...args),
}))

const SAMPLE_SRC = '/_astro/sample.abc_Z1280.webp'
const SAMPLE_SRCSET = '/_astro/sample.abc_Z768.webp 768w, /_astro/sample.abc_Z1280.webp 1280w'

function clearGateAttrs() {
  delete (window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]
  for (const key of [
    'ageGateOpen',
    AGE_GATE_ATTR,
    AGE_CONFIRMED_ATTR,
    AGE_CONFIRMED_INITIAL_ATTR,
    AGE_GATE_CLOSING_ATTR,
    AGE_GATE_EARLY_CONFIRMED_ATTR,
    AGE_GATE_SHOWN_TRACKED_ATTR,
  ]) {
    delete document.documentElement.dataset[key]
  }
}

function mountDockDom() {
  document.body.innerHTML = `
    <div id="opening-plate">
      <figure data-opening-lead-plate="true" data-opening-lead-public-id="pub-lead">
        <div data-commission-image="true">
          <img data-img-k="${encodeDeferredImageSrc(SAMPLE_SRC)}" data-img-s="${encodeDeferredImageSrcSet(SAMPLE_SRCSET)}"
            data-img-a="Lead — Artist" alt="Age-restricted preview" />
          <div data-commission-veil="true" class="veil"></div>
        </div>
        <a data-locked-href="https://www.pixiv.net/artworks/99" aria-disabled="true" tabindex="-1">Pixiv</a>
      </figure>
    </div>
    <div data-age-gate-bar-anchor="true" data-age-gate-locked-alt="Age-restricted preview">
      <div data-age-gate-bar="true"><button type="button" data-age-gate-confirm="">I’m 18 or older</button></div>
    </div>
    <div id="${COMMISSION_LIST_ROOT_ID}">
      <div data-commission-entry="true" data-commission-public-id="pub-1">
        <div data-commission-image="true">
          <div data-commission-veil="true"></div>
          <img data-img-k="${encodeDeferredImageSrc(SAMPLE_SRC)}" data-img-s="${encodeDeferredImageSrcSet(SAMPLE_SRCSET)}"
            data-img-a="Alice — Artist" alt="Age-restricted preview" />
        </div>
        <a data-locked-href="https://twitter.com/example/status/1" aria-disabled="true" tabindex="-1">Twitter</a>
      </div>
    </div>
  `
}

describe('ageGate decision and bottom floating dock controller', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    trackRybbitEvent.mockReset()
    homeUiStore.reset()
    localStorage.clear()
    clearGateAttrs()
    mountDockDom()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    homeUiStore.reset()
    clearGateAttrs()
    document.body.innerHTML = ''
  })

  it('validates age confirmation timestamps, expiry, Lighthouse bypass, memory flag, and default-locked polarity', () => {
    expect(isAgeGateOpen(document)).toBe(true)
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

  it('nudges without stealing focus, runs 280ms unlock handoff across #opening-plate & list, and re-locks on cross-tab clear', () => {
    const events: boolean[] = []
    const onGate = (e: Event) => events.push((e as CustomEvent<{ open: boolean }>).detail.open)
    window.addEventListener(AGE_GATE_STATE_EVENT, onGate)

    const cleanup = mountAgeGateController()!
    const bar = document.querySelector<HTMLElement>('[data-age-gate-bar="true"]')!
    const confirmBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!
    const leadVeil = document.querySelector<HTMLElement>('#opening-plate [data-commission-veil="true"]')!
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('img[data-img-k]'))
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-locked-href]'))

    expect(isAgeGateOpen(document)).toBe(true)
    expect(document.documentElement.dataset[AGE_GATE_ATTR]).toBe('locked')
    expect(imgs.every(i => i.getAttribute('src') === null)).toBe(true)
    expect(links.every(l => l.getAttribute('href') === null)).toBe(true)
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'shown' })

    // Locked plate click nudges without calling .focus(); repeat click extends 950ms timer; overlay open clears nudge.
    leadVeil.click()
    expect(bar.dataset.nudge).toBe('true')
    expect(document.activeElement).not.toBe(confirmBtn)
    vi.advanceTimersByTime(450)
    leadVeil.click()
    vi.advanceTimersByTime(940)
    expect(bar.dataset.nudge).toBe('true')
    vi.advanceTimersByTime(20)
    expect(bar.dataset.nudge).toBeUndefined()

    leadVeil.click()
    homeUiStore.setSearchOpen(true)
    expect(bar.dataset.nudge).toBeUndefined()
    homeUiStore.setSearchOpen(false)

    // Confirming is idempotent, promotes both #opening-plate & list immediately, and finishes dock exit at 280ms.
    leadVeil.click()
    confirmBtn.click()
    confirmBtn.click()
    expect(bar.dataset.nudge).toBeUndefined()
    expect(isAgeGateOpen(document)).toBe(false)
    expect(document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]).toBe('true')
    expect(imgs.every(i => i.getAttribute('src') === SAMPLE_SRC && i.getAttribute('srcset') === SAMPLE_SRCSET)).toBe(true)
    expect(links[0]!.getAttribute('href')).toBe('https://www.pixiv.net/artworks/99')
    expect(links[1]!.getAttribute('href')).toBe('https://twitter.com/example/status/1')
    expect(events).toEqual([true])
    expect(trackRybbitEvent).toHaveBeenCalledTimes(2)
    expect(trackRybbitEvent).toHaveBeenNthCalledWith(2, 'age_gate', { action: 'confirmed' })

    vi.advanceTimersByTime(280)
    expect(document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]).toBeUndefined()
    expect(events).toEqual([true, false])

    // Cross-tab storage clear re-locks and demotes both #opening-plate and list.
    localStorage.removeItem(CONFIRMED_AGE_KEY)
    window.dispatchEvent(new StorageEvent('storage', { key: CONFIRMED_AGE_KEY }))
    expect(isAgeGateOpen(document)).toBe(true)
    expect(imgs.every(i => i.getAttribute('src') === null && i.getAttribute('alt') === 'Age-restricted preview')).toBe(true)
    expect(links.every(l => l.getAttribute('href') === null)).toBe(true)
    expect(events).toEqual([true, false, true])

    window.removeEventListener(AGE_GATE_STATE_EVENT, onGate)
    cleanup()
  })

  it('degrades to in-memory confirmation when localStorage throws', () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    expect(readStoredAgeConfirmation(blocked)).toBeUndefined()
    expect(writeStoredAgeConfirmation(blocked, '123')).toBe(false)

    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    const cleanup = mountAgeGateController()!
    document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!.click()
    expect((window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]).toBe(true)
    expect(isAgeGateOpen(document)).toBe(false)
    cleanup()
  })

  it('adopts a pre-boot early tap and re-locks immediately if revoked in another tab before boot', () => {
    const events: boolean[] = []
    const onGate = (e: Event) => events.push((e as CustomEvent<{ open: boolean }>).detail.open)
    window.addEventListener(AGE_GATE_STATE_EVENT, onGate)

    // 1. Valid pre-boot early tap
    localStorage.setItem(CONFIRMED_AGE_KEY, String(Date.now()))
    document.documentElement.dataset[AGE_CONFIRMED_ATTR] = 'true'
    document.documentElement.dataset.ageGateOpen = 'false'
    document.documentElement.dataset[AGE_GATE_CLOSING_ATTR] = 'true'
    document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR] = 'true'

    const anchor = document.querySelector<HTMLElement>('[data-age-gate-bar-anchor="true"]')!
    const cleanup1 = mountAgeGateController()!
    expect(anchor.dataset[AGE_GATE_BOUND_ATTR]).toBe('true')
    expect(document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR]).toBeUndefined()
    expect(document.querySelector('img[data-img-k]')!.getAttribute('src')).toBe(SAMPLE_SRC)
    expect(trackRybbitEvent).toHaveBeenNthCalledWith(2, 'age_gate', { action: 'confirmed' })
    vi.advanceTimersByTime(280)
    expect(events).toEqual([false])
    cleanup1()

    // 2. Revoked pre-boot tap starts from a genuinely unlocked DOM (#opening-plate + list) and re-locks everything immediately.
    localStorage.clear()
    clearGateAttrs()
    mountDockDom()
    trackRybbitEvent.mockReset()
    events.length = 0
    document.documentElement.dataset[AGE_CONFIRMED_ATTR] = 'true'
    document.documentElement.dataset.ageGateOpen = 'false'
    document.documentElement.dataset[AGE_GATE_ATTR] = 'open'
    document.documentElement.dataset[AGE_GATE_CLOSING_ATTR] = 'true'
    document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR] = 'true'
    homeUiStore.setAgeGateOpen(false)
    promoteLockedCommissionDom(document)

    const promotedImgs = Array.from(document.querySelectorAll<HTMLImageElement>('img[data-img-k]'))
    const promotedLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-locked-href]'))
    expect(promotedImgs).toHaveLength(2)
    expect(promotedImgs.every(i => i.getAttribute('src') === SAMPLE_SRC && i.getAttribute('srcset') === SAMPLE_SRCSET)).toBe(true)
    expect(promotedLinks).toHaveLength(2)
    expect(promotedLinks.every(l => Boolean(l.getAttribute('href')))).toBe(true)

    const cleanup2 = mountAgeGateController()!
    expect(isAgeGateOpen(document)).toBe(true)
    expect(homeUiStore.getSnapshot().ageGateOpen).toBe(true)
    expect(document.documentElement.dataset[AGE_GATE_ATTR]).toBe('locked')
    expect(document.documentElement.dataset[AGE_CONFIRMED_ATTR]).toBeUndefined()
    expect(document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]).toBeUndefined()
    expect(document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR]).toBeUndefined()
    expect(promotedImgs.every(i =>
      i.getAttribute('src') === null
      && i.getAttribute('srcset') === null
      && i.getAttribute('alt') === 'Age-restricted preview',
    )).toBe(true)
    expect(promotedLinks.every(l =>
      l.getAttribute('href') === null
      && l.getAttribute('aria-disabled') === 'true'
      && l.getAttribute('tabindex') === '-1',
    )).toBe(true)
    expect(events).toEqual([true])
    expect(trackRybbitEvent).toHaveBeenCalledTimes(1)

    cleanup2()
    window.removeEventListener(AGE_GATE_STATE_EVENT, onGate)
  })
})

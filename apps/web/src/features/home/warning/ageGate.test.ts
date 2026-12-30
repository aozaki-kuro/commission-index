// @vitest-environment jsdom
import {
  encodeDeferredImageSrc,
  encodeDeferredImageSrcSet,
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

function mountNonModalDockDom() {
  document.body.innerHTML = `
    <div data-age-gate-bar-anchor="true" data-age-gate-locked-alt="Age-restricted preview">
      <div data-age-gate-bar="true">
        <button type="button" data-age-gate-confirm="">I’m 18 or older</button>
      </div>
    </div>
    <div data-mobile-hamburger="true">
      <div data-mobile-floating-capsule="true" inert=""></div>
    </div>
    <div id="${COMMISSION_LIST_ROOT_ID}">
      <div data-commission-entry="true" data-commission-public-id="pub-1">
        <div data-commission-image="true">
          <div data-commission-veil="true"></div>
          <img
            data-img-k="${encodeDeferredImageSrc(SAMPLE_SRC)}"
            data-img-s="${encodeDeferredImageSrcSet(SAMPLE_SRCSET)}"
            data-img-a="Alice — Artist"
            alt="Age-restricted preview"
            width="1280"
            height="525"
          />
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
    delete (window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset[AGE_GATE_ATTR]
    delete document.documentElement.dataset[AGE_CONFIRMED_ATTR]
    delete document.documentElement.dataset[AGE_CONFIRMED_INITIAL_ATTR]
    delete document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]
    delete document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR]
    delete document.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR]
    mountNonModalDockDom()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    homeUiStore.reset()
    delete (window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]
    delete document.documentElement.dataset.ageGateOpen
    delete document.documentElement.dataset[AGE_GATE_ATTR]
    delete document.documentElement.dataset[AGE_CONFIRMED_ATTR]
    delete document.documentElement.dataset[AGE_CONFIRMED_INITIAL_ATTR]
    delete document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]
    delete document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR]
    delete document.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR]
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

  it('nudges the dock on plate click, runs 280ms asymmetric unlock handoff, promotes DOM immediately, and re-locks on cross-tab clear', () => {
    const events: boolean[] = []
    const onGateState = (event: Event) => {
      events.push((event as CustomEvent<{ open: boolean }>).detail.open)
    }
    window.addEventListener(AGE_GATE_STATE_EVENT, onGateState)

    const cleanup = mountAgeGateController()!
    const bar = document.querySelector<HTMLElement>('[data-age-gate-bar="true"]')!
    const confirmBtn = document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!
    const veil = document.querySelector<HTMLElement>('[data-commission-veil="true"]')!
    const img = document.querySelector<HTMLImageElement>('img[data-img-k]')!
    const link = document.querySelector<HTMLAnchorElement>('a[data-locked-href]')!

    expect(isAgeGateOpen(document)).toBe(true)
    expect(document.documentElement.dataset[AGE_GATE_ATTR]).toBe('locked')
    expect(homeUiStore.getSnapshot().ageGateOpen).toBe(true)
    expect(img.getAttribute('src')).toBeNull()
    expect(link.getAttribute('href')).toBeNull()
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'shown' })

    // Clicking a frosted plate shows a crisp offset ruby outline ring (900ms) on the CTA without
    // stealing keyboard focus (`:focus-visible` must never fire from a pointer click on a locked plate).
    const preHydrationCapsule = document.querySelector<HTMLElement>('[data-mobile-floating-capsule="true"]')!
    expect(preHydrationCapsule.hasAttribute('inert')).toBe(true)
    veil.click()
    expect(bar.dataset.nudge).toBe('true')
    expect(document.activeElement).not.toBe(confirmBtn)
    expect(isAgeGateOpen(document)).toBe(true)
    // Repeat clicks synchronously restart the ring via style flush and extend the 950ms timer.
    vi.advanceTimersByTime(450)
    veil.click()
    expect(bar.dataset.nudge).toBe('true')
    vi.advanceTimersByTime(940)
    expect(bar.dataset.nudge).toBe('true')
    vi.advanceTimersByTime(20)
    expect(bar.dataset.nudge).toBeUndefined()

    // Opening Search / Mobile menu clears any active nudge so closing the overlay never replays it.
    veil.click()
    expect(bar.dataset.nudge).toBe('true')
    homeUiStore.setSearchOpen(true)
    expect(bar.dataset.nudge).toBeUndefined()
    homeUiStore.setSearchOpen(false)

    // Confirming mid-nudge clears `data-nudge` immediately so the dock exit runs cleanly.
    veil.click()
    expect(bar.dataset.nudge).toBe('true')
    // At t = 0ms: confirms immediately, promotes images & links, starts 280ms dock exit (`data-age-gate-closing`),
    // and defers `age-gate-state-change` (`open: false`) until t = 280ms so the mobile capsule never overlaps.
    confirmBtn.click()
    expect(bar.dataset.nudge).toBeUndefined()
    // Repeat keyboard activation during the 280ms exit animation must be a no-op (idempotent).
    confirmBtn.click()
    expect(isAgeGateOpen(document)).toBe(false)
    expect(document.documentElement.dataset[AGE_CONFIRMED_ATTR]).toBe('true')
    expect(document.documentElement.dataset[AGE_GATE_ATTR]).toBe('open')
    expect(document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]).toBe('true')
    expect(homeUiStore.getSnapshot().ageGateOpen).toBe(false)
    expect(img.getAttribute('srcset')).toBe(SAMPLE_SRCSET)
    expect(img.getAttribute('src')).toBe(SAMPLE_SRC)
    expect(img.getAttribute('alt')).toBe('Alice — Artist')
    expect(link.getAttribute('href')).toBe('https://twitter.com/example/status/1')
    expect(Number(localStorage.getItem(CONFIRMED_AGE_KEY))).toBeGreaterThan(0)
    expect(events).toEqual([true])
    expect(trackRybbitEvent).toHaveBeenCalledTimes(2)
    expect(trackRybbitEvent).toHaveBeenNthCalledWith(2, 'age_gate', { action: 'confirmed' })

    // At t = 280ms: dock exit settles, dispatches `open: false`, and clears pre-hydration capsule `inert`.
    vi.advanceTimersByTime(280)
    expect(document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]).toBeUndefined()
    expect(preHydrationCapsule.hasAttribute('inert')).toBe(false)
    expect(events).toEqual([true, false])

    // Cross-tab storage clear re-locks, demotes unhydrated images/links, and restores pre-hydration capsule `inert`.
    localStorage.removeItem(CONFIRMED_AGE_KEY)
    window.dispatchEvent(new StorageEvent('storage', { key: CONFIRMED_AGE_KEY }))
    expect(isAgeGateOpen(document)).toBe(true)
    expect(document.documentElement.dataset[AGE_GATE_ATTR]).toBe('locked')
    expect(homeUiStore.getSnapshot().ageGateOpen).toBe(true)
    expect(preHydrationCapsule.hasAttribute('inert')).toBe(true)
    expect(img.getAttribute('src')).toBeNull()
    expect(img.getAttribute('alt')).toBe('Age-restricted preview')
    expect(link.getAttribute('href')).toBeNull()
    expect(events).toEqual([true, false, true])

    window.removeEventListener(AGE_GATE_STATE_EVENT, onGateState)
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
    const cleanup = mountAgeGateController()!
    document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!.click()

    expect((window as unknown as Record<string, unknown>)[CONFIRMED_IN_MEMORY_FLAG]).toBe(true)
    expect(isAgeGateOpen(document)).toBe(false)
    expect(homeUiStore.getSnapshot().ageGateOpen).toBe(false)
    cleanup()
  })

  it('adopts a pre-boot early tap captured before mountAgeGateController evaluates', () => {
    const events: boolean[] = []
    const onGateState = (event: Event) => {
      events.push((event as CustomEvent<{ open: boolean }>).detail.open)
    }
    window.addEventListener(AGE_GATE_STATE_EVENT, onGateState)

    // Simulate the inline pre-boot script running on Tap 1 before HomeClientScript loads.
    localStorage.setItem(CONFIRMED_AGE_KEY, String(Date.now()))
    document.documentElement.dataset[AGE_CONFIRMED_ATTR] = 'true'
    document.documentElement.dataset.ageGateOpen = 'false'
    document.documentElement.dataset[AGE_GATE_CLOSING_ATTR] = 'true'
    document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR] = 'true'

    const anchor = document.querySelector<HTMLElement>('[data-age-gate-bar-anchor="true"]')!
    const img = document.querySelector<HTMLImageElement>('img[data-img-k]')!
    const link = document.querySelector<HTMLAnchorElement>('a[data-locked-href]')!

    const cleanup = mountAgeGateController()!
    expect(anchor.dataset[AGE_GATE_BOUND_ATTR]).toBe('true')
    expect(document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR]).toBeUndefined()
    expect(img.getAttribute('src')).toBe(SAMPLE_SRC)
    expect(link.getAttribute('href')).toBe('https://twitter.com/example/status/1')
    expect(trackRybbitEvent).toHaveBeenCalledTimes(2)
    expect(trackRybbitEvent).toHaveBeenNthCalledWith(1, 'age_gate', { action: 'shown' })
    expect(trackRybbitEvent).toHaveBeenNthCalledWith(2, 'age_gate', { action: 'confirmed' })
    expect(events).toEqual([])

    vi.advanceTimersByTime(280)
    expect(document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]).toBeUndefined()
    expect(events).toEqual([false])

    cleanup()
    expect(anchor.dataset[AGE_GATE_BOUND_ATTR]).toBeUndefined()
    window.removeEventListener(AGE_GATE_STATE_EVENT, onGateState)
  })

  it('re-locks immediately when an early pre-boot confirmation was revoked in another tab before module load', () => {
    const events: boolean[] = []
    const onGateState = (event: Event) => {
      events.push((event as CustomEvent<{ open: boolean }>).detail.open)
    }
    window.addEventListener(AGE_GATE_STATE_EVENT, onGateState)

    // Pre-boot tap set attributes, then another tab cleared localStorage before mountAgeGateController ran.
    document.documentElement.dataset[AGE_CONFIRMED_ATTR] = 'true'
    document.documentElement.dataset.ageGateOpen = 'false'
    document.documentElement.dataset[AGE_GATE_CLOSING_ATTR] = 'true'
    document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR] = 'true'

    const img = document.querySelector<HTMLImageElement>('img[data-img-k]')!
    const link = document.querySelector<HTMLAnchorElement>('a[data-locked-href]')!

    const cleanup = mountAgeGateController()!
    expect(document.documentElement.dataset[AGE_GATE_EARLY_CONFIRMED_ATTR]).toBeUndefined()
    expect(document.documentElement.dataset[AGE_CONFIRMED_ATTR]).toBeUndefined()
    expect(document.documentElement.dataset[AGE_GATE_CLOSING_ATTR]).toBeUndefined()
    expect(isAgeGateOpen(document)).toBe(true)
    expect(document.documentElement.dataset[AGE_GATE_ATTR]).toBe('locked')
    expect(homeUiStore.getSnapshot().ageGateOpen).toBe(true)
    expect(img.getAttribute('src')).toBeNull()
    expect(link.getAttribute('href')).toBeNull()
    expect(events).toEqual([true])
    expect(trackRybbitEvent).toHaveBeenCalledTimes(1)
    expect(trackRybbitEvent).toHaveBeenCalledWith('age_gate', { action: 'shown' })

    cleanup()
    window.removeEventListener(AGE_GATE_STATE_EVENT, onGateState)
  })

  it('promotes/demotes #opening-plate alongside #--------Commissions-------- and nudges on locked veil clicks', () => {
    const opening = document.createElement('div')
    opening.id = 'opening-plate'
    opening.innerHTML = `
      <figure data-opening-lead-plate="true" data-opening-lead-public-id="pub-lead">
        <div class="art-stage">
          <div data-commission-image="true" class="art-surface">
            <img
              data-img-k="${encodeDeferredImageSrc(SAMPLE_SRC)}"
              data-img-s="${encodeDeferredImageSrcSet(SAMPLE_SRCSET)}"
              data-img-a="Lead — Artist"
              alt="Age-restricted preview"
              width="1280"
              height="525"
            />
            <div data-commission-veil="true" class="veil"></div>
          </div>
        </div>
        <a data-locked-href="https://www.pixiv.net/artworks/99" aria-disabled="true" tabindex="-1">Pixiv &gt;</a>
      </figure>
    `
    document.body.prepend(opening)

    const cleanup = mountAgeGateController()!
    const bar = document.querySelector<HTMLElement>('[data-age-gate-bar="true"]')!
    const leadVeil = opening.querySelector<HTMLElement>('[data-commission-veil="true"]')!
    const leadImg = opening.querySelector<HTMLImageElement>('img[data-img-k]')!
    const leadLink = opening.querySelector<HTMLAnchorElement>('a[data-locked-href]')!

    // Clicking the frosted veil on #opening-plate while locked nudges the AgeGate bar.
    leadVeil.click()
    expect(bar.dataset.nudge).toBe('true')
    expect(leadImg.getAttribute('src')).toBeNull()

    // Confirming promotes #opening-plate too.
    document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!.click()
    expect(leadImg.getAttribute('src')).toBe(SAMPLE_SRC)
    expect(leadImg.getAttribute('alt')).toBe('Lead — Artist')
    expect(leadLink.getAttribute('href')).toBe('https://www.pixiv.net/artworks/99')

    // Cross-tab revocation demotes #opening-plate back to locked.
    localStorage.removeItem(CONFIRMED_AGE_KEY)
    window.dispatchEvent(new StorageEvent('storage', { key: CONFIRMED_AGE_KEY }))
    expect(leadImg.getAttribute('src')).toBeNull()
    expect(leadImg.getAttribute('alt')).toBe('Age-restricted preview')
    expect(leadLink.getAttribute('href')).toBeNull()

    cleanup()
  })

  it('unlocks ONLY the active multi-slot #opening-plate candidate and never promotes inactive slots', () => {
    const opening = document.createElement('div')
    opening.id = 'opening-plate'
    opening.dataset.openingLeadPublicId = 'pub-slot-0'
    opening.innerHTML = [0, 1, 2].map((slot) => {
      const loading = slot === 0
        ? 'eager'
        : 'lazy'
      const fetchPriority = slot === 0
        ? 'high'
        : 'low'
      return `
      <div class="opening-plate-slot" data-lead-slot="${slot}">
        <figure data-opening-lead-plate="true" data-opening-lead-public-id="pub-slot-${slot}">
          <div class="art-stage">
            <div data-commission-image="true" class="art-surface">
              <img
                data-img-k="${encodeDeferredImageSrc(`/_astro/pool-${slot}.webp`)}"
                data-img-s="${encodeDeferredImageSrcSet(`/_astro/pool-${slot}_768.webp 768w, /_astro/pool-${slot}.webp 1280w`)}"
                data-img-a="Pool Slot ${slot}"
                alt="Age-restricted preview"
                loading="${loading}"
                fetchpriority="${fetchPriority}"
                width="1280"
                height="525"
              />
              <div data-commission-veil="true" class="veil"></div>
            </div>
          </div>
          <a data-locked-href="https://www.pixiv.net/artworks/${slot + 1}" aria-disabled="true" tabindex="-1">Pixiv &gt;</a>
        </figure>
      </div>
    `
    }).join('')
    document.body.prepend(opening)
    document.documentElement.dataset.leadSlot = '2'

    const cleanup = mountAgeGateController()!
    try {
      const slotImgs = Array.from(opening.querySelectorAll<HTMLImageElement>('img[data-img-k]'))
      const slotLinks = Array.from(opening.querySelectorAll<HTMLAnchorElement>('a[data-locked-href]'))

      // Before confirmation, all 3 slots remain strictly locked.
      for (const img of slotImgs) {
        expect(img.getAttribute('src')).toBeNull()
        expect(img.getAttribute('srcset')).toBeNull()
      }

      // Confirming promotes ONLY active slot 2; slots 0 & 1 stay src-less and never download.
      document.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')!.click()
      expect(opening.dataset.openingLeadPublicId).toBe('pub-slot-2')

      for (const inactive of [0, 1]) {
        expect(slotImgs[inactive]!.getAttribute('src')).toBeNull()
        expect(slotImgs[inactive]!.getAttribute('srcset')).toBeNull()
        expect(slotImgs[inactive]!.getAttribute('fetchpriority')).toBe('low')
        expect(slotImgs[inactive]!.getAttribute('loading')).toBe('lazy')
        expect(slotLinks[inactive]!.getAttribute('href')).toBeNull()
      }

      expect(slotImgs[2]!.getAttribute('src')).toBe('/_astro/pool-2.webp')
      expect(slotImgs[2]!.getAttribute('srcset')).toBe('/_astro/pool-2_768.webp 768w, /_astro/pool-2.webp 1280w')
      expect(slotImgs[2]!.getAttribute('alt')).toBe('Pool Slot 2')
      expect(slotImgs[2]!.getAttribute('fetchpriority')).toBe('high')
      expect(slotImgs[2]!.getAttribute('loading')).toBe('eager')
      expect(slotLinks[2]!.getAttribute('href')).toBe('https://www.pixiv.net/artworks/3')

      // Cross-tab revocation re-locks all slots and restores slot 0 SSR priority defaults.
      localStorage.removeItem(CONFIRMED_AGE_KEY)
      window.dispatchEvent(new StorageEvent('storage', { key: CONFIRMED_AGE_KEY }))
      expect(slotImgs[2]!.getAttribute('src')).toBeNull()
      expect(slotImgs[0]!.getAttribute('fetchpriority')).toBe('high')
      expect(slotImgs[0]!.getAttribute('loading')).toBe('eager')
      expect(slotImgs[2]!.getAttribute('fetchpriority')).toBe('low')
      expect(slotImgs[2]!.getAttribute('loading')).toBe('lazy')
    }
    finally {
      delete document.documentElement.dataset.leadSlot
      cleanup()
    }
  })
})

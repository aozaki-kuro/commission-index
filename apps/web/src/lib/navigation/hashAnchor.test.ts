// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bypassHomeContentVisibility,
  clearHashIfTargetOffscreen,
  clearLocationHash,
  getHashAnchorLifecycle,
  getHashTarget,
  isEntryVisibleForAnchoring,
  isHashTargetHiddenByFilter,
  resetHashAnchorState,
  resetHomeContentVisibilityBypass,
  scrollToHashTargetFromHrefWithoutHash,
  setHashAnchorState,
  subscribeHashAnchorLifecycle,
} from './hashAnchor'
import {
  getHomeNavigationTransaction,
  resetHomeNavigationTransaction,
} from './homeNavigationTransaction'

describe('hashAnchor', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    resetHomeContentVisibilityBypass(document)
    resetHashAnchorState()
    resetHomeNavigationTransaction()
    history.replaceState(null, '', '/')
    vi.stubGlobal('innerHeight', 800)
  })

  it('resolves all 7 anchor formats cleanly on single-panel static routes', () => {
    const uuid = '89624188-2054-4ad7-975a-e025e8baa6b3'
    document.body.innerHTML = `
      <div id="studio-k" data-character-section="true">
        <h2 id="title-studio-k">Studio K</h2>
        <span id="studio-k-20250102" class="sr-only" aria-hidden="true"></span>
        <div id="studio-k-8962418ab" data-commission-entry="true" data-commission-search-key="studio-k::${uuid}"></div>
      </div>
      <section id="timeline-year-2025" data-character-section="true">
        <div id="title-timeline-year-2025"><h2>2025</h2></div>
      </section>
    `

    expect(getHashTarget('#studio-k')).toBe(document.getElementById('studio-k'))
    expect(getHashTarget('#title-studio-k')).toBe(document.getElementById('title-studio-k'))
    expect(getHashTarget('#studio-k-8962418ab')).toBe(document.getElementById('studio-k-8962418ab'))
    expect(getHashTarget(`#studio-k-commission-${uuid}`)).toBe(document.getElementById('studio-k-8962418ab'))
    expect(getHashTarget(`#renamed-character-commission-${uuid}`)).toBe(document.getElementById('studio-k-8962418ab'))
    expect(getHashTarget('#studio-k-20250102')).toBe(document.getElementById('studio-k-20250102'))
    expect(getHashTarget('#timeline-year-2025')).toBe(document.getElementById('timeline-year-2025'))
    expect(getHashTarget('#title-timeline-year-2025')).toBe(document.getElementById('title-timeline-year-2025'))
  })

  it('scrolls to the active view panel target when dual panels still coexist', () => {
    document.body.innerHTML = `
      <div data-commission-view-panel data-commission-view-active="false">
        <article id="comm-1"></article>
      </div>
      <div data-commission-view-panel data-commission-view-active="true">
        <article id="comm-1"></article>
      </div>
    `
    const [inactive, active] = document.querySelectorAll<HTMLElement>('#comm-1')
    const inactiveSpy = vi.fn()
    const activeSpy = vi.fn()
    inactive.scrollIntoView = inactiveSpy
    active.scrollIntoView = activeSpy

    expect(scrollToHashTargetFromHrefWithoutHash('https://example.com/#comm-1')).toBe(true)
    expect(document.documentElement.dataset.homeCvBypass).toBe('true')
    expect(inactiveSpy).not.toHaveBeenCalled()
    expect(activeSpy).toHaveBeenCalledOnce()

    delete document.documentElement.dataset.homeCvBypass
    expect(scrollToHashTargetFromHrefWithoutHash('#missing')).toBe(false)
    expect(document.documentElement.dataset.homeCvBypass).toBeUndefined()
  })

  it('clears the hash when target is missing or scrolled offscreen beyond tolerance, but keeps it within tolerance', () => {
    history.replaceState(null, '', '/#target')
    expect(clearHashIfTargetOffscreen()).toBe(true)
    expect(window.location.hash).toBe('')

    document.body.innerHTML = `<div id="target"></div>`
    const target = document.getElementById('target')!

    history.replaceState(null, '', '/#target')
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: -1, bottom: 200 } as DOMRect)
    expect(clearHashIfTargetOffscreen()).toBe(false)
    expect(window.location.hash).toBe('#target')

    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: -5, bottom: 200 } as DOMRect)
    expect(clearHashIfTargetOffscreen()).toBe(true)
    expect(window.location.hash).toBe('')
  })

  it('enforces the 4-state hash lifecycle: NEVER clears pending or failed hashes, clears unknown and offscreen resolved', () => {
    const snapshots: Array<string | null> = []
    const unsubscribe = subscribeHashAnchorLifecycle(snap => snapshots.push(snap?.state ?? null))

    // pending: never cleared even if target is not yet in DOM or offscreen.
    history.replaceState(null, '', '/#archived-item')
    setHashAnchorState('#archived-item', 'pending')
    expect(getHashAnchorLifecycle()).toEqual({ hash: '#archived-item', state: 'pending', filteredOut: false })
    expect(clearHashIfTargetOffscreen()).toBe(false)
    expect(window.location.hash).toBe('#archived-item')

    // failed: never cleared (keeps link intact for retry or clearing active search filter).
    setHashAnchorState('#archived-item', 'failed', { filteredOut: true })
    expect(getHashAnchorLifecycle()).toEqual({ hash: '#archived-item', state: 'failed', filteredOut: true })
    expect(clearHashIfTargetOffscreen()).toBe(false)
    expect(window.location.hash).toBe('#archived-item')

    // unknown: cleared immediately.
    setHashAnchorState('#archived-item', 'unknown')
    expect(clearHashIfTargetOffscreen()).toBe(true)
    expect(window.location.hash).toBe('')
    expect(getHashAnchorLifecycle()).toBeNull()

    // resolved: preserved while onscreen, cleared once top leaves viewport.
    document.body.innerHTML = '<div id="landed"></div>'
    const landed = document.getElementById('landed')!
    history.replaceState(null, '', '/#landed')
    setHashAnchorState('#landed', 'resolved')
    vi.spyOn(landed, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 300 } as DOMRect)
    expect(clearHashIfTargetOffscreen()).toBe(false)
    expect(window.location.hash).toBe('#landed')

    vi.spyOn(landed, 'getBoundingClientRect').mockReturnValue({ top: -12, bottom: 300 } as DOMRect)
    expect(clearHashIfTargetOffscreen()).toBe(true)
    expect(window.location.hash).toBe('')

    expect(snapshots).toContain('pending')
    expect(snapshots).toContain('failed')
    expect(snapshots).toContain('unknown')
    expect(snapshots).toContain('resolved')
    unsubscribe()
  })

  it('marks filter-hidden hash targets (including sibling legacy date anchors) as failed instead of silently stripping the hash', () => {
    document.body.innerHTML = `
      <div id="studio-k" data-character-section="true">
        <span id="studio-k-20250102" class="sr-only" aria-hidden="true"></span>
        <div id="studio-k-8962418" data-commission-entry="true" class="hidden"></div>
        <div id="studio-k-1111111" data-commission-entry="true"></div>
      </div>
    `
    const entry = document.getElementById('studio-k-8962418')!
    expect(isHashTargetHiddenByFilter(entry)).toBe(true)

    history.replaceState(null, '', '/?q=other#studio-k-8962418')
    expect(clearHashIfTargetOffscreen()).toBe(false)
    expect(window.location.hash).toBe('#studio-k-8962418')
    expect(getHashAnchorLifecycle()).toEqual({
      hash: '#studio-k-8962418',
      state: 'failed',
      filteredOut: true,
    })

    // Sibling legacy date anchor `<span class="sr-only">` before a `.hidden` entry in a still-visible section.
    resetHashAnchorState()
    const legacyDateSpan = document.getElementById('studio-k-20250102')!
    expect(isHashTargetHiddenByFilter(legacyDateSpan)).toBe(true)

    history.replaceState(null, '', '/?q=other#studio-k-20250102')
    expect(clearHashIfTargetOffscreen()).toBe(false)
    expect(window.location.hash).toBe('#studio-k-20250102')
    expect(getHashAnchorLifecycle()).toEqual({
      hash: '#studio-k-20250102',
      state: 'failed',
      filteredOut: true,
    })

    // Visible entry is not marked hidden by filter.
    const visibleEntry = document.getElementById('studio-k-1111111')!
    expect(isHashTargetHiddenByFilter(visibleEntry)).toBe(false)
  })

  it('resolves legacy #<sectionId>-commission-<uuid> hashes via data-commission-search-key in the active panel only', () => {
    const uuid = '89624188-2054-4ad7-975a-e025e8baa6b3'
    document.body.innerHTML = `
      <div data-commission-view-panel data-commission-view-active="false">
        <article id="studio-k-8962418" data-commission-search-key="studio-k::${uuid}"></article>
      </div>
      <div data-commission-view-panel data-commission-view-active="true">
        <article id="studio-k-8962418" data-commission-search-key="studio-k::${uuid}"></article>
      </div>
    `
    const [inactive, active] = document.querySelectorAll<HTMLElement>('#studio-k-8962418')
    const inactiveSpy = vi.fn()
    const activeSpy = vi.fn()
    inactive.scrollIntoView = inactiveSpy
    active.scrollIntoView = activeSpy

    const legacyHash = `#studio-k-commission-${uuid}`
    expect(getHashTarget(legacyHash)).toBe(active)
    expect(scrollToHashTargetFromHrefWithoutHash(`https://example.com/${legacyHash}`)).toBe(true)
    expect(inactiveSpy).not.toHaveBeenCalled()
    expect(activeSpy).toHaveBeenCalledOnce()

    // Renamed section fallback matches by trailing `::<uuid>` inside the active panel.
    const renamedHash = `#old-name-commission-${uuid}`
    expect(getHashTarget(renamedHash)).toBe(active)

    history.replaceState(null, '', `/${legacyHash}`)
    vi.spyOn(active, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 200 } as DOMRect)
    clearHashIfTargetOffscreen()
    expect(window.location.hash).toBe(legacyHash)

    vi.spyOn(active, 'getBoundingClientRect').mockReturnValue({ top: -10, bottom: 200 } as DOMRect)
    clearHashIfTargetOffscreen()
    expect(window.location.hash).toBe('')

    // Legacy entry only in an inactive panel does not leak through.
    const onlyInactiveUuid = '11111111-2222-4333-8444-555555555555'
    document.body.innerHTML = `
      <div data-commission-view-panel data-commission-view-active="false">
        <article id="alpha-1111111" data-commission-search-key="alpha::${onlyInactiveUuid}"></article>
      </div>
      <div data-commission-view-panel data-commission-view-active="true"></div>
    `
    expect(getHashTarget(`#alpha-commission-${onlyInactiveUuid}`)).toBeNull()
  })

  it('resolves canonical, legacy UUID, renamed-section UUID, and legacy date hashes directly to the canonical gallery card when #opening-plate also showcases the lead work', () => {
    const leadUuid = '22913a24-4f46-4842-a85d-196dc01f501f'
    document.body.innerHTML = `
      <div id="opening-plate" data-opening-lead-public-id="${leadUuid}">
        <figure
          class="exhibit-plate"
          data-opening-lead-plate="true"
          data-opening-lead-public-id="${leadUuid}"
        ></figure>
      </div>
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <section id="studio-k" data-character-section="true">
          <span id="studio-k-20261222" class="sr-only" aria-hidden="true"></span>
          <figure
            id="studio-k-22913a2"
            data-commission-entry="true"
            data-commission-public-id="${leadUuid}"
            data-commission-search-key="studio-k::${leadUuid}"
            data-legacy-date-anchor="studio-k-20261222"
          ></figure>
        </section>
      </div>
    `
    const canonicalGalleryFigure = document.querySelector('[data-commission-view-panel="character"] #studio-k-22913a2')
    const canonicalDateAnchor = document.querySelector('[data-commission-view-panel="character"] #studio-k-20261222')

    expect(getHashTarget('#studio-k-22913a2')).toBe(canonicalGalleryFigure)
    expect(getHashTarget(`#studio-k-commission-${leadUuid}`)).toBe(canonicalGalleryFigure)
    expect(getHashTarget(`#renamed-studio-commission-${leadUuid}`)).toBe(canonicalGalleryFigure)
    expect(getHashTarget('#studio-k-20261222')).toBe(canonicalDateAnchor)
  })

  it('keeps canonical gallery anchoring intact and excludes inactive slots when #opening-plate has multiple pool slots', () => {
    const slot0Uuid = '11111111-1111-4111-8111-111111111111'
    const slot1Uuid = '22222222-2222-4222-8222-222222222222'
    document.body.innerHTML = `
      <div id="opening-plate" data-opening-lead-public-id="${slot1Uuid}">
        <div class="opening-plate-slot" data-lead-slot="0">
          <figure class="exhibit-plate" data-opening-lead-plate="true" data-opening-lead-public-id="${slot0Uuid}"></figure>
        </div>
        <div class="opening-plate-slot" data-lead-slot="1">
          <figure class="exhibit-plate" data-opening-lead-plate="true" data-opening-lead-public-id="${slot1Uuid}"></figure>
        </div>
      </div>
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <section id="studio-k" data-character-section="true">
          <figure
            id="studio-k-1111111"
            data-commission-entry="true"
            data-commission-public-id="${slot0Uuid}"
            data-commission-search-key="studio-k::${slot0Uuid}"
          ></figure>
          <figure
            id="studio-k-2222222"
            data-commission-entry="true"
            data-commission-public-id="${slot1Uuid}"
            data-commission-search-key="studio-k::${slot1Uuid}"
          ></figure>
        </section>
      </div>
    `
    document.documentElement.dataset.leadSlot = '1'
    try {
      const slot0Figure = document.querySelector<HTMLElement>('.opening-plate-slot[data-lead-slot="0"] figure')!
      const slot1Figure = document.querySelector<HTMLElement>('.opening-plate-slot[data-lead-slot="1"] figure')!
      const gallerySlot0 = document.querySelector<HTMLElement>('#studio-k-1111111')!
      const gallerySlot1 = document.querySelector<HTMLElement>('#studio-k-2222222')!

      expect(isEntryVisibleForAnchoring(slot0Figure)).toBe(false)
      expect(isEntryVisibleForAnchoring(slot1Figure)).toBe(true)
      expect(getHashTarget('#studio-k-1111111')).toBe(gallerySlot0)
      expect(getHashTarget(`#studio-k-commission-${slot0Uuid}`)).toBe(gallerySlot0)
      expect(getHashTarget('#studio-k-2222222')).toBe(gallerySlot1)
      expect(getHashTarget(`#studio-k-commission-${slot1Uuid}`)).toBe(gallerySlot1)
    }
    finally {
      delete document.documentElement.dataset.leadSlot
    }
  })

  it('notifies homeNavigationTransaction when clearLocationHash removes a hash silently', () => {
    history.replaceState(null, '', '/ja/?q=alice#studio-k-8962418')
    const tx = getHomeNavigationTransaction()
    const commits: Array<{ reason: string, hash: string, previousHash: string, hashChanged: boolean, preserveUncommittedInput: boolean }> = []
    const unsub = tx.subscribe((event) => {
      commits.push({
        reason: event.reason,
        hash: event.location.hash,
        previousHash: event.previousLocation.hash,
        hashChanged: event.hashChanged,
        preserveUncommittedInput: event.preserveUncommittedInput,
      })
    })

    clearLocationHash(window)
    expect(window.location.hash).toBe('')
    expect(commits).toEqual([
      {
        reason: 'hash-only',
        hash: '',
        previousHash: '#studio-k-8962418',
        hashChanged: true,
        preserveUncommittedInput: true,
      },
    ])
    unsub()
  })

  it('clears data-home-cv-bypass cleanly after anchor settle and subsequent user scroll idle', () => {
    vi.useFakeTimers()
    try {
      bypassHomeContentVisibility(document)
      expect(document.documentElement.dataset.homeCvBypass).toBe('true')

      // Scroll events before settle completes do not prematurely clear cv-bypass.
      vi.advanceTimersByTime(100)
      window.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(200)
      expect(document.documentElement.dataset.homeCvBypass).toBe('true')

      // Once settle completes and the user scrolls, cv-bypass clears after scroll idle.
      vi.advanceTimersByTime(100)
      window.dispatchEvent(new WheelEvent('wheel'))
      vi.advanceTimersByTime(100)
      expect(document.documentElement.dataset.homeCvBypass).toBe('true')

      vi.advanceTimersByTime(100)
      expect(document.documentElement.dataset.homeCvBypass).toBeUndefined()
    }
    finally {
      resetHomeContentVisibilityBypass(document)
      resetHashAnchorState()
      vi.useRealTimers()
    }
  })

  it('keeps cv-bypass cleanup alive when clearHashIfTargetOffscreen resets hash state on scroll and clears via no-scroll fallback', () => {
    vi.useFakeTimers()
    try {
      document.body.innerHTML = `
        <div data-commission-view-panel="character" data-commission-view-active="true">
          <article id="studio-k-8962418" data-commission-entry="true"></article>
        </div>
      `
      const target = document.getElementById('studio-k-8962418')!
      history.replaceState(null, '', '/#studio-k-8962418')
      setHashAnchorState('#studio-k-8962418', 'resolved')
      bypassHomeContentVisibility(document)
      expect(document.documentElement.dataset.homeCvBypass).toBe('true')

      // Wait for settle, then scroll target offscreen so `clearHashIfTargetOffscreen()` calls
      // `clearLocationHash()` -> `resetHashAnchorState()`. CV bypass cleanup MUST still run.
      vi.advanceTimersByTime(400)
      vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: -120, bottom: 80 } as DOMRect)
      expect(clearHashIfTargetOffscreen(window, document)).toBe(true)
      expect(window.location.hash).toBe('')
      expect(getHashAnchorLifecycle()).toBeNull()

      window.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(200)
      expect(document.documentElement.dataset.homeCvBypass).toBeUndefined()

      // Even if the user never scrolls after a deep link settles, the bounded fallback clears cv-bypass.
      bypassHomeContentVisibility(document)
      expect(document.documentElement.dataset.homeCvBypass).toBe('true')
      vi.advanceTimersByTime(350 + 2400)
      expect(document.documentElement.dataset.homeCvBypass).toBe('true')
      vi.advanceTimersByTime(150)
      expect(document.documentElement.dataset.homeCvBypass).toBeUndefined()
    }
    finally {
      resetHomeContentVisibilityBypass(document)
      resetHashAnchorState()
      vi.useRealTimers()
    }
  })
})

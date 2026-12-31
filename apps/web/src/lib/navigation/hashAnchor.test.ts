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
import { getHomeNavigationTransaction, resetHomeNavigationTransaction } from './homeNavigationTransaction'

describe('hashAnchor', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    resetHomeContentVisibilityBypass(document)
    resetHashAnchorState()
    resetHomeNavigationTransaction()
    history.replaceState(null, '', '/')
    vi.stubGlobal('innerHeight', 800)
  })

  it('resolves all 7 anchor formats cleanly to canonical gallery cards and excludes inactive #opening-plate slots', () => {
    const slot0Uuid = '89624188-2054-4ad7-975a-e025e8baa6b3'
    const slot1Uuid = '22913a24-4f46-4842-a85d-196dc01f501f'
    document.body.innerHTML = `
      <div id="opening-plate" data-opening-lead-public-id="${slot1Uuid}">
        <div class="opening-plate-slot" data-lead-slot="0"><figure data-opening-lead-plate="true" data-opening-lead-public-id="${slot0Uuid}"></figure></div>
        <div class="opening-plate-slot" data-lead-slot="1"><figure data-opening-lead-plate="true" data-opening-lead-public-id="${slot1Uuid}"></figure></div>
      </div>
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <div id="studio-k" data-character-section="true">
          <h2 id="title-studio-k">Studio K</h2>
          <span id="studio-k-20250102" class="sr-only" aria-hidden="true"></span>
          <figure id="studio-k-8962418ab" data-commission-entry="true" data-commission-search-key="studio-k::${slot0Uuid}" data-legacy-date-anchor="studio-k-20250102"></figure>
        </div>
        <section id="timeline-year-2025" data-character-section="true"><div id="title-timeline-year-2025"><h2>2025</h2></div></section>
      </div>
    `
    document.documentElement.dataset.leadSlot = '1'
    try {
      const card = document.getElementById('studio-k-8962418ab')!
      expect(getHashTarget('#studio-k')).toBe(document.getElementById('studio-k'))
      expect(getHashTarget('#title-studio-k')).toBe(document.getElementById('title-studio-k'))
      expect(getHashTarget('#studio-k-8962418ab')).toBe(card)
      expect(getHashTarget(`#studio-k-commission-${slot0Uuid}`)).toBe(card)
      expect(getHashTarget(`#renamed-character-commission-${slot0Uuid}`)).toBe(card)
      expect(getHashTarget('#studio-k-20250102')).toBe(document.getElementById('studio-k-20250102'))
      expect(getHashTarget('#timeline-year-2025')).toBe(document.getElementById('timeline-year-2025'))
      expect(getHashTarget('#title-timeline-year-2025')).toBe(document.getElementById('title-timeline-year-2025'))

      expect(isEntryVisibleForAnchoring(document.querySelector('.opening-plate-slot[data-lead-slot="0"] figure')!)).toBe(false)
      expect(isEntryVisibleForAnchoring(document.querySelector('.opening-plate-slot[data-lead-slot="1"] figure')!)).toBe(true)

      const scrollSpy = vi.fn()
      card.scrollIntoView = scrollSpy
      expect(scrollToHashTargetFromHrefWithoutHash('https://example.com/#studio-k-8962418ab')).toBe(true)
      expect(document.documentElement.dataset.homeCvBypass).toBe('true')
      expect(scrollSpy).toHaveBeenCalledOnce()
      expect(scrollToHashTargetFromHrefWithoutHash('#missing')).toBe(false)
    }
    finally {
      delete document.documentElement.dataset.leadSlot
    }
  })

  it('enforces 4-state hash lifecycle and preserves filter-hidden hash targets (incl. sibling legacy date anchors)', () => {
    const seen: Array<string | null> = []
    const unsub = subscribeHashAnchorLifecycle(snap => seen.push(snap?.state ?? null))

    history.replaceState(null, '', '/#archived-item')
    setHashAnchorState('#archived-item', 'pending')
    expect(clearHashIfTargetOffscreen()).toBe(false)

    setHashAnchorState('#archived-item', 'failed', { filteredOut: true })
    expect(clearHashIfTargetOffscreen()).toBe(false)

    setHashAnchorState('#archived-item', 'unknown')
    expect(clearHashIfTargetOffscreen()).toBe(true)
    expect(window.location.hash).toBe('')

    document.body.innerHTML = `
      <div id="studio-k" data-character-section="true">
        <span id="studio-k-20250102" class="sr-only"></span>
        <div id="studio-k-8962418" data-commission-entry="true" class="hidden"></div>
        <div id="studio-k-1111111" data-commission-entry="true"></div>
      </div>
    `
    // Filter-hidden card & sibling legacy date anchor stay failed rather than stripping hash.
    for (const hash of ['#studio-k-8962418', '#studio-k-20250102']) {
      resetHashAnchorState()
      expect(isHashTargetHiddenByFilter(document.getElementById(hash.slice(1))!)).toBe(true)
      history.replaceState(null, '', `/?q=other${hash}`)
      expect(clearHashIfTargetOffscreen()).toBe(false)
      expect(window.location.hash).toBe(hash)
      expect(getHashAnchorLifecycle()).toEqual({ hash, state: 'failed', filteredOut: true })
    }

    // Visible resolved target stays within 2px tolerance and clears once scrolled past.
    const visible = document.getElementById('studio-k-1111111')!
    expect(isHashTargetHiddenByFilter(visible)).toBe(false)
    history.replaceState(null, '', '/#studio-k-1111111')
    setHashAnchorState('#studio-k-1111111', 'resolved')
    vi.spyOn(visible, 'getBoundingClientRect').mockReturnValue({ top: -1, bottom: 200 } as DOMRect)
    expect(clearHashIfTargetOffscreen()).toBe(false)
    vi.spyOn(visible, 'getBoundingClientRect').mockReturnValue({ top: -12, bottom: 200 } as DOMRect)
    expect(clearHashIfTargetOffscreen()).toBe(true)
    expect(window.location.hash).toBe('')
    expect(seen).toEqual(expect.arrayContaining([
      'pending',
      'failed',
      'unknown',
      'resolved',
    ]))
    unsub()
  })

  it('notifies homeNavigationTransaction on silent clearLocationHash', () => {
    history.replaceState(null, '', '/ja/?q=alice#studio-k-8962418')
    const commits: Array<{ reason: string, hash: string, previousHash: string }> = []
    const unsub = getHomeNavigationTransaction().subscribe(e => commits.push({ reason: e.reason, hash: e.location.hash, previousHash: e.previousLocation.hash }))
    clearLocationHash(window)
    expect(window.location.hash).toBe('')
    expect(commits).toEqual([
      { reason: 'hash-only', hash: '', previousHash: '#studio-k-8962418' },
    ])
    unsub()
  })

  it('clears data-home-cv-bypass after settle + scroll idle (even after hash reset) or bounded no-scroll fallback', () => {
    vi.useFakeTimers()
    try {
      document.body.innerHTML = '<article id="studio-k-8962418" data-commission-entry="true"></article>'
      const target = document.getElementById('studio-k-8962418')!
      history.replaceState(null, '', '/#studio-k-8962418')
      setHashAnchorState('#studio-k-8962418', 'resolved')
      bypassHomeContentVisibility(document)

      // Pre-settle scroll does not clear bypass.
      vi.advanceTimersByTime(100)
      window.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(200)
      expect(document.documentElement.dataset.homeCvBypass).toBe('true')

      // Post-settle offscreen hash clear + scroll idle clears bypass cleanly.
      vi.advanceTimersByTime(100)
      vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: -120, bottom: 80 } as DOMRect)
      expect(clearHashIfTargetOffscreen(window, document)).toBe(true)
      window.dispatchEvent(new WheelEvent('wheel'))
      vi.advanceTimersByTime(200)
      expect(document.documentElement.dataset.homeCvBypass).toBeUndefined()

      // Bounded no-scroll fallback clears bypass after 350 + 2500ms.
      bypassHomeContentVisibility(document)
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

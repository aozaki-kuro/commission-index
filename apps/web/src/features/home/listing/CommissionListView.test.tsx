// @vitest-environment jsdom
import type { WebLocale } from '@config/locales'
import type { HomeUiState } from '@features/home/store/homeUiStoreCore'
import type { HomeDisplayCatalog, ListingViewMode } from './listingContracts'
import type { CommissionListHydrationHandle, MountCommissionListHydrationOptions } from './mountCommissionListHydration'
import {
  ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_COLLAPSED_EVENT,
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { promoteLockedCommissionDom } from '@features/home/commission/commissionImageKey'
import { mountImageFadeIn } from '@features/home/commission/imageFadeIn'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { createHomeUiStore } from '@features/home/store/homeUiStoreCore'
import { createTestCatalog, TEST_CATALOG_VERSION } from '@features/home/testUtils'
import { clearLocationHash } from '@lib/navigation/hashAnchor'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { act, createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommissionListView } from './CommissionListView'
import { UNPUBLISHED_INTEREST_STORAGE_PREFIX } from './interestStore'
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_ROOT_ID,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  HOME_PENDING_INTEREST_MEMORY_KEY,
} from './listingContracts'
import {
  getActiveCatalogPublicIds,
  mountCommissionListHydration,
  retryCommissionListHydration,
} from './mountCommissionListHydration'
import { renderCommissionListServer, renderOpeningLeadPlateServer } from './renderCommissionListServer'

const ID_1 = '11111111-1111-4111-8111-111111111111'
const ID_2 = '22222222-2222-4222-8222-222222222222'
const ID_3 = '33333333-3333-4333-8333-333333333333'
const ID_4 = '44444444-4444-4444-8444-444444444444'

function mountSsrContainer({
  catalog,
  locale = 'en',
  viewMode = 'character',
  archivedVisible = false,
  hasExternalOpeningPlate = false,
}: {
  catalog: HomeDisplayCatalog
  locale?: WebLocale
  viewMode?: ListingViewMode
  archivedVisible?: boolean
  hasExternalOpeningPlate?: boolean
}): HTMLDivElement {
  const container = document.createElement('div')
  container.id = COMMISSION_LIST_ROOT_ID
  container.dataset.catalogVersion = catalog.catalogVersion
  container.dataset.catalogSchemaVersion = String(catalog.schemaVersion)
  container.dataset.initialLocale = locale
  container.dataset.initialViewMode = viewMode
  container.innerHTML = renderCommissionListServer({
    catalog,
    locale,
    viewMode,
    archivedVisible,
    hasExternalOpeningPlate,
  })
  document.body.appendChild(container)
  return container
}

function mountOpeningPlateContainer(catalog: HomeDisplayCatalog, leadId: string): HTMLDivElement {
  const openingEl = document.createElement('div')
  openingEl.id = 'opening-plate'
  openingEl.dataset.openingLeadPublicId = leadId
  openingEl.innerHTML = renderOpeningLeadPlateServer({ catalog, locale: 'en', viewMode: 'character' })
  document.body.appendChild(openingEl)
  return openingEl
}

async function hydrateInAct(
  options: MountCommissionListHydrationOptions,
): Promise<CommissionListHydrationHandle> {
  let result!: CommissionListHydrationHandle
  await act(async () => {
    result = await mountCommissionListHydration(options)
  })
  return result
}

function createCatalogFetchMock(payload: unknown, status = 200) {
  return vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  })) as unknown as typeof fetch
}

describe('commissionListView SSR & zero-mismatch hydration', () => {
  const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage')
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    document.body.innerHTML = ''
    delete document.documentElement.dataset.imageFade
    delete document.documentElement.dataset.ageConfirmed
    delete document.documentElement.dataset.leadSlot
    delete document.documentElement.dataset.archivedPendingIntent
    window.history.replaceState(null, '', '/')
    window.localStorage.clear()
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    if (originalLocalStorageDescriptor)
      Object.defineProperty(window, 'localStorage', originalLocalStorageDescriptor)
    delete (window as unknown as Record<string, unknown>)[HOME_PENDING_INTEREST_MEMORY_KEY]
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  function expectZeroWarnings(onRecoverableError?: ReturnType<typeof vi.fn>) {
    if (onRecoverableError)
      expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()
  }

  it('strips React 19 auto-emitted <link rel="preload" as="image"> tags while preserving locked SSR image priority attributes', () => {
    const catalog = createTestCatalog()

    const rawReactHtml = renderToString(
      createElement(CommissionListView, {
        catalog,
        initialLocale: 'en',
        initialViewMode: 'character',
        initialAgeConfirmed: true,
        store: createHomeUiStore({
          locale: 'en',
          viewMode: 'character',
          archivedVisible: false,
          ageGateOpen: false,
        }),
        win: null,
      }),
    )
    expect(rawReactHtml).toMatch(/<link\b[^>]+rel="preload"[^>]+as="image"/i)

    for (const viewMode of ['character', 'timeline'] as const) {
      const ssrHtml = renderCommissionListServer({ catalog, locale: 'en', viewMode })
      expect(ssrHtml).not.toContain('<link ')

      const wrapper = document.createElement('div')
      wrapper.innerHTML = ssrHtml
      const imgs = [
        ...wrapper.querySelectorAll('img'),
      ]
      for (const img of imgs) {
        expect(img.getAttribute('src')).toBeNull()
        expect(img.getAttribute('srcset')).toBeNull()
        expect(img.dataset.imgK).toBeTruthy()
      }
      const high = imgs.filter(img => img.getAttribute('fetchpriority') === 'high')
      expect(high).toHaveLength(1)
      expect(high[0]!.getAttribute('loading')).toBe('eager')
      expect(high[0]!.getAttribute('decoding')).toBe('sync')
      expect(high[0]!.closest('[data-commission-image]')?.hasAttribute('data-loaded')).toBe(false)

      const eagerOnly = imgs.filter(img => img.getAttribute('loading') === 'eager' && img.getAttribute('fetchpriority') !== 'high')
      expect(eagerOnly).toHaveLength(1)
      expect(eagerOnly[0]!.getAttribute('fetchpriority')).toBe('low')
      expect(eagerOnly[0]!.getAttribute('decoding')).toBe('async')
    }
  })

  it.each<[WebLocale, ListingViewMode]>([
    ['en', 'character'],
    ['zh-tw', 'timeline'],
    ['ja', 'character'],
  ])('hydrates %s / %s with zero warnings, unique DOM IDs, SVG chevrons, zero middle dots, and localized contracts', async (locale, viewMode) => {
    const catalog = createTestCatalog()
    const messages = getHomeLocaleMessages(locale)
    const container = mountSsrContainer({ catalog, locale, viewMode })
    const onRecoverableError = vi.fn()
    const fetchMock = createCatalogFetchMock(catalog)

    expect(container.querySelectorAll('[data-commission-view-panel]')).toHaveLength(1)
    expect(container.querySelector(`[data-commission-view-panel="${viewMode}"]`)).not.toBeNull()
    const ids = [
      ...container.querySelectorAll('[id]'),
    ].map(el => el.id)
    expect(new Set(ids).size).toBe(ids.length)

    const handle = await hydrateInAct({
      container,
      store: createHomeUiStore(),
      fetchImpl: fetchMock,
      onRecoverableError,
    })
    expect(handle.hydrated).toBe(true)
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('true')
    expect(fetchMock).toHaveBeenCalledWith(
      `/catalog/home-display-catalog.${TEST_CATALOG_VERSION}.json`,
      expect.objectContaining({ credentials: 'same-origin' }),
    )
    expectZeroWarnings(onRecoverableError)

    if (viewMode === 'character') {
      expect(container.querySelector('#upcoming p')?.textContent).toBe(messages.listing.toBeAnnounced)
      expect(container.querySelector('#alice-3333333 [data-commission-image="true"]')?.textContent).toBe(messages.listing.sourceImageNotFound)
      expect(container.querySelector('[data-archived-sections-container="true"]')?.classList.contains('hidden')).toBe(true)
      expect(container.querySelector<HTMLDetailsElement>('#archived-sec[data-archived-details="true"]')?.open).toBe(false)
      expect(container.querySelector('#alice-20250501')?.classList.contains('sr-only')).toBe(true)
      expect(container.querySelector('#alice-20250501')?.getAttribute('aria-hidden')).toBe('true')

      const aliceLinks = [
        ...container.querySelectorAll('#alice-1111111 .label-link'),
      ]
      expect(aliceLinks.map(el => el.textContent)).toEqual([messages.listing.designLink, 'Twitter'])
      expect(aliceLinks.every(el => el.querySelector('svg.label-link-arrow[aria-hidden="true"]') !== null)).toBe(true)
      expect(container.querySelector('.commission-frost-badge')).toBeNull()
      expect(container.textContent).not.toMatch(/[·･↗]/)
    }
    else {
      expect(container.querySelector('#timeline-year-2025')).not.toBeNull()
      expect(container.querySelector('#alice-3333333')).toBeNull()
      expect(container.querySelector('#alice-1111111 .label-char')?.getAttribute('href')).toBe(`/${locale}/#alice`)
    }

    expect(container.querySelector('#alice-2222222 [data-commission-image="true"]')?.getAttribute('data-commission-alt'))
      .toBe(`© 2025 ${messages.listing.anonymousCreator} & Crystallize`)

    await act(async () => handle.dispose())
  })

  it('snapshots pre-loaded images, disposes imageFadeIn, decodes promoted priority images, and reveals cached images on view switch', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog })
    document.documentElement.dataset.ageConfirmed = 'true'
    promoteLockedCommissionDom(container)

    const priorityImg = container.querySelector<HTMLImageElement>('img[fetchpriority="high"]')!
    const secondImg = container.querySelector<HTMLImageElement>('#alice-2222222 img')!
    expect(container.querySelector('#bob-archived-4444444')).toBeNull()
    Object.defineProperty(priorityImg, 'complete', { configurable: true, value: false })
    Object.defineProperty(secondImg, 'complete', { configurable: true, value: true })

    const disposeImageFadeInSpy = vi.fn(mountImageFadeIn({ doc: document }))
    expect(secondImg.parentElement?.hasAttribute('data-loaded')).toBe(true)

    const store = createHomeUiStore()
    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
      disposeImageFadeIn: disposeImageFadeInSpy,
      onRecoverableError,
    })

    expect(handle.hydrated).toBe(true)
    expect(disposeImageFadeInSpy).toHaveBeenCalledTimes(1)
    expectZeroWarnings(onRecoverableError)
    expect(secondImg.parentElement?.hasAttribute('data-loaded')).toBe(true)
    expect(priorityImg.parentElement?.hasAttribute('data-loaded')).toBe(false)

    // Unhydrated promoted priority image marks data-loaded once load + decode finish.
    Object.defineProperty(priorityImg, 'decode', {
      configurable: true,
      value: vi.fn(() => Promise.resolve()),
    })
    await act(async () => {
      priorityImg.dispatchEvent(new Event('load'))
      await Promise.resolve()
    })
    expect(priorityImg.parentElement?.hasAttribute('data-loaded')).toBe(true)

    // Switching to Timeline reveals browser-cached images synchronously via useLayoutEffect.
    const originalCompleteDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
    })
    try {
      await act(async () => store.setViewMode('date'))
      expect(container.querySelector('#bob-archived-4444444 [data-commission-image]')?.hasAttribute('data-loaded')).toBe(true)
    }
    finally {
      if (originalCompleteDesc)
        Object.defineProperty(HTMLImageElement.prototype, 'complete', originalCompleteDesc)
    }

    await act(async () => handle.dispose())
  })

  it('handles pre-hydration archived expand, archived SSR, #hash auto-expand without bounce-open, pre-boot close intent, synthetic toggle, and tail collapse', async () => {
    const catalog = createTestCatalog()
    const onRecoverableError = vi.fn()

    // 1. Pre-hydration pending expand + pre-rendered archivedVisible SSR.
    const c1 = mountSsrContainer({ catalog })
    c1.dataset.archivedPendingExpand = 'true'
    const s1 = createHomeUiStore()
    const h1 = await hydrateInAct({
      container: c1,
      store: s1,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })
    expect(s1.getSnapshot().archivedVisible).toBe(true)
    expect(c1.dataset.archivedPendingExpand).toBeUndefined()
    expect(c1.querySelector('#bob-archived-4444444')).not.toBeNull()
    expectZeroWarnings(onRecoverableError)
    await act(async () => h1.dispose())
    c1.remove()

    const cSsr = mountSsrContainer({ catalog, archivedVisible: true })
    const sSsr = createHomeUiStore()
    const hSsr = await hydrateInAct({
      container: cSsr,
      store: sSsr,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })
    expect(sSsr.getSnapshot().archivedVisible).toBe(true)
    expectZeroWarnings(onRecoverableError)
    await act(async () => hSsr.dispose())
    cSsr.remove()

    // 2. Archived #hash auto-expands, manual collapse stays collapsed & unmounts archived sections.
    window.history.replaceState(null, '', '/#bob-archived-4444444')
    const cHash = mountSsrContainer({ catalog })
    const sHash = createHomeUiStore()
    const hHash = await hydrateInAct({
      container: cHash,
      store: sHash,
      fetchImpl: createCatalogFetchMock(catalog),
    })
    expect(sHash.getSnapshot().archivedVisible).toBe(true)
    expect(cHash.querySelector('#bob-archived-4444444')).not.toBeNull()

    await act(async () => sHash.setArchivedVisible(false))
    expect(sHash.getSnapshot().archivedVisible).toBe(false)
    expect(cHash.querySelector('#bob-archived-4444444')).toBeNull()
    expect(cHash.querySelector('[data-archived-sections-container="true"]')?.children.length).toBe(0)
    await act(async () => hHash.dispose())
    cHash.remove()

    // 3. Pre-boot archived close intent overrides archived #hash.
    const cClosed = mountSsrContainer({ catalog })
    cClosed.dataset.archivedPendingExpand = 'true'
    document.documentElement.dataset.archivedPendingIntent = 'closed'
    const sClosed = createHomeUiStore()
    const hClosed = await hydrateInAct({
      container: cClosed,
      store: sClosed,
      fetchImpl: createCatalogFetchMock(catalog),
    })
    expect(sClosed.getSnapshot().archivedVisible).toBe(false)
    expect(cClosed.querySelector<HTMLDetailsElement>('#archived-sec')?.open).toBe(false)
    expect(document.documentElement.dataset.archivedPendingIntent).toBeUndefined()
    await act(async () => hClosed.dispose())
    cClosed.remove()

    // 4. Synthetic <details toggle> after pre-hydration open reset is ignored; .archived-tail collapses & focuses summary.
    window.history.replaceState(null, '', '/')
    const cToggle = mountSsrContainer({ catalog })
    const details = cToggle.querySelector<HTMLDetailsElement>('#archived-sec')!
    details.open = true
    const sToggle = createHomeUiStore()
    const hToggle = await hydrateInAct({
      container: cToggle,
      store: sToggle,
      fetchImpl: createCatalogFetchMock(catalog),
    })
    await act(async () => {
      details.dispatchEvent(new Event('toggle'))
      await Promise.resolve()
    })
    expect(sToggle.getSnapshot().archivedVisible).toBe(true)
    expect(details.open).toBe(true)
    expect(details.dataset.resettingPreHydration).toBeUndefined()

    const summaryEl = details.querySelector<HTMLElement>('summary')!
    const scrollIntoViewSpy = vi.fn()
    const focusSpy = vi.spyOn(summaryEl, 'focus')
    details.scrollIntoView = scrollIntoViewSpy

    await act(async () => cToggle.querySelector<HTMLButtonElement>('[data-collapse-archived-tail="true"]')?.click())
    expect(sToggle.getSnapshot().archivedVisible).toBe(false)
    expect(cToggle.querySelector('#bob-archived-4444444')).toBeNull()
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' })
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true })
    await act(async () => hToggle.dispose())
  })

  it('enforces catalogVersion & same-version DOM consistency before hydrateRoot and recovers on retry', async () => {
    const catalog = createTestCatalog(TEST_CATALOG_VERSION)
    const container = mountSsrContainer({ catalog })
    const ssrSnapshot = container.innerHTML
    const store = createHomeUiStore()
    const disposeFade = vi.fn()
    const onRecoverableError = vi.fn()

    const r404 = await mountCommissionListHydration({
      container,
      store,
      fetchImpl: createCatalogFetchMock({ error: 'not found' }, 404),
      disposeImageFadeIn: disposeFade,
      onRecoverableError,
    })
    expect(r404).toMatchObject({ hydrated: false, reason: 'catalog-fetch-failed' })
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
    expect(container.innerHTML).toBe(ssrSnapshot)
    expect(disposeFade).not.toHaveBeenCalled()

    // Version mismatch + same-version DOM inconsistency cases (corrupted, empty projection, self-consistent empty, shifted section).
    const corrupted = structuredClone(catalog) as unknown as Record<string, unknown>
    ;(corrupted.commissions as Array<Record<string, unknown>>)[0]!.links = null

    const emptyProjection: HomeDisplayCatalog = {
      ...catalog,
      projection: {
        ...catalog.projection,
        activeCharacterSections: [],
        archivedCharacterSections: [],
        archivedCharacterCount: 0,
        archivedCommissionCount: 0,
      },
    }

    const selfConsistentEmpty: HomeDisplayCatalog = {
      schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
      catalogVersion: TEST_CATALOG_VERSION,
      openingPlatePublicIds: [],
      openingPlatePublicId: null,
      commissions: [],
      projection: {
        activeCharacterSections: [],
        archivedCharacterSections: [],
        timelineSections: [],
        archivedCharacterCount: 0,
        archivedCommissionCount: 0,
        totalPublicCommissions: 0,
        totalDatedCommissions: 0,
        openingPlateCandidates: [],
        imagePriority: {
          character: { priorityPublicId: null, eagerPublicId: null },
          timeline: { priorityPublicId: null, eagerPublicId: null },
        },
      },
    }

    const shiftedSection: HomeDisplayCatalog = {
      ...catalog,
      commissions: catalog.commissions.map(entry =>
        entry.publicId === ID_3
          ? {
              ...entry,
              characterId: 2,
              characterName: 'Upcoming',
              characterNames: { name: 'Upcoming', nameJa: null, nameZhTw: null },
              characterSectionId: 'upcoming',
            }
          : entry,
      ),
      projection: {
        ...catalog.projection,
        activeCharacterSections: [
          {
            ...catalog.projection.activeCharacterSections[0]!,
            commissionPublicIds: [ID_1, ID_2],
            totalCommissions: 2,
          },
          {
            ...catalog.projection.activeCharacterSections[1]!,
            commissionPublicIds: [ID_3],
            totalCommissions: 1,
          },
        ],
      },
    }

    for (const invalidPayload of [
      createTestCatalog('v2-newer999'),
      corrupted,
      emptyProjection,
      selfConsistentEmpty,
      shiftedSection,
    ]) {
      const result = await mountCommissionListHydration({
        container,
        store,
        fetchImpl: createCatalogFetchMock(invalidPayload, 200),
        disposeImageFadeIn: disposeFade,
        onRecoverableError,
      })
      expect(result).toMatchObject({ hydrated: false, reason: 'catalog-version-mismatch' })
      expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
      expect(store.getSnapshot().listHydrationStatus).toBe('failed')
      expect(container.innerHTML).toBe(ssrSnapshot)
      expect(disposeFade).not.toHaveBeenCalled()
      expect(onRecoverableError).not.toHaveBeenCalled()
      expect(getActiveCatalogPublicIds(container)).toBeNull()
    }

    let retryHandle!: CommissionListHydrationHandle
    await act(async () => {
      retryHandle = await retryCommissionListHydration({
        container,
        fetchImpl: createCatalogFetchMock(catalog, 200),
      })
    })
    expect(retryHandle.hydrated).toBe(true)
    expect(store.getSnapshot().listHydrationStatus).toBe('ready')
    expect(disposeFade).toHaveBeenCalledTimes(1)
    expect(getActiveCatalogPublicIds(container)?.size).toBe(4)

    await act(async () => retryHandle.dispose())
    expect(getActiveCatalogPublicIds(container)).toBeNull()
  })

  it('filters non-destructively, manages hidden #hash notice & clearLocationHash, and adopts pre-hydration active search', async () => {
    resetHomeNavigationTransaction()
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog })
    const store = createHomeUiStore()

    // Navigate to an explicit hash targeting an archived commission before filtering.
    window.history.replaceState(null, '', '/?q=alice#bob-archived-4444444')
    const imgBefore = container.querySelector<HTMLImageElement>('#alice-1111111 img')!
    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })
    expectZeroWarnings(onRecoverableError)

    await act(async () => {
      store.patch({
        searchQuery: 'alice',
        hasActiveSearch: true,
        matchedPublicIds: new Set([ID_1]),
        visibleSectionIds: new Set(['alice']),
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
    })

    expect(container.querySelector<HTMLImageElement>('#alice-1111111 img')).toBe(imgBefore)
    expect(container.querySelector('#alice-1111111')?.classList.contains('hidden')).toBe(false)
    expect(container.querySelector('#alice-2222222')?.classList.contains('hidden')).toBe(true)
    expect(container.querySelector('#upcoming')?.classList.contains('hidden')).toBe(true)
    expect(container.querySelector('#archived-sec')?.classList.contains('hidden')).toBe(true)
    expect(container.dataset.searchActive).toBe('true')

    const notice = container.querySelector('[data-hidden-hash-target-notice="true"]')
    expect(notice?.getAttribute('role')).toBe('status')
    expect(notice?.getAttribute('data-hidden-hash-target-id')).toBe('bob-archived-4444444')

    const scrollIntoViewMock = vi.fn()
    container.querySelector<HTMLElement>('#bob-archived-4444444')!.scrollIntoView = scrollIntoViewMock
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })

    await act(async () => container.querySelector<HTMLButtonElement>('[data-clear-filter-for-hash="true"]')?.click())
    expect(container.querySelector('[data-hidden-hash-target-notice="true"]')).toBeNull()
    expect(store.getSnapshot().archivedVisible).toBe(true)
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('#bob-archived-4444444')
    expect(scrollIntoViewMock).toHaveBeenCalled()

    // Programmatic clearLocationHash dismisses the hidden-hash notice immediately.
    window.history.replaceState(null, '', '/?q=other#alice-1111111')
    await act(async () => {
      store.setSearchProjection({
        matchedPublicIds: new Set([ID_2]),
        visibleSectionIds: new Set(['alice']),
        hasActiveSearch: true,
        hiddenArchivedMatchedCount: 0,
      })
    })
    expect(container.querySelector('[data-hidden-hash-target-notice="true"]')).not.toBeNull()
    await act(async () => clearLocationHash(window))
    expect(container.querySelector('[data-hidden-hash-target-notice="true"]')).toBeNull()
    await act(async () => handle.dispose())
    container.remove()

    // Pre-hydration active search filter already in store hydrates cleanly without mismatch.
    window.history.replaceState(null, '', '/?q=alice')
    const preSearchContainer = mountSsrContainer({ catalog })
    const preSearchStore = createHomeUiStore()
    preSearchStore.patch({
      searchQuery: 'alice',
      hasActiveSearch: true,
      matchedPublicIds: new Set([ID_1]),
      visibleSectionIds: new Set(['alice']),
    } as Partial<HomeUiState>)
    const preSearchHandle = await hydrateInAct({
      container: preSearchContainer,
      store: preSearchStore,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })
    expectZeroWarnings(onRecoverableError)
    expect(preSearchContainer.querySelector('#alice-2222222')?.classList.contains('hidden')).toBe(true)
    await act(async () => preSearchHandle.dispose())
    resetHomeNavigationTransaction()
  })

  it('handles InterestButton pre-hydration memory/DOM adoption, analytics dedupe, and storage-blocked fallback across views', async () => {
    const catalog = createTestCatalog()
    window.localStorage.setItem(`${UNPUBLISHED_INTEREST_STORAGE_PREFIX}${ID_3}`, '1')

    const container = mountSsrContainer({ catalog })
    const btn2 = container.querySelector<HTMLButtonElement>(`[data-commission-interest-key="${ID_2}"]`)!
    const btn3 = container.querySelector<HTMLButtonElement>(`[data-commission-interest-key="${ID_3}"]`)!
    expect(btn2.getAttribute('aria-pressed')).toBe('false')

    // Simulate genuinely new pre-hydration DOM-mutated click on ID_2 + redundant pending flag on pre-voted ID_3.
    const memorySet = new Set<string>([ID_2])
    ;(window as unknown as Record<string, unknown>)[HOME_PENDING_INTEREST_MEMORY_KEY] = memorySet
    window.localStorage.setItem(`${UNPUBLISHED_INTEREST_STORAGE_PREFIX}${ID_2}`, '1')
    btn2.dataset.pendingInterest = 'true'
    btn2.disabled = true
    btn2.setAttribute('aria-pressed', 'true')
    btn2.title = btn2.dataset.commissionInterestRecordedTitle ?? ''
    btn2.querySelector('[data-commission-interest-label]')!.textContent = btn2.dataset.commissionInterestRecordedLabel ?? ''
    btn3.dataset.pendingInterest = 'true'

    const trackSpy = vi.fn()
    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store: createHomeUiStore(),
      fetchImpl: createCatalogFetchMock(catalog),
      trackInterestEvent: trackSpy,
      onRecoverableError,
    })

    expectZeroWarnings(onRecoverableError)
    expect(btn2.disabled).toBe(true)
    expect(btn3.disabled).toBe(true)
    expect(memorySet.size).toBe(0)
    expect(trackSpy).toHaveBeenCalledTimes(1)
    expect(trackSpy).toHaveBeenCalledWith({ commission: ID_2 })
    await act(async () => {
      btn2.click()
      btn3.click()
    })
    expect(trackSpy).toHaveBeenCalledTimes(1)
    await act(async () => handle.dispose())
    container.remove()

    // Storage-blocked fallback retains recorded state in memory across Character -> Timeline switch.
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage blocked', 'SecurityError')
      },
    })
    const blockedContainer = mountSsrContainer({ catalog })
    const blockedStore = createHomeUiStore()
    const blockedTrack = vi.fn()
    const blockedHandle = await hydrateInAct({
      container: blockedContainer,
      store: blockedStore,
      fetchImpl: createCatalogFetchMock(catalog),
      trackInterestEvent: blockedTrack,
    })
    const blockedBtn2 = blockedContainer.querySelector<HTMLButtonElement>(`[data-commission-interest-key="${ID_2}"]`)!
    await act(async () => {
      blockedBtn2.click()
      blockedBtn2.click()
    })
    expect(blockedBtn2.disabled).toBe(true)
    expect(blockedTrack).toHaveBeenCalledTimes(1)

    await act(async () => blockedStore.setViewMode('date'))
    expect(blockedContainer.querySelector<HTMLButtonElement>(`[data-commission-interest-key="${ID_2}"]`)?.disabled).toBe(true)
    await act(async () => blockedHandle.dispose())
  })

  it('switches views/locales in place, bridges archived events, and dispatches COMMISSION_LIST_COMMITTED_EVENT strictly after DOM commits', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog })
    const store = createHomeUiStore()

    // Assert React attaches ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT before data-commission-list-hydrated becomes 'true'.
    let hydratedAttrWhenListenerAttached: string | null = null
    const origAdd = window.addEventListener.bind(window)
    const addSpy = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT && hydratedAttrWhenListenerAttached === null)
        hydratedAttrWhenListenerAttached = container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)
      return origAdd(type, listener, options)
    })

    const committedSnapshots: Array<{ viewMode: string, archivedVisible: boolean, hasActiveSearch: boolean, hasTimeline: boolean, archivedHidden: boolean | null, secondHidden: boolean | null }> = []
    const onCommitted = (event: Event) => {
      const detail = (event as CustomEvent<{ viewMode: string, archivedVisible: boolean, hasActiveSearch: boolean }>).detail
      committedSnapshots.push({
        viewMode: detail.viewMode,
        archivedVisible: detail.archivedVisible,
        hasActiveSearch: detail.hasActiveSearch,
        hasTimeline: container.querySelector('[data-commission-view-panel="timeline"]') !== null,
        archivedHidden: container.querySelector('[data-archived-sections-container="true"]')?.classList.contains('hidden') ?? null,
        secondHidden: container.querySelector('#alice-2222222')?.classList.contains('hidden') ?? null,
      })
    }
    const stateChanges: Array<{ visibility: string, hidden: boolean }> = []
    const onStateChange = (event: Event) => {
      stateChanges.push({
        visibility: (event as CustomEvent<{ visibility: string }>).detail.visibility,
        hidden: container.querySelector('[data-archived-sections-container="true"]')?.classList.contains('hidden') ?? true,
      })
    }
    const collapsedSpy = vi.fn()
    window.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    window.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onStateChange)
    window.addEventListener(ARCHIVED_CHARACTERS_COLLAPSED_EVENT, collapsedSpy)

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })
    addSpy.mockRestore()
    expect(hydratedAttrWhenListenerAttached).not.toBe('true')
    expect(committedSnapshots.at(-1)).toEqual({
      viewMode: 'character',
      archivedVisible: false,
      hasActiveSearch: false,
      hasTimeline: false,
      archivedHidden: true,
      secondHidden: false,
    })

    // Locale switch keeps existing <img> DOM node intact.
    const img2 = container.querySelector<HTMLImageElement>('#alice-2222222 img')!
    await act(async () => store.setLocale('ja', getHomeLocaleMessages('ja')))
    expect(container.querySelector<HTMLImageElement>('#alice-2222222 img')).toBe(img2)
    expect(container.querySelector('#alice-2222222 [data-commission-image]')?.getAttribute('data-commission-alt'))
      .toBe('© 2025 匿名 & Crystallize')

    // Archived expand / collapse bridge & post-commit ordering.
    await act(async () => container.querySelector<HTMLButtonElement>('[data-load-archived-characters="true"]')?.click())
    expect(stateChanges.at(-1)).toEqual({ visibility: 'visible', hidden: false })
    expect(committedSnapshots.at(-1)?.archivedHidden).toBe(false)

    await act(async () => window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT)))
    expect(collapsedSpy).toHaveBeenCalledTimes(1)
    expect(stateChanges.at(-1)).toEqual({ visibility: 'hidden', hidden: true })

    await act(async () => window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT)))
    expect(store.getSnapshot().archivedVisible).toBe(true)

    // Search filter & view switch commit DOM before COMMISSION_LIST_COMMITTED_EVENT fires.
    await act(async () => {
      store.patch({
        searchQuery: 'alice',
        hasActiveSearch: true,
        matchedPublicIds: new Set([ID_1]),
        visibleSectionIds: new Set(['alice']),
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
    })
    expect(committedSnapshots.at(-1)).toMatchObject({ hasActiveSearch: true, secondHidden: true })

    await act(async () => store.setViewMode('date'))
    expect(committedSnapshots.at(-1)).toEqual({
      viewMode: 'timeline',
      archivedVisible: true,
      hasActiveSearch: true,
      hasTimeline: true,
      archivedHidden: null,
      secondHidden: true,
    })

    window.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    window.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onStateChange)
    window.removeEventListener(ARCHIVED_CHARACTERS_COLLAPSED_EVENT, collapsedSpy)
    await act(async () => handle.dispose())
  })

  it('honors AbortSignal, detached container, and per-attempt dispose isolation across mount & retry', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog })
    const ssrHtml = container.innerHTML
    const store = createHomeUiStore()
    const disposeFade = vi.fn()

    // 1. Pre-aborted signal never fetches.
    const preAbort = new AbortController()
    preAbort.abort()
    const neverFetch = vi.fn() as unknown as typeof fetch
    const rPre = await mountCommissionListHydration({
      container,
      store,
      fetchImpl: neverFetch,
      signal: preAbort.signal,
      disposeImageFadeIn: disposeFade,
    })
    expect(rPre).toMatchObject({ hydrated: false, reason: 'aborted' })
    expect(neverFetch).not.toHaveBeenCalled()

    // 2. Mid-fetch abort leaves SSR intact without marking failed.
    const midAbort = new AbortController()
    let resolveMid!: (r: Response) => void
    const midPromise = mountCommissionListHydration({
      container,
      store,
      signal: midAbort.signal,
      disposeImageFadeIn: disposeFade,
      fetchImpl: vi.fn(() => new Promise<Response>((res) => {
        resolveMid = res
      })) as unknown as typeof fetch,
    })
    midAbort.abort()
    resolveMid({
      ok: true,
      status: 200,
      json: async () => catalog,
    } as Response)
    expect(await midPromise).toMatchObject({ hydrated: false, reason: 'aborted' })
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBeNull()

    // 3. Initial 404 -> aborted retry -> clean retry; disposing old handles never clobbers active hydration.
    const firstHandle = await mountCommissionListHydration({
      container,
      store,
      fetchImpl: createCatalogFetchMock({}, 404),
      disposeImageFadeIn: disposeFade,
    })
    const retryAbort = new AbortController()
    let resolveRetry!: (r: Response) => void
    const retryPromise = retryCommissionListHydration({
      container,
      signal: retryAbort.signal,
      fetchImpl: vi.fn(() => new Promise<Response>((res) => {
        resolveRetry = res
      })) as unknown as typeof fetch,
    })
    retryAbort.abort()
    firstHandle.dispose()
    resolveRetry({
      ok: true,
      status: 200,
      json: async () => catalog,
    } as Response)
    const abortedRetry = await retryPromise
    expect(abortedRetry).toMatchObject({ hydrated: false, reason: 'aborted' })
    expect(container.innerHTML).toBe(ssrHtml)

    let cleanRetry!: CommissionListHydrationHandle
    await act(async () => {
      cleanRetry = await retryCommissionListHydration({
        container,
        fetchImpl: createCatalogFetchMock(catalog, 200),
      })
    })
    firstHandle.dispose()
    abortedRetry.dispose()
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('true')
    expect(getActiveCatalogPublicIds(container)?.size).toBe(4)
    await act(async () => cleanRetry.dispose())

    // 4. Detached container during fetch aborts cleanly.
    container.remove()
    const detached = mountSsrContainer({ catalog })
    let resolveDetached!: (r: Response) => void
    const detachedPromise = mountCommissionListHydration({
      container: detached,
      store: createHomeUiStore(),
      fetchImpl: vi.fn(() => new Promise<Response>((res) => {
        resolveDetached = res
      })) as unknown as typeof fetch,
    })
    detached.remove()
    resolveDetached({
      ok: true,
      status: 200,
      json: async () => catalog,
    } as Response)
    expect(await detachedPromise).toMatchObject({ hydrated: false, reason: 'aborted' })
  })

  it('hydrates #opening-plate alongside full non-deduplicated gallery with zero duplicate IDs, search hide/restore, and multi-slot active-only unlock', async () => {
    const catalog = createTestCatalog()
    const leadId = catalog.projection.imagePriority.character.priorityPublicId!

    const openingEl = mountOpeningPlateContainer(catalog, leadId)
    const container = mountSsrContainer({ catalog, hasExternalOpeningPlate: true })

    expect(openingEl.querySelectorAll('[id]')).toHaveLength(0)
    expect(openingEl.querySelector('[data-commission-entry="true"]')).toBeNull()
    expect(container.querySelector('#alice-1111111')).not.toBeNull()
    expect(openingEl.querySelector('img')?.getAttribute('fetchpriority')).toBe('high')
    expect(openingEl.querySelector('img')?.getAttribute('sizes')).toBe('(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw')
    expect(container.querySelectorAll('img[fetchpriority="high"]')).toHaveLength(0)
    expect(openingEl.textContent).not.toMatch(/\b(?:Featured|Selected)\b/i)

    document.documentElement.dataset.ageConfirmed = 'true'
    promoteLockedCommissionDom(openingEl)
    promoteLockedCommissionDom(container)
    openingEl.querySelector('[data-commission-image="true"]')?.setAttribute('data-loaded', '')

    const store = createHomeUiStore({ ageGateOpen: false })
    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      openingPlateContainer: openingEl,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })
    expectZeroWarnings(onRecoverableError)

    const leadImgBeforeSearch = openingEl.querySelector('img')!
    await act(async () => {
      store.patch({
        searchQuery: 'spring',
        hasActiveSearch: true,
        matchedPublicIds: new Set([leadId]),
        visibleSectionIds: new Set(['alice']),
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
    })
    expect(openingEl.hidden).toBe(true)
    expect(openingEl.querySelector('img')).toBe(leadImgBeforeSearch)

    await act(async () => {
      store.patch({
        searchQuery: '',
        hasActiveSearch: false,
        matchedPublicIds: null,
        visibleSectionIds: null,
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
    })
    expect(openingEl.hidden).toBe(false)
    expect(openingEl.querySelector('img')).toBe(leadImgBeforeSearch)
    await act(async () => handle.dispose())
    openingEl.remove()
    container.remove()
    delete document.documentElement.dataset.ageConfirmed

    // Multi-slot 3-candidate pool: default-locked unlock promotes ONLY drawn slot 2 and keeps slot locked across view/locale switches.
    const poolIds = [ID_1, ID_2, ID_4]
    const pooledCatalog: HomeDisplayCatalog = {
      ...catalog,
      openingPlatePublicIds: poolIds,
      openingPlatePublicId: ID_1,
      projection: { ...catalog.projection, openingPlateCandidates: poolIds },
    }
    const pooledOpening = mountOpeningPlateContainer(pooledCatalog, ID_1)
    const pooledContainer = mountSsrContainer({ catalog: pooledCatalog, hasExternalOpeningPlate: true })
    expect(pooledOpening.querySelectorAll('.opening-plate-slot[data-lead-slot]')).toHaveLength(3)
    expect(pooledOpening.querySelectorAll('[id]')).toHaveLength(0)

    document.documentElement.dataset.leadSlot = '2'
    const pooledStore = createHomeUiStore({ ageGateOpen: true })
    const pooledHandle = await hydrateInAct({
      container: pooledContainer,
      openingPlateContainer: pooledOpening,
      store: pooledStore,
      fetchImpl: createCatalogFetchMock(pooledCatalog),
      onRecoverableError,
    })
    expectZeroWarnings(onRecoverableError)
    expect(pooledOpening.dataset.openingLeadPublicId).toBe(ID_4)
    expect([
      ...pooledOpening.querySelectorAll('img'),
    ].every(img => img.getAttribute('src') === null)).toBe(true)

    await act(async () => pooledStore.setAgeGateOpen(false))
    await act(async () => {
      pooledStore.setViewMode('date')
      pooledStore.setLocale('ja', getHomeLocaleMessages('ja'))
    })
    const imgs = [
      ...pooledOpening.querySelectorAll<HTMLImageElement>('img'),
    ]
    expect(imgs[0]!.getAttribute('src')).toBeNull()
    expect(imgs[1]!.getAttribute('src')).toBeNull()
    expect(imgs[2]!.getAttribute('src')).toBe('/_astro/bob-4.webp')
    expect(imgs[2]!.getAttribute('fetchpriority')).toBe('high')
    expect(document.documentElement.dataset.leadSlot).toBe('2')

    await act(async () => pooledHandle.dispose())
  })

  it('formats wall-label dates by view mode, keeps opening plate on YYYY, restores full dates during search, and uses the 3-part flex layout', async () => {
    const catalog = createTestCatalog()
    const openingEl = mountOpeningPlateContainer(catalog, ID_1)
    const container = mountSsrContainer({
      catalog,
      locale: 'en',
      viewMode: 'character',
      hasExternalOpeningPlate: true,
    })

    // SSR Character view: 4-digit year with full-date title, ISO datetime, and 3-part wall-label structure.
    const ssrCard = container.querySelector('#alice-1111111')!
    expect(ssrCard.querySelector('.wall-label > .label-left')).not.toBeNull()
    expect(ssrCard.querySelector('.wall-label > .label-date')).not.toBeNull()
    expect(ssrCard.querySelector('.wall-label > .label-links')).not.toBeNull()
    const ssrDateLink = ssrCard.querySelector<HTMLAnchorElement>('.label-date')!
    expect(ssrDateLink.textContent).toBe('2025')
    expect(ssrDateLink.getAttribute('href')).toBe('#alice-1111111')
    expect(ssrDateLink.getAttribute('title')).toBe('2025/05/01')
    expect(ssrDateLink.getAttribute('aria-label')).toBe('2025/05/01')
    expect(ssrDateLink.querySelector('time')?.getAttribute('datetime')).toBe('2025-05-01')

    // Undated entry omits .label-date without breaking .label-links.
    const undatedCard = container.querySelector('#alice-3333333')!
    expect(undatedCard.querySelector('.label-date')).toBeNull()
    expect(undatedCard.querySelector('.wall-label > .label-links')).not.toBeNull()

    // Opening plate stays on YYYY.
    const openingDateLink = openingEl.querySelector<HTMLAnchorElement>('.label-date')!
    expect(openingDateLink.textContent).toBe('2025')
    expect(openingDateLink.getAttribute('title')).toBe('2025/05/01')

    const store = createHomeUiStore({
      locale: 'en',
      viewMode: 'character',
      ageGateOpen: false,
    })
    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      openingPlateContainer: openingEl,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })
    expectZeroWarnings(onRecoverableError)

    // Trilingual parity: zh-tw and ja keep bare 4-digit YYYY without trailing "年".
    for (const locale of ['zh-tw', 'ja'] as const) {
      await act(async () => store.setLocale(locale, getHomeLocaleMessages(locale)))
      expect(container.querySelector('#alice-1111111 .label-date')?.textContent).toBe('2025')
      expect(openingEl.querySelector('.label-date')?.textContent).toBe('2025')
    }

    // Active search in Character view restores full yyyy/MM/dd without redundant title.
    await act(async () => {
      store.patch({
        searchQuery: '2025-05',
        hasActiveSearch: true,
        matchedPublicIds: new Set([ID_1]),
        visibleSectionIds: new Set(['alice']),
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
    })
    const searchDateLink = container.querySelector<HTMLAnchorElement>('#alice-1111111 .label-date')!
    expect(searchDateLink.textContent).toBe('2025/05/01')
    expect(searchDateLink.getAttribute('title')).toBeNull()
    expect(searchDateLink.getAttribute('aria-label')).toBeNull()
    expect(searchDateLink.querySelector('time')?.getAttribute('datetime')).toBe('2025-05-01')

    // Clearing search and switching to Timeline view shows MM/dd on gallery cards while opening plate stays YYYY.
    await act(async () => {
      store.patch({
        searchQuery: '',
        hasActiveSearch: false,
        matchedPublicIds: null,
        visibleSectionIds: null,
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
      store.setViewMode('date')
    })
    const timelineDateLink = container.querySelector<HTMLAnchorElement>('#alice-1111111 .label-date')!
    expect(timelineDateLink.textContent).toBe('05/01')
    expect(timelineDateLink.getAttribute('title')).toBe('2025/05/01')
    expect(timelineDateLink.getAttribute('aria-label')).toBe('2025/05/01')
    expect(timelineDateLink.querySelector('time')?.getAttribute('datetime')).toBe('2025-05-01')
    expect(openingEl.querySelector('.label-date')?.textContent).toBe('2025')

    // Active search in Timeline view also restores full yyyy/MM/dd.
    await act(async () => {
      store.patch({
        searchQuery: 'spring',
        hasActiveSearch: true,
        matchedPublicIds: new Set([ID_1]),
        visibleSectionIds: new Set(['year-2025']),
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
    })
    const timelineSearchDateLink = container.querySelector<HTMLAnchorElement>('#alice-1111111 .label-date')!
    expect(timelineSearchDateLink.textContent).toBe('2025/05/01')
    expect(timelineSearchDateLink.getAttribute('title')).toBeNull()
    expect(timelineSearchDateLink.getAttribute('aria-label')).toBeNull()

    await act(async () => handle.dispose())
    openingEl.remove()
    container.remove()
  })

  it('renders strictly monolingual character names with lang="en" fallback across h2, OpeningLeadPlate, Timeline cards, and unlocked image alt', async () => {
    const catalog = createTestCatalog()

    // 1. SSR on /ja/: Alice -> アリス, Upcoming -> Upcoming (lang="en"), locked alt stays neutral.
    const jaHtml = renderCommissionListServer({
      catalog,
      locale: 'ja',
      viewMode: 'character',
      archivedVisible: true,
    })
    const jaHost = document.createElement('div')
    jaHost.innerHTML = jaHtml
    expect(jaHost.querySelector('#title-alice')?.textContent).toBe('アリス')
    expect(jaHost.querySelector('#title-alice')?.hasAttribute('lang')).toBe(false)
    expect(jaHost.querySelector('#title-upcoming')?.textContent).toBe('Upcoming')
    expect(jaHost.querySelector('#title-upcoming')?.getAttribute('lang')).toBe('en')
    expect(jaHost.querySelector('#title-bob-archived')?.textContent).toBe('ボブ')
    expect(jaHost.querySelector('#title-bob-archived')?.hasAttribute('lang')).toBe(false)
    expect(jaHost.querySelector('#alice-1111111 img')?.getAttribute('alt')).toBe(getHomeLocaleMessages('ja').warning.lockedPreviewAlt)
    expect(jaHost.querySelector('#alice-1111111 img')?.getAttribute('data-img-a')).toContain('アリス')
    expect(jaHost.querySelector('#alice-1111111 img')?.getAttribute('data-img-a')).not.toContain('Alice')

    // 2. SSR on /zh-tw/ timeline: Alice -> 愛麗絲, Bob Archived (nameZhTw: null) -> English fallback with lang="en" (NEVER `ボブ`!).
    const zhTimelineHtml = renderCommissionListServer({
      catalog,
      locale: 'zh-tw',
      viewMode: 'timeline',
    })
    const zhHost = document.createElement('div')
    zhHost.innerHTML = zhTimelineHtml
    const aliceCharLink = zhHost.querySelector('#alice-1111111 .label-char')
    const bobCharLink = zhHost.querySelector('#bob-archived-4444444 .label-char')
    expect(aliceCharLink?.textContent).toBe('愛麗絲')
    expect(aliceCharLink?.hasAttribute('lang')).toBe(false)
    expect(aliceCharLink?.getAttribute('href')).toBe('/zh-tw/#alice')
    expect(bobCharLink?.textContent).toBe('Bob Archived')
    expect(bobCharLink?.getAttribute('lang')).toBe('en')
    expect(bobCharLink?.getAttribute('href')).toBe('/zh-tw/#bob-archived')
    expect(zhHost.textContent).not.toContain('ボブ')

    // 3. Hydrated in-place locale switch updates h2, OpeningLeadPlate link, and unlocked alt without tearing down <img>.
    document.documentElement.dataset.ageConfirmed = 'true'
    const openingEl = mountOpeningPlateContainer(catalog, ID_1)
    promoteLockedCommissionDom(openingEl)
    const container = mountSsrContainer({
      catalog,
      locale: 'en',
      viewMode: 'character',
      hasExternalOpeningPlate: true,
    })
    promoteLockedCommissionDom(container)
    const store = createHomeUiStore({
      locale: 'en',
      localeMessages: getHomeLocaleMessages('en'),
      viewMode: 'character',
      archivedVisible: false,
      ageGateOpen: false,
    })
    const handle = await hydrateInAct({
      container,
      openingPlateContainer: openingEl,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    const leadImgBefore = openingEl.querySelector('img')
    expect(openingEl.querySelector('.label-char')?.textContent).toBe('Alice')
    expect(container.querySelector('#title-alice')?.textContent).toBe('Alice')

    await act(async () => store.setLocale('ja', getHomeLocaleMessages('ja')))
    expect(openingEl.querySelector('img')).toBe(leadImgBefore)
    expect(openingEl.querySelector('.label-char')?.textContent).toBe('アリス')
    expect(openingEl.querySelector('img')?.getAttribute('alt')).toContain('アリス')
    expect(openingEl.querySelector('img')?.getAttribute('alt')).not.toContain('Alice')
    expect(container.querySelector('#title-alice')?.textContent).toBe('アリス')
    expect(container.querySelector('#title-upcoming')?.getAttribute('lang')).toBe('en')

    await act(async () => handle.dispose())
    openingEl.remove()
    container.remove()
  })
})

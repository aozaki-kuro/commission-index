// @vitest-environment jsdom
import type { WebLocale } from '@config/locales'
import type { HomeUiState } from '@features/home/store/homeUiStoreCore'
import type { CommissionDisplayModel, HomeDisplayCatalog, ListingViewMode } from './listingContracts'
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

const CATALOG_VERSION = 'v1-abc12345'

function createTestCatalog(catalogVersion = CATALOG_VERSION): HomeDisplayCatalog {
  const commissions: CommissionDisplayModel[] = [
    {
      publicId: '11111111-1111-4111-8111-111111111111',
      characterName: 'Alice',
      characterStatus: 'active',
      characterSectionId: 'alice',
      elementId: 'alice-1111111',
      searchKey: 'alice::11111111-1111-4111-8111-111111111111',
      legacyDateAnchorId: 'alice-20250501',
      commissionDate: '2025-05-01',
      yearKey: '2025',
      creatorName: 'Artist One',
      partNumber: 1,
      description: 'Spring sketch',
      links: {
        mainLinks: [
          { type: 'Twitter', url: 'https://x.com/artist1/status/1' },
        ],
        designLink: 'https://example.com/design-1',
        hasPublishedLinks: true,
      },
      image: {
        src: '/_astro/alice-1.webp',
        srcSet: '/_astro/alice-1-768.webp 768w, /_astro/alice-1-1280.webp 1280w',
        sizes: '(max-width: 768px) 92vw, 640px',
        width: 1280,
        height: 525,
      },
    },
    {
      publicId: '22222222-2222-4222-8222-222222222222',
      characterName: 'Alice',
      characterStatus: 'active',
      characterSectionId: 'alice',
      elementId: 'alice-2222222',
      searchKey: 'alice::22222222-2222-4222-8222-222222222222',
      // Same-day dedup: second entry on 2025-05-01 has null legacyDateAnchorId.
      legacyDateAnchorId: null,
      commissionDate: '2025-05-01',
      yearKey: '2025',
      creatorName: '',
      partNumber: 2,
      description: '',
      links: {
        mainLinks: [],
        designLink: null,
        hasPublishedLinks: false,
      },
      image: {
        src: '/_astro/alice-2.webp',
        srcSet: '/_astro/alice-2-768.webp 768w, /_astro/alice-2-1280.webp 1280w',
        sizes: '(max-width: 768px) 92vw, 640px',
        width: 1280,
        height: 525,
      },
    },
    {
      publicId: '33333333-3333-4333-8333-333333333333',
      characterName: 'Alice',
      characterStatus: 'active',
      characterSectionId: 'alice',
      elementId: 'alice-3333333',
      searchKey: 'alice::33333333-3333-4333-8333-333333333333',
      legacyDateAnchorId: null,
      commissionDate: null,
      yearKey: null,
      creatorName: 'Artist Missing Img',
      partNumber: null,
      description: 'Undated draft',
      links: {
        mainLinks: [],
        designLink: null,
        hasPublishedLinks: false,
      },
      image: null,
    },
    {
      publicId: '44444444-4444-4444-8444-444444444444',
      characterName: 'Bob Archived',
      characterStatus: 'archived',
      characterSectionId: 'bob-archived',
      elementId: 'bob-archived-4444444',
      searchKey: 'bob-archived::44444444-4444-4444-8444-444444444444',
      legacyDateAnchorId: 'bob-archived-20240115',
      commissionDate: '2024-01-15',
      yearKey: '2024',
      creatorName: 'Artist Two',
      partNumber: null,
      description: 'Winter piece',
      links: {
        mainLinks: [
          { type: 'Pixiv', url: 'https://www.pixiv.net/artworks/42' },
        ],
        designLink: null,
        hasPublishedLinks: true,
      },
      image: {
        src: '/_astro/bob-4.webp',
        srcSet: '/_astro/bob-4-768.webp 768w, /_astro/bob-4-1280.webp 1280w',
        sizes: '(max-width: 768px) 92vw, 640px',
        width: 1280,
        height: 525,
      },
    },
  ]

  return {
    schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
    catalogVersion,
    openingPlatePublicIds: [],
    openingPlatePublicId: null,
    commissions,
    projection: {
      activeCharacterSections: [
        {
          kind: 'character',
          sectionId: 'alice',
          titleId: 'title-alice',
          sectionHash: '#alice',
          titleHash: '#title-alice',
          displayName: 'Alice',
          status: 'active',
          commissionPublicIds: [
            '11111111-1111-4111-8111-111111111111',
            '22222222-2222-4222-8222-222222222222',
            '33333333-3333-4333-8333-333333333333',
          ],
          totalCommissions: 3,
        },
        {
          kind: 'character',
          sectionId: 'upcoming',
          titleId: 'title-upcoming',
          sectionHash: '#upcoming',
          titleHash: '#title-upcoming',
          displayName: 'Upcoming',
          status: 'active',
          commissionPublicIds: [],
          totalCommissions: 0,
        },
      ],
      archivedCharacterSections: [
        {
          kind: 'character',
          sectionId: 'bob-archived',
          titleId: 'title-bob-archived',
          sectionHash: '#bob-archived',
          titleHash: '#title-bob-archived',
          displayName: 'Bob Archived',
          status: 'archived',
          commissionPublicIds: ['44444444-4444-4444-8444-444444444444'],
          totalCommissions: 1,
        },
      ],
      timelineSections: [
        {
          kind: 'timeline',
          sectionId: 'timeline-year-2025',
          titleId: 'title-timeline-year-2025',
          sectionHash: '#timeline-year-2025',
          titleHash: '#title-timeline-year-2025',
          displayName: '2025',
          yearKey: '2025',
          commissionPublicIds: [
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',
          ],
          totalCommissions: 2,
        },
        {
          kind: 'timeline',
          sectionId: 'timeline-year-2024',
          titleId: 'title-timeline-year-2024',
          sectionHash: '#timeline-year-2024',
          titleHash: '#title-timeline-year-2024',
          displayName: '2024',
          yearKey: '2024',
          commissionPublicIds: ['44444444-4444-4444-8444-444444444444'],
          totalCommissions: 1,
        },
      ],
      archivedCharacterCount: 1,
      archivedCommissionCount: 1,
      totalPublicCommissions: 4,
      totalDatedCommissions: 3,
      openingPlateCandidates: ['11111111-1111-4111-8111-111111111111'],
      imagePriority: {
        character: {
          priorityPublicId: '11111111-1111-4111-8111-111111111111',
          eagerPublicId: '22222222-2222-4222-8222-222222222222',
        },
        timeline: {
          priorityPublicId: '22222222-2222-4222-8222-222222222222',
          eagerPublicId: '11111111-1111-4111-8111-111111111111',
        },
      },
    },
  }
}

function mountSsrContainer({
  catalog,
  locale,
  viewMode,
  archivedVisible = false,
}: {
  catalog: HomeDisplayCatalog
  locale: WebLocale
  viewMode: ListingViewMode
  archivedVisible?: boolean
}): HTMLDivElement {
  const html = renderCommissionListServer({
    catalog,
    locale,
    viewMode,
    archivedVisible,
  })

  const container = document.createElement('div')
  container.id = COMMISSION_LIST_ROOT_ID
  container.dataset.catalogVersion = catalog.catalogVersion
  container.dataset.catalogSchemaVersion = String(catalog.schemaVersion)
  container.dataset.initialLocale = locale
  container.dataset.initialViewMode = viewMode
  container.innerHTML = html
  document.body.appendChild(container)
  return container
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
    window.history.replaceState(null, '', '/')
    window.localStorage.clear()
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(window, 'localStorage', originalLocalStorageDescriptor)
    }
    delete (window as unknown as Record<string, unknown>)[HOME_PENDING_INTEREST_MEMORY_KEY]
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('strips React 19 auto-emitted <link rel="preload" as="image"> tags while preserving exact image priority attributes', () => {
    const catalog = createTestCatalog()

    // Confirm real React 19 renderToString emits image preload links when ageConfirmed=true before stripping.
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

    // Verify our SSR wrapper renders default-locked plates (no raw src/srcset, no <link preload>)
    // while preserving exact priority/loading/decoding attributes and encoded deferred keys.
    for (const viewMode of ['character', 'timeline'] as const) {
      const ssrHtml = renderCommissionListServer({
        catalog,
        locale: 'en',
        viewMode,
      })

      expect(ssrHtml).not.toMatch(/<link\b[^>]+rel="preload"/i)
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
      const highPriorityImgs = imgs.filter(img => img.getAttribute('fetchpriority') === 'high')
      expect(highPriorityImgs).toHaveLength(1)
      expect(highPriorityImgs[0].getAttribute('loading')).toBe('eager')
      expect(highPriorityImgs[0].getAttribute('decoding')).toBe('async')
      expect(highPriorityImgs[0].closest('[data-commission-image]')?.hasAttribute('data-loaded')).toBe(false)

      const eagerOnlyImgs = imgs.filter(
        img => img.getAttribute('loading') === 'eager' && img.getAttribute('fetchpriority') !== 'high',
      )
      expect(eagerOnlyImgs).toHaveLength(1)
      expect(eagerOnlyImgs[0].getAttribute('fetchpriority')).toBe('low')
      expect(eagerOnlyImgs[0].getAttribute('decoding')).toBe('async')
      expect(eagerOnlyImgs[0].closest('[data-commission-image]')?.hasAttribute('data-loaded')).toBe(false)
    }
  })

  it.each<[WebLocale, ListingViewMode]>([
    ['en', 'character'],
    ['en', 'timeline'],
    ['zh-tw', 'character'],
    ['zh-tw', 'timeline'],
    ['ja', 'character'],
    ['ja', 'timeline'],
  ])('hydrates %s / %s with ZERO console errors, warnings, or onRecoverableError and globally unique DOM IDs', async (locale, viewMode) => {
    const catalog = createTestCatalog()
    const messages = getHomeLocaleMessages(locale)
    const container = mountSsrContainer({ catalog, locale, viewMode })
    const store = createHomeUiStore()
    const onRecoverableError = vi.fn()
    const fetchMock = createCatalogFetchMock(catalog)

    // Verify single panel and globally unique IDs in SSR HTML before hydration.
    expect(container.querySelectorAll('[data-commission-view-panel]')).toHaveLength(1)
    expect(container.querySelector(`[data-commission-view-panel="${viewMode}"]`)).not.toBeNull()
    const ids = [
      ...container.querySelectorAll('[id]'),
    ].map(el => el.id)
    expect(new Set(ids).size).toBe(ids.length)

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: fetchMock,
      onRecoverableError,
    })

    expect(handle.hydrated).toBe(true)
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('true')
    expect(fetchMock).toHaveBeenCalledWith(
      `/catalog/home-display-catalog.${CATALOG_VERSION}.json`,
      expect.objectContaining({ credentials: 'same-origin' }),
    )
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()

    // Verify localized labels & DOM contracts.
    if (viewMode === 'character') {
      expect(container.querySelector('#upcoming p')?.textContent)
        .toBe(messages.listing.toBeAnnounced)
      expect(container.querySelector('#alice-3333333 [data-commission-image="true"]')?.textContent)
        .toBe(messages.listing.sourceImageNotFound)
      expect(container.querySelector('[data-archived-sections-container="true"]')?.classList.contains('hidden'))
        .toBe(true)
      expect(container.querySelector<HTMLDetailsElement>('#archived-sec[data-archived-details="true"]')?.open)
        .toBe(false)
      expect(container.querySelector('#archived-sec[data-archived-details="true"]')?.classList.contains('hidden'))
        .toBe(false)
      expect(container.querySelector('#alice-20250501')?.classList.contains('sr-only')).toBe(true)
      expect(container.querySelector('#alice-20250501')?.getAttribute('aria-hidden')).toBe('true')
      // Afterlight wall labels expose ALL links directly with a decorative inline SVG chevron (never `↗` or text `>`), zero middle dots, and zero `18+` badges on veils.
      const aliceLinkEls = [
        ...container.querySelectorAll('#alice-1111111 .label-link'),
      ]
      expect(aliceLinkEls.map(el => el.textContent)).toEqual([
        messages.listing.designLink,
        'Twitter',
      ])
      expect(aliceLinkEls.every(el => el.querySelector('svg.label-link-arrow[aria-hidden="true"]') !== null))
        .toBe(true)
      expect(container.querySelector('.commission-frost-badge')).toBeNull()
      expect(container.textContent).not.toMatch(/[·･]/)
    }
    else {
      expect(container.querySelector('#timeline-year-2025')).not.toBeNull()
      expect(container.querySelector('#title-timeline-year-2025')).not.toBeNull()
      // Undated entry excluded from timeline.
      expect(container.querySelector('#alice-3333333')).toBeNull()
      // Timeline `.label-char` links route back to the localized Character view + `#<sectionId>`.
      const expectedPrefix = locale === 'en'
        ? '/'
        : `/${locale}/`
      expect(container.querySelector('#alice-1111111 .label-char')?.getAttribute('href'))
        .toBe(`${expectedPrefix}#alice`)
    }

    // Verify ImageCopyrightNotice `data-commission-alt` contract.
    const anonWrapper = container.querySelector('#alice-2222222 [data-commission-image="true"]')
    expect(anonWrapper?.getAttribute('data-commission-alt'))
      .toBe(`© 2025 ${messages.listing.anonymousCreator} & Crystallize`)

    await act(async () => {
      handle?.dispose()
    })
  })

  it('snapshots pre-loaded images from imageFadeIn and disposes vanilla listener on takeover with zero hydration mismatch', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })

    // Simulate pre-paint age-confirmed promotion before imageFadeIn and hydration run.
    document.documentElement.dataset.ageConfirmed = 'true'
    promoteLockedCommissionDom(container)
    container.querySelector('img[fetchpriority="high"]')?.parentElement?.setAttribute('data-loaded', '')

    // Simulate non-priority image #2 already complete when mountImageFadeIn runs before hydration.
    // Archived sections are lazy-mounted on expand and omitted from initial collapsed SSR HTML.
    const secondImg = container.querySelector<HTMLImageElement>('#alice-2222222 img')!
    expect(container.querySelector('#bob-archived-4444444')).toBeNull()
    Object.defineProperty(secondImg, 'complete', { configurable: true, value: true })

    const rawDisposeImageFadeIn = mountImageFadeIn({ doc: document })
    const disposeImageFadeInSpy = vi.fn(rawDisposeImageFadeIn)

    expect(secondImg.parentElement?.hasAttribute('data-loaded')).toBe(true)

    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store: createHomeUiStore(),
      fetchImpl: createCatalogFetchMock(catalog),
      disposeImageFadeIn: disposeImageFadeInSpy,
      onRecoverableError,
    })

    expect(handle.hydrated).toBe(true)
    expect(disposeImageFadeInSpy).toHaveBeenCalledTimes(1)
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()
    expect(container.querySelector('#alice-2222222 [data-commission-image]')?.hasAttribute('data-loaded')).toBe(true)

    delete document.documentElement.dataset.ageConfirmed
    await act(async () => {
      handle?.dispose()
    })
  })

  it('hydrates with zero mismatch when age confirmation promoted an unhydrated priority image that has not finished loading yet', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })

    // Simulate unlocking via ageGateMount (promoteLockedCommissionDom without pre-setting data-loaded)
    // followed immediately by React hydration before the hero image finishes downloading.
    document.documentElement.dataset.ageConfirmed = 'true'
    promoteLockedCommissionDom(container)
    const priorityImg = container.querySelector<HTMLImageElement>('img[fetchpriority="high"]')!
    Object.defineProperty(priorityImg, 'complete', { configurable: true, value: false })

    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store: createHomeUiStore(),
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })

    expect(handle.hydrated).toBe(true)
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()
    expect(priorityImg.parentElement?.hasAttribute('data-loaded')).toBe(false)

    // Once the promoted priority image finishes loading post-hydration, React marks data-loaded cleanly.
    Object.defineProperty(priorityImg, 'decode', {
      configurable: true,
      value: vi.fn(() => Promise.resolve()),
    })
    await act(async () => {
      priorityImg.dispatchEvent(new Event('load'))
      await Promise.resolve()
    })
    expect(priorityImg.parentElement?.hasAttribute('data-loaded')).toBe(true)

    delete document.documentElement.dataset.ageConfirmed
    await act(async () => {
      handle?.dispose()
    })
  })

  it('hydrates pre-hydration pending archived expand (and pre-rendered archived SSR) with zero hydration mismatch', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })

    // Lazy SSR omits archived sections; pre-hydration click/restore queues expand on the outer root.
    expect(container.querySelector('#bob-archived-4444444')).toBeNull()
    container.dataset.archivedPendingExpand = 'true'

    const panel = container.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!
    const store = createHomeUiStore()
    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })

    expect(handle.hydrated).toBe(true)
    expect(store.getSnapshot().archivedVisible).toBe(true)
    expect(panel.dataset.archivedVisibility).toBe('visible')
    expect(container.dataset.archivedPendingExpand).toBeUndefined()
    expect(container.querySelector('#bob-archived-4444444')).not.toBeNull()
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()

    await act(async () => {
      handle?.dispose()
    })

    // Also verify SSR rendered with archivedVisible: true still hydrates cleanly.
    const expandedContainer = mountSsrContainer({
      catalog,
      locale: 'en',
      viewMode: 'character',
      archivedVisible: true,
    })
    expect(expandedContainer.querySelector('#bob-archived-4444444')).not.toBeNull()
    const expandedStore = createHomeUiStore()
    const expandedHandle = await hydrateInAct({
      container: expandedContainer,
      store: expandedStore,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })
    expect(expandedHandle.hydrated).toBe(true)
    expect(expandedStore.getSnapshot().archivedVisible).toBe(true)
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()

    await act(async () => {
      expandedHandle?.dispose()
    })
  })

  it('auto-expands lazy archived sections for an archived #hash on hydration without re-opening after manual collapse', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()
    window.history.replaceState(null, '', '/#bob-archived-4444444')

    expect(container.querySelector('#bob-archived-4444444')).toBeNull()

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    expect(handle.hydrated).toBe(true)
    expect(store.getSnapshot().archivedVisible).toBe(true)
    expect(container.querySelector('#bob-archived-4444444')).not.toBeNull()

    // Manually collapsing archived while the same hash remains must stay collapsed (no bounce-open).
    await act(async () => {
      store.setArchivedVisible(false)
    })
    expect(store.getSnapshot().archivedVisible).toBe(false)
    expect(container.querySelector('[data-archived-sections-container="true"]')?.classList.contains('hidden')).toBe(true)
    // Archived sections unmount cleanly on collapse while the catalog stays cached in memory.
    expect(container.querySelector('#bob-archived-4444444')).toBeNull()
    expect(container.querySelector('[data-archived-sections-container="true"]')?.children.length).toBe(0)

    await act(async () => {
      handle?.dispose()
    })
  })

  it('enforces exact catalogVersion & schemaVersion lock and leaves SSR HTML untouched on 404/offline/version mismatch', async () => {
    const catalog = createTestCatalog(CATALOG_VERSION)

    // Case 1: 404 fetch failure
    const container404 = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const ssrSnapshot404 = container404.innerHTML
    const disposeFade404 = vi.fn()
    const result404 = await mountCommissionListHydration({
      container: container404,
      store: createHomeUiStore(),
      fetchImpl: createCatalogFetchMock({ error: 'not found' }, 404),
      disposeImageFadeIn: disposeFade404,
    })

    expect(result404.hydrated).toBe(false)
    expect(result404.reason).toBe('catalog-fetch-failed')
    expect(container404.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
    expect(container404.innerHTML).toBe(ssrSnapshot404)
    expect(disposeFade404).not.toHaveBeenCalled()

    // Case 2: v2 catalog returned for v1 HTML (MUST NEVER hydrate mixed versions)
    container404.remove()
    const containerMismatch = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const ssrSnapshotMismatch = containerMismatch.innerHTML
    const disposeFadeMismatch = vi.fn()
    const v2Catalog = createTestCatalog('v2-newer999')
    const resultMismatch = await mountCommissionListHydration({
      container: containerMismatch,
      store: createHomeUiStore(),
      fetchImpl: createCatalogFetchMock(v2Catalog, 200),
      disposeImageFadeIn: disposeFadeMismatch,
    })

    expect(resultMismatch.hydrated).toBe(false)
    expect(resultMismatch.reason).toBe('catalog-version-mismatch')
    expect(containerMismatch.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
    expect(containerMismatch.innerHTML).toBe(ssrSnapshotMismatch)
    expect(disposeFadeMismatch).not.toHaveBeenCalled()
  })

  it('filters non-destructively (never unmounting <img> nodes) and shows/clears the hidden #hash target notice', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    // Navigate to an explicit hash targeting an archived commission before filtering.
    window.history.replaceState(null, '', '/?q=alice#bob-archived-4444444')

    const imgBefore = container.querySelector<HTMLImageElement>('#alice-1111111 img')!
    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    // Apply search filter matching only alice-1111111 (hiding bob-archived-4444444).
    await act(async () => {
      store.patch({
        searchQuery: 'alice',
        hasActiveSearch: true,
        matchedPublicIds: new Set(['11111111-1111-4111-8111-111111111111']),
        visibleSectionIds: new Set(['alice']),
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
    })

    // Non-destructive filtering: same <img> node instance remains mounted.
    expect(container.querySelector<HTMLImageElement>('#alice-1111111 img')).toBe(imgBefore)
    expect(container.querySelector('#alice-1111111')?.classList.contains('hidden')).toBe(false)
    expect(container.querySelector('#alice-2222222')?.classList.contains('hidden')).toBe(true)
    expect(container.querySelector('#upcoming')?.classList.contains('hidden')).toBe(true)
    expect(container.dataset.searchActive).toBe('true')
    // Archived section and disclosure both hide when search has 0 archived matches (even if previously expanded).
    expect(container.querySelector('#bob-archived')?.classList.contains('hidden')).toBe(true)
    expect(container.querySelector('#archived-sec')?.classList.contains('hidden')).toBe(true)

    // Hidden hash target notice appears with clear button.
    const notice = container.querySelector('[data-hidden-hash-target-notice="true"]')
    expect(notice).not.toBeNull()
    expect(notice?.getAttribute('role')).toBe('status')
    expect(notice?.getAttribute('data-hidden-hash-target-id')).toBe('bob-archived-4444444')

    const scrollIntoViewMock = vi.fn()
    const targetEl = container.querySelector<HTMLElement>('#bob-archived-4444444')!
    targetEl.scrollIntoView = scrollIntoViewMock
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })

    // Clicking "Clear filter" clears filter, removes ?q=, expands archived, and scrolls to target.
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-clear-filter-for-hash="true"]')?.click()
    })

    expect(container.querySelector('[data-hidden-hash-target-notice="true"]')).toBeNull()
    expect(container.dataset.searchActive).toBeUndefined()
    expect(store.getSnapshot().archivedVisible).toBe(true)
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('#bob-archived-4444444')
    expect(scrollIntoViewMock).toHaveBeenCalled()

    await act(async () => {
      handle?.dispose()
    })
  })

  it('hydrates cleanly even when homeUiStore already received an active search filter before hydrateRoot', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    // Simulate SearchSpotlightIsland applying ?q= before mountCommissionListHydration finishes fetching catalog.
    store.patch({
      searchQuery: 'alice',
      hasActiveSearch: true,
      matchedPublicIds: new Set(['11111111-1111-4111-8111-111111111111']),
      visibleSectionIds: new Set(['alice']),
    } as Partial<HomeUiState>)

    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
      onRecoverableError,
    })

    expect(handle.hydrated).toBe(true)
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()
    // After commit, the active search filter is immediately applied.
    expect(container.querySelector('#alice-2222222')?.classList.contains('hidden')).toBe(true)
    expect(container.querySelector('#alice-1111111')?.classList.contains('hidden')).toBe(false)

    await act(async () => {
      handle?.dispose()
    })
  })

  it('handles InterestButton post-hydration localStorage, pre-hydration early clicks, analytics dedupe, and storage-blocked fallback', async () => {
    const catalog = createTestCatalog()

    // Pre-populate storage with vote for commission #3 (undated unpublished).
    window.localStorage.setItem(
      `${UNPUBLISHED_INTEREST_STORAGE_PREFIX}33333333-3333-4333-8333-333333333333`,
      '1',
    )

    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const btn2 = container.querySelector<HTMLButtonElement>(
      '[data-commission-interest-key="22222222-2222-4222-8222-222222222222"]',
    )!
    const btn3 = container.querySelector<HTMLButtonElement>(
      '[data-commission-interest-key="33333333-3333-4333-8333-333333333333"]',
    )!

    // SSR always renders unrecorded.
    expect(btn2.getAttribute('aria-pressed')).toBe('false')
    expect(btn3.getAttribute('aria-pressed')).toBe('false')

    // Simulate pre-hydration early click recorded on btn2 via data-pending-interest="true".
    btn2.dataset.pendingInterest = 'true'

    const trackSpy = vi.fn()
    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store: createHomeUiStore(),
      fetchImpl: createCatalogFetchMock(catalog),
      trackInterestEvent: trackSpy,
      onRecoverableError,
    })

    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()

    // Both buttons are now recorded; analytics fired ONLY for btn2 (early click), NOT btn3 (pre-existing storage).
    expect(btn2.disabled).toBe(true)
    expect(btn2.getAttribute('aria-pressed')).toBe('true')
    expect(btn2.querySelector('[data-commission-interest-label]')?.textContent).toBe('Noted')
    expect(btn3.disabled).toBe(true)
    expect(btn3.getAttribute('aria-pressed')).toBe('true')
    expect(trackSpy).toHaveBeenCalledTimes(1)
    expect(trackSpy).toHaveBeenCalledWith({ commission: '22222222-2222-4222-8222-222222222222' })
    expect(
      window.localStorage.getItem(`${UNPUBLISHED_INTEREST_STORAGE_PREFIX}22222222-2222-4222-8222-222222222222`),
    ).toBe('1')

    await act(async () => {
      handle?.dispose()
    })

    // Storage-blocked test: localStorage getter throws SecurityError.
    container.remove()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage blocked', 'SecurityError')
      },
    })

    const blockedContainer = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const blockedStore = createHomeUiStore()
    const blockedTrackSpy = vi.fn()
    const blockedHandle = await hydrateInAct({
      container: blockedContainer,
      store: blockedStore,
      fetchImpl: createCatalogFetchMock(catalog),
      trackInterestEvent: blockedTrackSpy,
      onRecoverableError,
    })

    const blockedBtn2 = blockedContainer.querySelector<HTMLButtonElement>(
      '[data-commission-interest-key="22222222-2222-4222-8222-222222222222"]',
    )!
    await act(async () => {
      blockedBtn2.click()
      blockedBtn2.click()
    })

    expect(blockedBtn2.disabled).toBe(true)
    expect(blockedTrackSpy).toHaveBeenCalledTimes(1)

    // Switch to timeline view: memory fallback keeps commission #2 recorded across views!
    await act(async () => {
      blockedStore.setViewMode('date')
    })

    const timelineBtn2 = blockedContainer.querySelector<HTMLButtonElement>(
      '[data-commission-interest-key="22222222-2222-4222-8222-222222222222"]',
    )!
    expect(timelineBtn2.disabled).toBe(true)
    expect(timelineBtn2.getAttribute('aria-pressed')).toBe('true')
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()

    await act(async () => {
      blockedHandle?.dispose()
    })
  })

  it('switches views and locales in place, never re-fades loaded/cached images, and bridges archived events', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    document.documentElement.dataset.ageConfirmed = 'true'
    promoteLockedCommissionDom(container)
    container.querySelector('img[fetchpriority="high"]')?.parentElement?.setAttribute('data-loaded', '')

    // Ensure non-priority images start incomplete in jsdom.
    for (const img of container.querySelectorAll<HTMLImageElement>('img')) {
      const isPriority = img.getAttribute('fetchpriority') === 'high'
      Object.defineProperty(img, 'complete', { configurable: true, value: isPriority })
    }

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    // Trigger load + decode on image #2; archived image #4 stays unmounted until archived expands.
    const img2 = container.querySelector<HTMLImageElement>('#alice-2222222 img')!
    Object.defineProperty(img2, 'decode', {
      configurable: true,
      value: vi.fn(() => Promise.resolve()),
    })
    await act(async () => {
      img2.dispatchEvent(new Event('load'))
      await Promise.resolve()
    })
    expect(container.querySelector('#alice-2222222 [data-commission-image]')?.hasAttribute('data-loaded')).toBe(true)
    expect(container.querySelector('#bob-archived-4444444')).toBeNull()

    // Switch locale in place to Japanese without unmounting img2.
    await act(async () => {
      store.setLocale('ja', getHomeLocaleMessages('ja'))
    })
    expect(container.querySelector<HTMLImageElement>('#alice-2222222 img')).toBe(img2)
    expect(container.querySelector('#alice-2222222 [data-commission-image]')?.getAttribute('data-commission-alt'))
      .toBe('© 2025 匿名 & Crystallize')

    // Archived disclosure click, custom event bridge, and direct store mutations must fire
    // ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT only AFTER React commits the DOM visibility change.
    const stateChanges: Array<{
      visibility: string
      containerHidden: boolean
      panelVisibilityAttr: string | undefined
    }> = []
    const onStateChange = (event: Event) => {
      const archivedContainer = container.querySelector<HTMLElement>('[data-archived-sections-container="true"]')
      const characterPanel = container.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
      stateChanges.push({
        visibility: (event as CustomEvent<{ visibility: string }>).detail.visibility,
        containerHidden: archivedContainer?.classList.contains('hidden') ?? true,
        panelVisibilityAttr: characterPanel?.dataset.archivedVisibility,
      })
    }
    const collapsedSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onStateChange)
    window.addEventListener(ARCHIVED_CHARACTERS_COLLAPSED_EVENT, collapsedSpy)

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-load-archived-characters="true"]')?.click()
    })
    expect(store.getSnapshot().archivedVisible).toBe(true)
    expect(stateChanges).toEqual([
      {
        visibility: 'visible',
        containerHidden: false,
        panelVisibilityAttr: 'visible',
      },
    ])

    // Once expanded, archived image #4 mounts and marks data-loaded on error without losing state across collapse/view switch.
    const img4 = container.querySelector<HTMLImageElement>('#bob-archived-4444444 img')!
    expect(img4).not.toBeNull()
    await act(async () => {
      img4.dispatchEvent(new Event('error'))
    })
    expect(container.querySelector('#bob-archived-4444444 [data-commission-image]')?.hasAttribute('data-loaded')).toBe(true)

    await act(async () => {
      window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT))
    })
    expect(store.getSnapshot().archivedVisible).toBe(false)
    expect(collapsedSpy).toHaveBeenCalledTimes(1)
    expect(stateChanges.at(-1)).toEqual({
      visibility: 'hidden',
      containerHidden: true,
      panelVisibilityAttr: 'hidden',
    })

    // Direct store update (without custom request event) also fires events post-DOM commit.
    await act(async () => {
      store.setArchivedVisible(true)
    })
    expect(stateChanges.at(-1)).toEqual({
      visibility: 'visible',
      containerHidden: false,
      panelVisibilityAttr: 'visible',
    })

    await act(async () => {
      store.setArchivedVisible(false)
    })
    expect(collapsedSpy).toHaveBeenCalledTimes(2)
    expect(stateChanges.at(-1)).toEqual({
      visibility: 'hidden',
      containerHidden: true,
      panelVisibilityAttr: 'hidden',
    })

    await act(async () => {
      window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT))
    })
    expect(store.getSnapshot().archivedVisible).toBe(true)
    expect(stateChanges.at(-1)).toEqual({
      visibility: 'visible',
      containerHidden: false,
      panelVisibilityAttr: 'visible',
    })

    window.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onStateChange)
    window.removeEventListener(ARCHIVED_CHARACTERS_COLLAPSED_EVENT, collapsedSpy)

    // Switch to timeline view: already-loaded images #1, #2, #4 immediately carry data-loaded without re-fading.
    await act(async () => {
      store.setViewMode('date')
    })
    expect(container.querySelector('[data-commission-view-panel="timeline"]')).not.toBeNull()
    expect(container.querySelector('#alice-1111111 [data-commission-image]')?.hasAttribute('data-loaded')).toBe(true)
    expect(container.querySelector('#alice-2222222 [data-commission-image]')?.hasAttribute('data-loaded')).toBe(true)
    expect(container.querySelector('#bob-archived-4444444 [data-commission-image]')?.hasAttribute('data-loaded')).toBe(true)

    await act(async () => {
      handle?.dispose()
    })
  })

  it('clears hidden-hash-target notice immediately when clearLocationHash runs programmatically', async () => {
    resetHomeNavigationTransaction()
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    window.history.replaceState(null, '', '/?q=other#alice-1111111')
    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    await act(async () => {
      store.setSearchProjection({
        matchedPublicIds: new Set(['22222222-2222-4222-8222-222222222222']),
        visibleSectionIds: new Set(['alice']),
        hasActiveSearch: true,
        hiddenArchivedMatchedCount: 0,
      })
    })
    expect(container.querySelector('[data-hidden-hash-target-notice="true"]')).not.toBeNull()

    await act(async () => {
      clearLocationHash(window)
    })
    expect(container.querySelector('[data-hidden-hash-target-notice="true"]')).toBeNull()

    await act(async () => {
      handle.dispose()
    })
    resetHomeNavigationTransaction()
  })

  it('reveals browser-cached images via useLayoutEffect on view switch even when never loaded in the initial view', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    document.documentElement.dataset.ageConfirmed = 'true'
    promoteLockedCommissionDom(container)
    container.querySelector('img[fetchpriority="high"]')?.parentElement?.setAttribute('data-loaded', '')

    // Keep all non-priority images incomplete in Character view so image #4 is never added to loadedPublicIdsRef.
    for (const img of container.querySelectorAll<HTMLImageElement>('img')) {
      const isPriority = img.getAttribute('fetchpriority') === 'high'
      Object.defineProperty(img, 'complete', { configurable: true, value: isPriority })
    }

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    expect(container.querySelector('#bob-archived-4444444')).toBeNull()

    // Simulate browser HTTP cache returning `img.complete === true` for newly mounted Timeline images.
    // CommissionImage's useLayoutEffect must synchronously mark `data-loaded` before paint without waiting for onLoad.
    const originalCompleteDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
    })
    try {
      await act(async () => {
        store.setViewMode('date')
      })

      expect(container.querySelector('#bob-archived-4444444 [data-commission-image]')?.hasAttribute('data-loaded')).toBe(true)
    }
    finally {
      if (originalCompleteDesc) {
        Object.defineProperty(HTMLImageElement.prototype, 'complete', originalCompleteDesc)
      }
      delete document.documentElement.dataset.ageConfirmed
    }

    await act(async () => {
      handle.dispose()
    })
  })

  it('adopts DOM-mutated pre-hydration interest clicks without mismatch and handles dispose-during-fetch abort cleanly', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })

    // Simulate pre-hydration DOM mutation on button #2 (already disabled + aria-pressed="true" + recorded label).
    const btn2 = container.querySelector<HTMLButtonElement>(
      '[data-commission-interest-key="22222222-2222-4222-8222-222222222222"]',
    )!
    btn2.disabled = true
    btn2.setAttribute('aria-pressed', 'true')
    btn2.title = btn2.dataset.commissionInterestRecordedTitle ?? ''
    const label2 = btn2.querySelector('[data-commission-interest-label]')
    if (label2)
      label2.textContent = btn2.dataset.commissionInterestRecordedLabel ?? ''

    const trackSpy = vi.fn()
    const onRecoverableError = vi.fn()
    const handle = await hydrateInAct({
      container,
      store: createHomeUiStore(),
      fetchImpl: createCatalogFetchMock(catalog),
      trackInterestEvent: trackSpy,
      onRecoverableError,
    })

    expect(handle.hydrated).toBe(true)
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()
    expect(trackSpy).toHaveBeenCalledTimes(1)
    expect(trackSpy).toHaveBeenCalledWith({ commission: '22222222-2222-4222-8222-222222222222' })

    await act(async () => {
      handle.dispose()
    })

    // Disconnected container during in-flight fetch aborts cleanly without hydrating.
    container.remove()
    const detachedContainer = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    let resolveFetch!: (value: Response) => void
    const pendingFetch = vi.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve
    })) as unknown as typeof fetch

    const hydrationPromise = mountCommissionListHydration({
      container: detachedContainer,
      store: createHomeUiStore(),
      fetchImpl: pendingFetch,
    })
    detachedContainer.remove()
    resolveFetch({
      ok: true,
      status: 200,
      json: async () => catalog,
    } as Response)

    const abortedResult = await hydrationPromise
    expect(abortedResult.hydrated).toBe(false)
    expect(abortedResult.reason).toBe('aborted')
  })

  it('dispatches COMMISSION_LIST_COMMITTED_EVENT strictly after DOM commits viewMode, archivedVisible, and search filter changes (P1-1/P1-2)', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    const committedSnapshots: Array<{
      viewMode: string
      archivedVisible: boolean
      hasActiveSearch: boolean
      hasTimelinePanelInDom: boolean
      archivedContainerHidden: boolean | null
      secondCardHidden: boolean | null
    }> = []

    const onCommitted = (event: Event) => {
      const detail = (event as CustomEvent<{
        viewMode: string
        archivedVisible: boolean
        hasActiveSearch: boolean
      }>).detail
      committedSnapshots.push({
        viewMode: detail.viewMode,
        archivedVisible: detail.archivedVisible,
        hasActiveSearch: detail.hasActiveSearch,
        hasTimelinePanelInDom: container.querySelector('[data-commission-view-panel="timeline"]') !== null,
        archivedContainerHidden: container.querySelector('[data-archived-sections-container="true"]')?.classList.contains('hidden') ?? null,
        secondCardHidden: container.querySelector('#alice-2222222')?.classList.contains('hidden') ?? null,
      })
    }

    window.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    expect(committedSnapshots.at(-1)).toEqual({
      viewMode: 'character',
      archivedVisible: false,
      hasActiveSearch: false,
      hasTimelinePanelInDom: false,
      archivedContainerHidden: true,
      secondCardHidden: false,
    })

    // 1. Expanding archived commits DOM before COMMISSION_LIST_COMMITTED_EVENT fires.
    await act(async () => {
      store.setArchivedVisible(true)
    })
    expect(committedSnapshots.at(-1)).toEqual({
      viewMode: 'character',
      archivedVisible: true,
      hasActiveSearch: false,
      hasTimelinePanelInDom: false,
      archivedContainerHidden: false,
      secondCardHidden: false,
    })

    // 2. Applying search filter commits `.hidden` classes before COMMISSION_LIST_COMMITTED_EVENT fires.
    await act(async () => {
      store.patch({
        searchQuery: 'alice',
        hasActiveSearch: true,
        matchedPublicIds: new Set(['11111111-1111-4111-8111-111111111111']),
        visibleSectionIds: new Set(['alice']),
        hiddenArchivedMatchedCount: 0,
      } as Partial<HomeUiState>)
    })
    expect(committedSnapshots.at(-1)).toEqual({
      viewMode: 'character',
      archivedVisible: true,
      hasActiveSearch: true,
      hasTimelinePanelInDom: false,
      archivedContainerHidden: false,
      secondCardHidden: true,
    })

    // 3. Switching view commits the Timeline panel to DOM before COMMISSION_LIST_COMMITTED_EVENT fires.
    await act(async () => {
      store.setViewMode('date')
    })
    expect(committedSnapshots.at(-1)).toEqual({
      viewMode: 'timeline',
      archivedVisible: true,
      hasActiveSearch: true,
      hasTimelinePanelInDom: true,
      archivedContainerHidden: null,
      secondCardHidden: true,
    })

    window.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    await act(async () => {
      handle.dispose()
    })
  })

  it('rejects corrupted, partial, empty, or section-shifted catalogs before hydrateRoot and recovers on retry', async () => {
    const validCatalog = createTestCatalog()
    const corruptedCatalog = structuredClone(validCatalog) as unknown as Record<string, unknown>
    ;(corruptedCatalog.commissions as Array<Record<string, unknown>>)[0].links = null

    const emptyProjectionCatalog: HomeDisplayCatalog = {
      ...validCatalog,
      projection: {
        ...validCatalog.projection,
        activeCharacterSections: [],
        archivedCharacterSections: [],
        archivedCharacterCount: 0,
        archivedCommissionCount: 0,
      },
    }

    const selfConsistentEmptyCatalog: HomeDisplayCatalog = {
      schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
      catalogVersion: CATALOG_VERSION,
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

    const shiftedCatalog: HomeDisplayCatalog = {
      ...validCatalog,
      commissions: validCatalog.commissions.map(entry =>
        entry.publicId === '33333333-3333-4333-8333-333333333333'
          ? { ...entry, characterName: 'Upcoming', characterSectionId: 'upcoming' }
          : entry,
      ),
      projection: {
        ...validCatalog.projection,
        activeCharacterSections: [
          {
            ...validCatalog.projection.activeCharacterSections[0],
            commissionPublicIds: [
              '11111111-1111-4111-8111-111111111111',
              '22222222-2222-4222-8222-222222222222',
            ],
            totalCommissions: 2,
          },
          {
            ...validCatalog.projection.activeCharacterSections[1],
            commissionPublicIds: ['33333333-3333-4333-8333-333333333333'],
            totalCommissions: 1,
          },
        ],
      },
    }

    const container = mountSsrContainer({ catalog: validCatalog, locale: 'en', viewMode: 'character' })
    const initialSsrHtml = container.innerHTML
    const store = createHomeUiStore()
    const disposeFadeSpy = vi.fn()
    const onRecoverableError = vi.fn()

    for (const invalidCatalog of [
      corruptedCatalog,
      emptyProjectionCatalog,
      selfConsistentEmptyCatalog,
      shiftedCatalog,
    ]) {
      const result = await mountCommissionListHydration({
        container,
        store,
        fetchImpl: createCatalogFetchMock(invalidCatalog, 200),
        disposeImageFadeIn: disposeFadeSpy,
        onRecoverableError,
      })

      expect(result.hydrated).toBe(false)
      expect(result.reason).toBe('catalog-version-mismatch')
      expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
      expect(store.getSnapshot().listHydrationStatus).toBe('failed')
      expect(container.innerHTML).toBe(initialSsrHtml)
      expect(disposeFadeSpy).not.toHaveBeenCalled()
      expect(onRecoverableError).not.toHaveBeenCalled()
      expect(getActiveCatalogPublicIds(container)).toBeNull()
    }

    // Retrying with a valid catalog recovers cleanly and exposes active publicIds.
    let retryHandle!: CommissionListHydrationHandle
    await act(async () => {
      retryHandle = await retryCommissionListHydration({
        container,
        fetchImpl: createCatalogFetchMock(validCatalog, 200),
      })
    })

    expect(retryHandle.hydrated).toBe(true)
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('true')
    expect(store.getSnapshot().listHydrationStatus).toBe('ready')
    expect(disposeFadeSpy).toHaveBeenCalledTimes(1)
    expect(getActiveCatalogPublicIds(container)?.size).toBe(4)

    await act(async () => {
      retryHandle.dispose()
    })
    expect(getActiveCatalogPublicIds(container)).toBeNull()
  })

  it('eliminates the pre-hydration archived event handoff gap by marking ready only after React listeners attach (P2-1)', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    // Simulate HomePage.astro's pre-hydration archived-show listener that bails once data-commission-list-hydrated === 'true'.
    let preHydrationHandled = 0
    const onPreHydrationShow = () => {
      if (container.dataset.commissionListHydrated === 'true') {
        window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, onPreHydrationShow)
        return
      }
      preHydrationHandled += 1
      const panel = container.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
      panel?.querySelector('[data-archived-sections-container="true"]')?.classList.remove('hidden')
      panel?.querySelector('[data-archived-divider="true"]')?.classList.remove('hidden')
      panel?.querySelector('[data-archived-sections-placeholder="true"]')?.classList.add('hidden')
      if (panel)
        panel.dataset.archivedVisibility = 'visible'
    }
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, onPreHydrationShow)

    // Spy on window.addEventListener to assert that React attaches ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT
    // BEFORE data-commission-list-hydrated becomes 'true'.
    let hydratedAttrWhenReactListenerAttached: string | null = null
    const originalAddEventListener = window.addEventListener.bind(window)
    const addListenerSpy = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT && hydratedAttrWhenReactListenerAttached === null) {
        hydratedAttrWhenReactListenerAttached = container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)
      }
      return originalAddEventListener(type, listener, options)
    })

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    addListenerSpy.mockRestore()
    expect(hydratedAttrWhenReactListenerAttached).not.toBe('true')
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('true')
    expect(preHydrationHandled).toBe(0)

    // Dispatching archived-show right after commit is handled by React's already-attached listener.
    await act(async () => {
      window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT))
    })
    expect(store.getSnapshot().archivedVisible).toBe(true)
    expect(container.querySelector('[data-archived-sections-container="true"]')?.classList.contains('hidden')).toBe(false)
    expect(preHydrationHandled).toBe(0)

    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, onPreHydrationShow)
    await act(async () => {
      handle.dispose()
    })
  })

  it('tracks genuinely new pre-hydration interest clicks once via __homePendingInterestMemory while never double-tracking pre-existing localStorage votes (R2 P2-2)', async () => {
    const catalog = createTestCatalog()
    const key2 = '22222222-2222-4222-8222-222222222222'
    const key3 = '33333333-3333-4333-8333-333333333333'

    // key3 was ALREADY voted in a previous session (persisted in localStorage prior to page load).
    window.localStorage.setItem(`${UNPUBLISHED_INTEREST_STORAGE_PREFIX}${key3}`, '1')

    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const btn2 = container.querySelector<HTMLButtonElement>(`[data-commission-interest-key="${key2}"]`)!
    const btn3 = container.querySelector<HTMLButtonElement>(`[data-commission-interest-key="${key3}"]`)!

    // Simulate HomePage.astro handling a genuinely NEW pre-hydration click on key2:
    // adds key2 to window.__homePendingInterestMemory, persists to localStorage, sets data-pending-interest="true".
    const memorySet = new Set<string>([key2])
    ;(window as unknown as Record<string, unknown>)[HOME_PENDING_INTEREST_MEMORY_KEY] = memorySet
    window.localStorage.setItem(`${UNPUBLISHED_INTEREST_STORAGE_PREFIX}${key2}`, '1')
    btn2.dataset.pendingInterest = 'true'

    // Simulate clicking already-voted key3 before hydration (localStorage already has '1', NOT in memorySet):
    // even if data-pending-interest="true" were set, analytics MUST NOT fire a duplicate event!
    btn3.dataset.pendingInterest = 'true'

    const trackSpy = vi.fn()
    const handle = await hydrateInAct({
      container,
      store: createHomeUiStore(),
      fetchImpl: createCatalogFetchMock(catalog),
      trackInterestEvent: trackSpy,
    })

    // key2 tracked exactly once; already-voted key3 produces ZERO analytics events; memorySet consumed.
    expect(btn2.disabled).toBe(true)
    expect(btn3.disabled).toBe(true)
    expect(memorySet.size).toBe(0)
    expect(trackSpy).toHaveBeenCalledTimes(1)
    expect(trackSpy).toHaveBeenCalledWith({ commission: key2 })

    // Subsequent clicks remain no-ops.
    await act(async () => {
      btn2.click()
      btn3.click()
    })
    expect(trackSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      handle.dispose()
    })
  })

  it('honors AbortSignal during retryCommissionListHydration and isolates dispose per attempt (R2 P2-1)', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const ssrHtml = container.innerHTML
    const store = createHomeUiStore()
    const disposeFadeSpy = vi.fn()

    // 1. Initial attempt fails with 404.
    const firstHandle = await mountCommissionListHydration({
      container,
      store,
      fetchImpl: createCatalogFetchMock({ error: 'not found' }, 404),
      disposeImageFadeIn: disposeFadeSpy,
    })
    expect(firstHandle.hydrated).toBe(false)
    expect(firstHandle.reason).toBe('catalog-fetch-failed')

    // 2. Start retry with external AbortSignal, then abort signal & dispose firstHandle before fetch resolves.
    const retryAbort = new AbortController()
    let resolveRetryFetch!: (value: Response) => void
    const pendingRetryFetch = vi.fn(() => new Promise<Response>((resolve) => {
      resolveRetryFetch = resolve
    })) as unknown as typeof fetch

    const retryPromise = retryCommissionListHydration({
      container,
      fetchImpl: pendingRetryFetch,
      signal: retryAbort.signal,
    })

    retryAbort.abort()
    firstHandle.dispose()
    resolveRetryFetch({
      ok: true,
      status: 200,
      json: async () => catalog,
    } as Response)

    const abortedRetry = await retryPromise
    expect(abortedRetry.hydrated).toBe(false)
    expect(abortedRetry.reason).toBe('aborted')
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
    expect(container.innerHTML).toBe(ssrHtml)
    expect(disposeFadeSpy).not.toHaveBeenCalled()
    expect(getActiveCatalogPublicIds(container)).toBeNull()

    // 3. Subsequent clean retry succeeds, and disposing the old aborted/failed handles MUST NOT clobber it.
    let secondRetryHandle!: CommissionListHydrationHandle
    await act(async () => {
      secondRetryHandle = await retryCommissionListHydration({
        container,
        fetchImpl: createCatalogFetchMock(catalog, 200),
      })
    })
    expect(secondRetryHandle.hydrated).toBe(true)
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('true')
    expect(getActiveCatalogPublicIds(container)?.size).toBe(4)

    firstHandle.dispose()
    abortedRetry.dispose()
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('true')
    expect(getActiveCatalogPublicIds(container)?.size).toBe(4)

    await act(async () => {
      secondRetryHandle.dispose()
    })
    expect(getActiveCatalogPublicIds(container)).toBeNull()
  })

  it('cancels in-flight hydration cleanly via external AbortSignal without mutating a connected SSR container (P2-3)', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const ssrHtml = container.innerHTML
    const store = createHomeUiStore()
    const disposeFadeSpy = vi.fn()

    // 1. Pre-aborted signal returns immediately without fetching or marking failed.
    const preAborted = new AbortController()
    preAborted.abort()
    const neverFetch = vi.fn() as unknown as typeof fetch
    const preAbortedResult = await mountCommissionListHydration({
      container,
      store,
      fetchImpl: neverFetch,
      signal: preAborted.signal,
      disposeImageFadeIn: disposeFadeSpy,
    })
    expect(preAbortedResult.hydrated).toBe(false)
    expect(preAbortedResult.reason).toBe('aborted')
    expect(neverFetch).not.toHaveBeenCalled()
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBeNull()
    expect(container.innerHTML).toBe(ssrHtml)

    // 2. Abort mid-fetch leaves connected SSR container intact and does not dispose imageFadeIn or mark failed.
    const midAbort = new AbortController()
    let capturedSignal: AbortSignal | undefined
    let resolveFetch!: (value: Response) => void
    const pendingFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve
      })
    }) as unknown as typeof fetch

    const promise = mountCommissionListHydration({
      container,
      store,
      fetchImpl: pendingFetch,
      signal: midAbort.signal,
      disposeImageFadeIn: disposeFadeSpy,
    })

    midAbort.abort()
    expect(capturedSignal?.aborted).toBe(true)
    resolveFetch({
      ok: true,
      status: 200,
      json: async () => catalog,
    } as Response)

    const midAbortedResult = await promise
    expect(midAbortedResult.hydrated).toBe(false)
    expect(midAbortedResult.reason).toBe('aborted')
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBeNull()
    expect(container.innerHTML).toBe(ssrHtml)
    expect(disposeFadeSpy).not.toHaveBeenCalled()
  })

  it('hydrates #opening-plate alongside full non-deduplicated #--------Commissions-------- with zero duplicate IDs, separate pre-hydration data-loaded snapshots, and toggles on search', async () => {
    const catalog = createTestCatalog()
    const leadId = catalog.projection.imagePriority.character.priorityPublicId!

    const openingEl = document.createElement('div')
    openingEl.id = 'opening-plate'
    openingEl.dataset.openingLeadPublicId = leadId
    openingEl.innerHTML = renderOpeningLeadPlateServer({
      catalog,
      locale: 'en',
      viewMode: 'character',
    })
    document.body.appendChild(openingEl)

    const container = document.createElement('div')
    container.id = COMMISSION_LIST_ROOT_ID
    container.dataset.catalogVersion = catalog.catalogVersion
    container.dataset.catalogSchemaVersion = String(catalog.schemaVersion)
    container.dataset.initialLocale = 'en'
    container.dataset.initialViewMode = 'character'
    container.dataset.openingLeadPublicId = leadId
    container.innerHTML = renderCommissionListServer({
      catalog,
      locale: 'en',
      viewMode: 'character',
      hasExternalOpeningPlate: true,
    })
    document.body.appendChild(container)

    // #opening-plate carries zero DOM id / legacy anchor / data-commission-entry attributes while
    // #--------Commissions-------- retains EVERY work canonically (zero deduplication).
    const openingPlate = openingEl.querySelector<HTMLElement>('[data-opening-lead-plate="true"]')
    expect(openingPlate).not.toBeNull()
    expect(openingPlate?.getAttribute('id')).toBeNull()
    expect(openingPlate?.dataset.openingLeadPublicId).toBe(leadId)
    expect(openingEl.querySelectorAll('[id]')).toHaveLength(0)
    expect(openingEl.querySelector('[data-commission-entry="true"]')).toBeNull()
    expect(container.querySelector('#alice-1111111')).not.toBeNull()
    expect(container.querySelector('#alice-2222222')).not.toBeNull()
    expect(document.querySelector('[data-open-detail]')).toBeNull()
    expect(document.querySelector('#detail-dialog')).toBeNull()

    // #opening-plate wall label links to the character room and canonical gallery permalink, with zero Featured badge.
    expect(openingEl.querySelector('.label-char')?.getAttribute('href')).toBe('#alice')
    expect(openingEl.querySelector('.label-date')?.getAttribute('href')).toBe('#alice-1111111')
    expect(openingEl.textContent).not.toMatch(/\b(?:Featured|Selected)\b/i)

    // Only #opening-plate carries fetchpriority="high" + tightened tablet lead sizes; Room 1 starts 'left' -> 'right'.
    const leadImg = openingEl.querySelector<HTMLImageElement>('img')!
    expect(leadImg.getAttribute('fetchpriority')).toBe('high')
    expect(leadImg.getAttribute('sizes')).toBe('(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw')
    expect(container.querySelectorAll('img[fetchpriority="high"]')).toHaveLength(0)
    expect(container.querySelector('#alice-1111111')?.getAttribute('data-side')).toBe('left')
    expect(container.querySelector('#alice-2222222')?.getAttribute('data-side')).toBe('right')

    const leadWallLinkEls = [
      ...openingEl.querySelectorAll('.label-link'),
    ]
    expect(leadWallLinkEls.map(el => el.textContent)).toEqual(['Design', 'Twitter'])
    expect(leadWallLinkEls.every(el => el.querySelector('svg.label-link-arrow[aria-hidden="true"]') !== null))
      .toBe(true)

    const allIds = [
      ...document.querySelectorAll('[id]'),
    ].map(el => el.id)
    expect(new Set(allIds).size).toBe(allIds.length)

    // Simulate returning confirmed visitor pre-paint promoting images/links and marking `data-loaded=""`
    // ONLY on #opening-plate's `fetchpriority="high"` image while the gallery copy is not loaded yet.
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

    expect(handle.hydrated).toBe(true)
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()

    const promotedHrefs = [
      ...openingEl.querySelectorAll<HTMLAnchorElement>('.label-link'),
    ].map(a => a.getAttribute('href'))
    expect(promotedHrefs).toEqual([
      'https://example.com/design-1',
      'https://x.com/artist1/status/1',
    ])

    const leadImgBeforeSearch = openingEl.querySelector('img')
    expect(leadImgBeforeSearch).not.toBeNull()

    // Active search hides `#opening-plate` via `hidden` while keeping the mounted DOM + decoded
    // `<img>` intact (zero unmount/remount flash) and keeping the canonical card visible inside its room.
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
    expect(openingEl.querySelector('[data-opening-lead-plate="true"]')).not.toBeNull()
    expect(openingEl.querySelector('img')).toBe(leadImgBeforeSearch)
    expect(container.querySelector('#alice-1111111')).not.toBeNull()
    expect(container.querySelector('#alice-1111111')?.classList.contains('hidden')).toBe(false)

    // Clearing search restores `#opening-plate` with the exact same mounted `<img>` and zero duplicate IDs.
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
    expect(openingEl.querySelector('[data-opening-lead-plate="true"]')).not.toBeNull()
    expect(openingEl.querySelector('img')).toBe(leadImgBeforeSearch)
    expect(openingEl.querySelectorAll('[id]')).toHaveLength(0)
    expect(container.querySelector('#alice-1111111')).not.toBeNull()

    delete document.documentElement.dataset.ageConfirmed
    await act(async () => {
      handle.dispose()
    })
  })

  it('hydrates a multi-slot (3-candidate) #opening-plate pool with zero hydration mismatch, zero inactive-slot image promotion, and locked slot across view/locale switches', async () => {
    const baseCatalog = createTestCatalog()
    const poolIds = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '44444444-4444-4444-8444-444444444444',
    ] as const
    const pooledCatalog: HomeDisplayCatalog = {
      ...baseCatalog,
      openingPlatePublicIds: [...poolIds],
      openingPlatePublicId: poolIds[0],
      projection: {
        ...baseCatalog.projection,
        openingPlateCandidates: [...poolIds],
        imagePriority: {
          character: {
            priorityPublicId: poolIds[0],
            eagerPublicId: baseCatalog.projection.imagePriority.character.eagerPublicId,
          },
          timeline: {
            priorityPublicId: poolIds[0],
            eagerPublicId: baseCatalog.projection.imagePriority.timeline.eagerPublicId,
          },
        },
      },
    }

    // --- Scenario A: Pre-confirmed returning visitor on drawn slot 1 ---
    const openingElA = document.createElement('div')
    openingElA.id = 'opening-plate'
    openingElA.dataset.openingLeadPublicId = poolIds[0]
    openingElA.innerHTML = renderOpeningLeadPlateServer({
      catalog: pooledCatalog,
      locale: 'en',
      viewMode: 'character',
    })
    document.body.appendChild(openingElA)

    // SSR strictly emits 3 `.opening-plate-slot` wrappers, 1 fetchpriority="high" (slot 0), 0 [id], 0 raw src/srcset.
    const ssrSlots = Array.from(openingElA.querySelectorAll<HTMLElement>('.opening-plate-slot[data-lead-slot]'))
    expect(ssrSlots).toHaveLength(3)
    expect(ssrSlots.map(s => s.dataset.leadSlot)).toEqual(['0', '1', '2'])
    expect(openingElA.querySelectorAll('[id]')).toHaveLength(0)
    expect(openingElA.querySelectorAll('img[fetchpriority="high"]')).toHaveLength(1)
    expect(ssrSlots[0]!.querySelector('img')?.getAttribute('fetchpriority')).toBe('high')
    expect(ssrSlots[1]!.querySelector('img')?.getAttribute('fetchpriority')).toBe('low')
    expect(ssrSlots[2]!.querySelector('img')?.getAttribute('fetchpriority')).toBe('low')
    for (const img of openingElA.querySelectorAll('img')) {
      expect(img.getAttribute('src')).toBeNull()
      expect(img.getAttribute('srcset')).toBeNull()
    }

    const containerA = document.createElement('div')
    containerA.id = COMMISSION_LIST_ROOT_ID
    containerA.dataset.catalogVersion = pooledCatalog.catalogVersion
    containerA.dataset.catalogSchemaVersion = String(pooledCatalog.schemaVersion)
    containerA.dataset.initialLocale = 'en'
    containerA.dataset.initialViewMode = 'character'
    containerA.innerHTML = renderCommissionListServer({
      catalog: pooledCatalog,
      locale: 'en',
      viewMode: 'character',
      hasExternalOpeningPlate: true,
    })
    document.body.appendChild(containerA)

    // Simulate head-start drawing slot 1 and pre-paint promoting ONLY slot 1.
    document.documentElement.dataset.leadSlot = '1'
    document.documentElement.dataset.ageConfirmed = 'true'
    promoteLockedCommissionDom(openingElA)
    promoteLockedCommissionDom(containerA)
    ssrSlots[1]!.querySelector('[data-commission-image="true"]')?.setAttribute('data-loaded', '')

    const storeA = createHomeUiStore({ ageGateOpen: false })
    const onRecoverableErrorA = vi.fn()
    const handleA = await hydrateInAct({
      container: containerA,
      openingPlateContainer: openingElA,
      store: storeA,
      fetchImpl: createCatalogFetchMock(pooledCatalog),
      onRecoverableError: onRecoverableErrorA,
    })

    expect(handleA.hydrated).toBe(true)
    expect(onRecoverableErrorA).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()
    expect(openingElA.dataset.openingLeadPublicId).toBe(poolIds[1])

    const imgsAfterHydrateA = Array.from(openingElA.querySelectorAll<HTMLImageElement>('img'))
    expect(imgsAfterHydrateA[0]!.getAttribute('src')).toBeNull()
    expect(imgsAfterHydrateA[0]!.getAttribute('srcset')).toBeNull()
    expect(imgsAfterHydrateA[1]!.getAttribute('src')).toBe('/_astro/alice-2.webp')
    expect(imgsAfterHydrateA[1]!.getAttribute('fetchpriority')).toBe('high')
    expect(imgsAfterHydrateA[2]!.getAttribute('src')).toBeNull()
    expect(imgsAfterHydrateA[2]!.getAttribute('srcset')).toBeNull()

    // Client-side Character -> Timeline and EN -> JA switches keep slot 1 locked without re-rolling or loading inactive slots.
    await act(async () => {
      storeA.setViewMode('date')
      storeA.patch({
        locale: 'ja',
        localeMessages: getHomeLocaleMessages('ja'),
      })
    })
    expect(document.documentElement.dataset.leadSlot).toBe('1')
    expect(openingElA.dataset.openingLeadPublicId).toBe(poolIds[1])
    const imgsAfterSwitchA = Array.from(openingElA.querySelectorAll<HTMLImageElement>('img'))
    expect(imgsAfterSwitchA[0]!.getAttribute('src')).toBeNull()
    expect(imgsAfterSwitchA[1]!.getAttribute('src')).toBe('/_astro/alice-2.webp')
    expect(imgsAfterSwitchA[2]!.getAttribute('src')).toBeNull()

    await act(async () => {
      handleA.dispose()
    })
    openingElA.remove()
    containerA.remove()
    delete document.documentElement.dataset.ageConfirmed
    delete document.documentElement.dataset.leadSlot

    // --- Scenario B: Default-locked visitor on drawn slot 2, unlocking AFTER hydration ---
    const openingElB = document.createElement('div')
    openingElB.id = 'opening-plate'
    openingElB.dataset.openingLeadPublicId = poolIds[0]
    openingElB.innerHTML = renderOpeningLeadPlateServer({
      catalog: pooledCatalog,
      locale: 'en',
      viewMode: 'character',
    })
    document.body.appendChild(openingElB)

    const containerB = document.createElement('div')
    containerB.id = COMMISSION_LIST_ROOT_ID
    containerB.dataset.catalogVersion = pooledCatalog.catalogVersion
    containerB.dataset.catalogSchemaVersion = String(pooledCatalog.schemaVersion)
    containerB.dataset.initialLocale = 'en'
    containerB.dataset.initialViewMode = 'character'
    containerB.innerHTML = renderCommissionListServer({
      catalog: pooledCatalog,
      locale: 'en',
      viewMode: 'character',
      hasExternalOpeningPlate: true,
    })
    document.body.appendChild(containerB)

    document.documentElement.dataset.leadSlot = '2'
    const storeB = createHomeUiStore({ ageGateOpen: true })
    const onRecoverableErrorB = vi.fn()
    const handleB = await hydrateInAct({
      container: containerB,
      openingPlateContainer: openingElB,
      store: storeB,
      fetchImpl: createCatalogFetchMock(pooledCatalog),
      onRecoverableError: onRecoverableErrorB,
    })

    expect(handleB.hydrated).toBe(true)
    expect(onRecoverableErrorB).not.toHaveBeenCalled()
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()
    expect(openingElB.dataset.openingLeadPublicId).toBe(poolIds[2])

    // While locked, ALL 3 slots remain src-less.
    for (const img of openingElB.querySelectorAll('img')) {
      expect(img.getAttribute('src')).toBeNull()
      expect(img.getAttribute('srcset')).toBeNull()
    }

    // Unlocking AgeGate post-hydration loads ONLY active slot 2; slots 0 & 1 stay src-less forever.
    await act(async () => {
      storeB.setAgeGateOpen(false)
    })
    const imgsAfterUnlockB = Array.from(openingElB.querySelectorAll<HTMLImageElement>('img'))
    expect(imgsAfterUnlockB[0]!.getAttribute('src')).toBeNull()
    expect(imgsAfterUnlockB[0]!.getAttribute('srcset')).toBeNull()
    expect(imgsAfterUnlockB[1]!.getAttribute('src')).toBeNull()
    expect(imgsAfterUnlockB[1]!.getAttribute('srcset')).toBeNull()
    expect(imgsAfterUnlockB[2]!.getAttribute('src')).toBe('/_astro/bob-4.webp')
    expect(imgsAfterUnlockB[2]!.getAttribute('fetchpriority')).toBe('high')

    delete document.documentElement.dataset.leadSlot
    await act(async () => {
      handleB.dispose()
    })
  })

  it('respects pre-boot archived close intent even on an archived #hash and preserves manual collapse', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    // Arrive on an archived hash, simulate pre-boot open then close before hydration commits.
    window.history.replaceState(null, '', '/#bob-archived-4444444')
    container.dataset.archivedPendingExpand = 'true'
    document.documentElement.dataset.archivedPendingIntent = 'closed'

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    expect(handle.hydrated).toBe(true)
    expect(store.getSnapshot().archivedVisible).toBe(false)
    expect(container.querySelector<HTMLDetailsElement>('#archived-sec')?.open).toBe(false)
    expect(document.documentElement.dataset.archivedPendingIntent).toBeUndefined()

    await act(async () => {
      handle.dispose()
    })
  })

  it('ignores the synthetic native toggle event queued when resetting pre-hydration <details open> before hydrateRoot', async () => {
    const catalog = createTestCatalog()
    const container = mountSsrContainer({ catalog, locale: 'en', viewMode: 'character' })
    const store = createHomeUiStore()

    // Simulate a pre-hydration click that toggled native `<details id="archived-sec">` open before React hydrated.
    const details = container.querySelector<HTMLDetailsElement>('#archived-sec')!
    details.open = true

    const handle = await hydrateInAct({
      container,
      store,
      fetchImpl: createCatalogFetchMock(catalog),
    })

    // Simulate the asynchronous native `toggle` event queued by `archivedDetails.open = false`.
    await act(async () => {
      details.dispatchEvent(new Event('toggle'))
      await Promise.resolve()
    })

    expect(handle.hydrated).toBe(true)
    expect(store.getSnapshot().archivedVisible).toBe(true)
    expect(details.open).toBe(true)
    expect(details.dataset.resettingPreHydration).toBeUndefined()
    expect(container.querySelector('#bob-archived-4444444')).not.toBeNull()

    // Bottom `.archived-tail` button collapses without exit animation, unmounts archived sections,
    // re-centers `#archived-sec`, and returns focus to `#archived-sec > summary`.
    const summaryEl = details.querySelector<HTMLElement>('summary')!
    const scrollIntoViewSpy = vi.fn()
    const focusSpy = vi.spyOn(summaryEl, 'focus')
    details.scrollIntoView = scrollIntoViewSpy

    const tailBtn = container.querySelector<HTMLButtonElement>('[data-collapse-archived-tail="true"]')!
    expect(tailBtn).not.toBeNull()
    await act(async () => {
      tailBtn.click()
    })

    expect(store.getSnapshot().archivedVisible).toBe(false)
    expect(container.querySelector('#bob-archived-4444444')).toBeNull()
    expect(container.querySelector('[data-collapse-archived-tail="true"]')).toBeNull()
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' })
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true })

    await act(async () => {
      handle.dispose()
    })
  })
})

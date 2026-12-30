// @vitest-environment jsdom
import type { HomeDisplayCatalog } from './listingContracts'
import { createHomeUiStore } from '@features/home/store/homeUiStoreCore'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_ROOT_ID,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
} from './listingContracts'
import { mountCommissionListHydration } from './mountCommissionListHydration'

const mockState = vi.hoisted(() => ({
  hydrateRoot: vi.fn(),
  realHydrateRoot: null as typeof import('react-dom/client').hydrateRoot | null,
}))

vi.mock('react-dom/client', async () => {
  const actual = await vi.importActual<typeof import('react-dom/client')>('react-dom/client')
  mockState.realHydrateRoot = actual.hydrateRoot
  return {
    ...actual,
    hydrateRoot: (...args: Parameters<typeof actual.hydrateRoot>) => mockState.hydrateRoot(...args),
  }
})

const CATALOG_VERSION = 'v1-sync-err'

function createMinimalCatalog(): HomeDisplayCatalog {
  return {
    schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
    catalogVersion: CATALOG_VERSION,
    openingPlatePublicIds: [],
    openingPlatePublicId: null,
    commissions: [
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
        partNumber: null,
        description: '',
        links: {
          mainLinks: [],
          designLink: null,
          hasPublishedLinks: false,
        },
        image: null,
      },
    ],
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
          commissionPublicIds: ['11111111-1111-4111-8111-111111111111'],
          totalCommissions: 1,
        },
      ],
      archivedCharacterSections: [],
      timelineSections: [
        {
          kind: 'timeline',
          sectionId: 'timeline-year-2025',
          titleId: 'title-timeline-year-2025',
          sectionHash: '#timeline-year-2025',
          titleHash: '#title-timeline-year-2025',
          displayName: '2025',
          yearKey: '2025',
          commissionPublicIds: ['11111111-1111-4111-8111-111111111111'],
          totalCommissions: 1,
        },
      ],
      archivedCharacterCount: 0,
      archivedCommissionCount: 0,
      totalPublicCommissions: 1,
      totalDatedCommissions: 1,
      openingPlateCandidates: ['11111111-1111-4111-8111-111111111111'],
      imagePriority: {
        character: {
          priorityPublicId: '11111111-1111-4111-8111-111111111111',
          eagerPublicId: null,
        },
        timeline: {
          priorityPublicId: '11111111-1111-4111-8111-111111111111',
          eagerPublicId: null,
        },
      },
    },
  }
}

function mountMatchingContainer(): HTMLElement {
  const container = document.createElement('div')
  container.id = COMMISSION_LIST_ROOT_ID
  container.dataset.catalogVersion = CATALOG_VERSION
  container.dataset.catalogSchemaVersion = String(HOME_DISPLAY_CATALOG_SCHEMA_VERSION)
  container.dataset.initialLocale = 'en'
  container.dataset.initialViewMode = 'character'
  container.innerHTML = `
    <div data-commission-view-panel="character" data-archived-visibility="hidden">
      <section id="alice" data-character-section="true">
        <article
          id="alice-1111111"
          data-commission-entry="true"
          data-commission-public-id="11111111-1111-4111-8111-111111111111"
          data-commission-search-key="alice::11111111-1111-4111-8111-111111111111"
        ></article>
      </section>
    </div>
  `
  document.body.append(container)
  return container
}

describe('mountCommissionListHydration startTransition error handling', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    mockState.hydrateRoot.mockImplementation((...args: Parameters<typeof import('react-dom/client').hydrateRoot>) => {
      if (!mockState.realHydrateRoot)
        throw new Error('realHydrateRoot not initialized')
      return mockState.realHydrateRoot(...args)
    })
  })

  afterEach(() => {
    mockState.hydrateRoot.mockImplementation((...args: Parameters<typeof import('react-dom/client').hydrateRoot>) => {
      if (!mockState.realHydrateRoot)
        throw new Error('realHydrateRoot not initialized')
      return mockState.realHydrateRoot(...args)
    })
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('catches synchronous hydrateRoot throws inside startTransition and marks hydration failed', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = createHomeUiStore()
    const container = mountMatchingContainer()
    const boom = new Error('sync hydrate boom')
    mockState.hydrateRoot.mockImplementation(() => {
      throw boom
    })

    const result = await mountCommissionListHydration({
      container,
      store,
      catalog: createMinimalCatalog(),
    })

    expect(result.hydrated).toBe(false)
    expect(result.reason).toBe('hydration-failed')
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
    expect(store.getSnapshot().listHydrationStatus).toBe('failed')
    expect(errorSpy).toHaveBeenCalledWith('[listing] React hydration failed', boom)
  })

  it('marks hydration failed if hydrateRoot does not return a React root inside startTransition', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = createHomeUiStore()
    const container = mountMatchingContainer()
    mockState.hydrateRoot.mockReturnValue(null)

    const result = await mountCommissionListHydration({
      container,
      store,
      catalog: createMinimalCatalog(),
    })

    expect(result.hydrated).toBe(false)
    expect(result.reason).toBe('hydration-failed')
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
    expect(store.getSnapshot().listHydrationStatus).toBe('failed')
    expect(errorSpy).toHaveBeenCalledOnce()
  })
})

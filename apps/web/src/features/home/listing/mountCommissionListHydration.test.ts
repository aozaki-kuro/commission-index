// @vitest-environment jsdom
import { createHomeUiStore } from '@features/home/store/homeUiStoreCore'
import { createMinimalCatalog } from '@features/home/testUtils'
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

function mountMatchingContainer(): HTMLElement {
  const container = document.createElement('div')
  container.id = COMMISSION_LIST_ROOT_ID
  container.dataset.catalogVersion = CATALOG_VERSION
  container.dataset.catalogSchemaVersion = String(HOME_DISPLAY_CATALOG_SCHEMA_VERSION)
  container.dataset.initialLocale = 'en'
  container.dataset.initialViewMode = 'character'
  container.innerHTML = `<div data-commission-view-panel="character" data-archived-visibility="hidden"><section id="alice" data-character-section="true"><article id="alice-1111111" data-commission-entry="true" data-commission-public-id="11111111-1111-4111-8111-111111111111" data-commission-search-key="alice::11111111-1111-4111-8111-111111111111"></article></section></div>`
  document.body.append(container)
  return container
}

describe('mountCommissionListHydration startTransition error handling', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    mockState.hydrateRoot.mockImplementation((...args: Parameters<typeof import('react-dom/client').hydrateRoot>) =>
      mockState.realHydrateRoot!(...args))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it.each([
    [
      'throws synchronously',
      () => { throw new Error('sync hydrate boom') },
    ],
    [
      'returns null',
      () => null,
    ],
  ])('marks hydration failed when hydrateRoot %s inside startTransition', async (_label, impl) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = createHomeUiStore()
    const container = mountMatchingContainer()
    mockState.hydrateRoot.mockImplementation(impl)

    const result = await mountCommissionListHydration({
      container,
      store,
      catalog: createMinimalCatalog(CATALOG_VERSION),
    })

    expect(result.hydrated).toBe(false)
    expect(result.reason).toBe('hydration-failed')
    expect(container.getAttribute(COMMISSION_LIST_HYDRATED_ATTR)).toBe('failed')
    expect(store.getSnapshot().listHydrationStatus).toBe('failed')
    expect(errorSpy).toHaveBeenCalledOnce()
  })
})

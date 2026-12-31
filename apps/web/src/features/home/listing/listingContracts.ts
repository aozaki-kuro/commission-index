import type { WebLocale } from '@config/locales'
import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { HomeUiState, HomeUiStore, HomeViewMode } from '@features/home/store/homeUiStoreCore'
import type {
  DerivedCommissionPresentation,
  ListingViewMode,
} from '@lib/home/listingDisplayModel'
import type { ListHydrationStatus } from './listingConstants'
import { getHomeRoutePathname } from '@lib/navigation/homeLocation'

export {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_HYDRATED_ATTR,
  COMMISSION_LIST_RETRY_EVENT,
  COMMISSION_LIST_ROOT_ID,
  COMMISSION_LIST_ROOT_SELECTOR,
  HOME_PENDING_INTEREST_MEMORY_KEY,
  type ListHydrationStatus,
  OPENING_PLATE_LAST_SLOT_STORAGE_KEY,
  OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY,
  OPENING_PLATE_ROOT_ID,
  OPENING_PLATE_ROOT_SELECTOR,
  OPENING_PLATE_SLOT_ATTR,
  OPENING_PLATE_SLOT_CLASS,
} from './listingConstants'

export type CommissionPresentation = DerivedCommissionPresentation

export {
  type CharacterNames,
  type CommissionDisplayLink,
  type CommissionDisplayLinks,
  type CommissionDisplayModel,
  deriveCommissionPresentation,
  type DerivedCommissionPresentation,
  deriveListingResult,
  getHomeDisplayCatalogPath,
  HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
  type HomeDisplayCatalog,
  indexCommissionsByPublicId,
  isValidHomeDisplayCatalog,
  type ListingProjection,
  type ListingResult,
  type ListingSectionProjection,
  type ListingViewImagePriority,
  type ListingViewMode,
  MAX_OPENING_PLATE_POOL_SIZE,
  type OptimizedImageDescriptor,
  type ResolvedListingAnchor,
  resolveListingAnchor,
} from '@lib/home/listingDisplayModel'

export interface CommissionListCommittedDetail {
  readonly viewMode: ListingViewMode
  readonly archivedVisible: boolean
  readonly hasActiveSearch: boolean
  readonly locale: WebLocale
}

export function syncStoreListHydrationStatus(
  store: HomeUiStore,
  status: ListHydrationStatus,
): void {
  const storeWithSetter = store as HomeUiStore & {
    setListHydrationStatus?: (next: ListHydrationStatus) => void
  }
  if (typeof storeWithSetter.setListHydrationStatus === 'function') {
    storeWithSetter.setListHydrationStatus(status)
    return
  }
  store.patch({ listHydrationStatus: status } as Partial<HomeUiState>)
}

export interface HomeUiListingSlice {
  readonly locale: WebLocale
  readonly localeMessages: HomeLocaleMessages | null
  readonly viewMode: ListingViewMode
  readonly archivedVisible: boolean
  readonly matchedPublicIds: ReadonlySet<string> | null
  readonly visibleSectionIds: ReadonlySet<string> | null
  readonly hasActiveSearch: boolean
  readonly hiddenArchivedMatchedCount: number
}

export interface HiddenHashTargetNoticeCopy {
  readonly message: string
  readonly clearActionLabel: string
}

const HIDDEN_HASH_NOTICE_COPY: Record<WebLocale, HiddenHashTargetNoticeCopy> = {
  'en': {
    message: 'This link points to content outside your search results.',
    clearActionLabel: 'Clear search',
  },
  'zh-tw': {
    message: '這個連結的內容不在目前的搜尋結果中。',
    clearActionLabel: '清除搜尋',
  },
  'ja': {
    message: 'リンク先は現在の検索結果に含まれていません。',
    clearActionLabel: '検索をクリア',
  },
}

export function getHiddenHashNoticeCopy(locale: WebLocale): HiddenHashTargetNoticeCopy {
  return HIDDEN_HASH_NOTICE_COPY[locale]
}

export function buildCharacterSectionLinkHref(
  locale: WebLocale,
  viewMode: ListingViewMode,
  characterSectionId: string,
): string {
  if (viewMode === 'timeline') {
    return `${getHomeRoutePathname(locale, 'character')}#${characterSectionId}`
  }
  return `#${characterSectionId}`
}

export function fromStoreViewMode(mode: HomeViewMode): ListingViewMode {
  return mode === 'date'
    ? 'timeline'
    : 'character'
}

export function toStoreViewMode(mode: ListingViewMode): HomeViewMode {
  return mode === 'timeline'
    ? 'date'
    : 'character'
}

export function readHomeUiListingSlice(state: HomeUiState): HomeUiListingSlice {
  return {
    locale: state.locale,
    localeMessages: state.localeMessages,
    viewMode: fromStoreViewMode(state.viewMode),
    archivedVisible: state.archivedVisible,
    matchedPublicIds: state.matchedPublicIds,
    visibleSectionIds: state.visibleSectionIds,
    hasActiveSearch: state.hasActiveSearch,
    hiddenArchivedMatchedCount: state.hiddenArchivedMatchedCount,
  }
}

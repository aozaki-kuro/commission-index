import type {
  SearchEntryLike,
  SearchIndexLike,
  SearchSuggestionAliasGroup,
  Suggestion,
  SuggestionEntryLike,
} from '@lib/search/index'
import { ARCHIVED_CONTAINER_SELECTOR } from '@features/home/commission/archivedCharactersState'
import {
  buildRelatedSuggestionTermsMap,
  collectSuggestions,
  computeFeaturedKeywordChips,
  createSearchIndex,
  parseSuggestionRows,
} from '@lib/search/index'

export { buildRelatedSuggestionTermsMap, computeFeaturedKeywordChips }
export type { SearchSuggestionAliasGroup }

export type Entry = SearchEntryLike
  & SuggestionEntryLike & {
    element?: HTMLElement
    sectionId?: string
    domKey?: string
  }

export interface Section {
  id: string
  element: HTMLElement
  status: 'active' | 'archived' | undefined
}

export type SearchIndex = SearchIndexLike<Entry> & {
  entryById: Map<number, Entry>
  hiddenEntryIds: Set<number>
  sections: Section[]
  archivedDivider: HTMLElement | null
  archivedPlaceholder: HTMLElement | null
  suggestions: Suggestion[]
  visibleEntriesCount: number
  visibleEntryIds: Set<number>
}

export interface CommissionSearchEntrySource {
  id: number
  publicId?: string
  domKey: string
  searchText: string
  searchSuggest?: string
}

const externalEntryCache = new WeakMap<CommissionSearchEntrySource[], Entry[]>()
const stableEntryDerivedStateCache = new WeakMap<
  Entry[],
  {
    entryById: Map<number, Entry>
    suggestions: Suggestion[]
  }
>()

function getCachedExternalEntries(externalEntries: CommissionSearchEntrySource[]) {
  const cached = externalEntryCache.get(externalEntries)
  if (cached)
    return cached

  const nextEntries: Entry[] = externalEntries.map(entry => ({
    id: entry.id,
    domKey: entry.domKey,
    searchText: entry.searchText.toLowerCase(),
    suggestionRows: parseSuggestionRows(entry.searchSuggest ?? ''),
  }))

  externalEntryCache.set(externalEntries, nextEntries)
  return nextEntries
}

function getStableEntryDerivedState(entries: Entry[]) {
  const cached = stableEntryDerivedStateCache.get(entries)
  if (cached)
    return cached

  const next = {
    entryById: new Map(entries.map(entry => [entry.id, entry])),
    suggestions: collectSuggestions(entries),
  }

  stableEntryDerivedStateCache.set(entries, next)
  return next
}

export function createEmptySearchIndex(): SearchIndex {
  return {
    entries: [],
    entryById: new Map(),
    hiddenEntryIds: new Set<number>(),
    sections: [],
    archivedDivider: null,
    archivedPlaceholder: null,
    allIds: new Set<number>(),
    suggestions: [],
    fuse: null,
    visibleEntriesCount: 0,
    visibleEntryIds: new Set<number>(),
  }
}

function collectVisibilityMetrics(entries: Entry[], collapsedArchivedContainer: HTMLElement | null) {
  const visibleEntryIds = new Set<number>()
  const hiddenEntryIds = new Set<number>()
  let visibleEntriesCount = 0

  for (const entry of entries) {
    // Collapsed archived entries stay in the DOM so search can keep filtering them, but they are not
    // on screen: they count as hidden matches for the "load archived" notice.
    if (entry.element && !collapsedArchivedContainer?.contains(entry.element)) {
      visibleEntryIds.add(entry.id)
      visibleEntriesCount += 1
      continue
    }

    hiddenEntryIds.add(entry.id)
  }

  return { hiddenEntryIds, visibleEntriesCount, visibleEntryIds }
}

function finalizeSearchIndex(entries: Entry[], {
  sections = [],
  archivedDivider = null,
  archivedPlaceholder = null,
  collapsedArchivedContainer = null,
}: {
  sections?: Section[]
  archivedDivider?: HTMLElement | null
  archivedPlaceholder?: HTMLElement | null
  collapsedArchivedContainer?: HTMLElement | null
} = {}): SearchIndex {
  const { entryById, suggestions } = getStableEntryDerivedState(entries)

  return {
    ...createSearchIndex(entries),
    ...collectVisibilityMetrics(entries, collapsedArchivedContainer),
    entryById,
    sections,
    archivedDivider,
    archivedPlaceholder,
    suggestions,
  }
}

export function getDisplayMetrics({
  searchIndex,
  matchedIds,
  hasQuery,
  mode,
  archivedVisible,
}: {
  searchIndex: SearchIndex
  matchedIds: Set<number>
  hasQuery: boolean
  mode: 'character' | 'timeline'
  archivedVisible: boolean
}) {
  const { hiddenEntryIds, visibleEntriesCount, visibleEntryIds } = searchIndex
  if (!hasQuery) {
    return {
      visibleEntriesCount,
      visibleMatchedCount: visibleEntriesCount,
      hiddenArchivedMatchedCount: 0,
    }
  }

  let visibleMatchedCount = 0
  let hiddenArchivedMatchedCount = 0
  const canHaveHiddenArchivedMatches = mode === 'character' && !archivedVisible

  for (const id of matchedIds) {
    if (visibleEntryIds.has(id)) {
      visibleMatchedCount += 1
      continue
    }

    if (canHaveHiddenArchivedMatches && hiddenEntryIds.has(id)) {
      hiddenArchivedMatchedCount += 1
    }
  }

  return {
    visibleEntriesCount,
    visibleMatchedCount,
    hiddenArchivedMatchedCount,
  }
}

function getActiveCommissionViewRoot(viewMode: 'character' | 'timeline'): ParentNode | Document {
  if (typeof window === 'undefined')
    return document

  const activeSelector = `[data-commission-view-panel="${viewMode}"][data-commission-view-active="true"]`
  const panelSelector = `[data-commission-view-panel="${viewMode}"]`

  return (
    document.querySelector<HTMLElement>(activeSelector)
    ?? document.querySelector<HTMLElement>(panelSelector)
    ?? document
  )
}

function getDomSearchContext(viewMode: 'character' | 'timeline') {
  if (typeof window === 'undefined') {
    return {
      domEntries: [] as Array<{ element: HTMLElement, sectionId?: string, domKey?: string }>,
      sections: [] as Section[],
      archivedDivider: null as HTMLElement | null,
      archivedPlaceholder: null as HTMLElement | null,
      collapsedArchivedContainer: null as HTMLElement | null,
    }
  }

  const root = getActiveCommissionViewRoot(viewMode)
  const domEntries = Array.from(root.querySelectorAll<HTMLElement>('[data-commission-entry="true"]'), element => ({
    element,
    sectionId: element.dataset.characterSectionId,
    domKey: element.dataset.commissionSearchKey,
  }))

  const sections = Array.from(root.querySelectorAll<HTMLElement>('[data-character-section="true"]'), element => ({
    id: element.id,
    element,
    status: element.dataset.characterStatus as 'active' | 'archived' | undefined,
  }))

  const archivedDivider = root.querySelector<HTMLElement>('[data-archived-divider="true"]')
  const archivedPlaceholder = root.querySelector<HTMLElement>('[data-archived-sections-placeholder="true"]')
  const archivedContainer = root.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
  const collapsedArchivedContainer = archivedContainer?.classList.contains('hidden')
    ? archivedContainer
    : null

  return {
    domEntries,
    sections,
    archivedDivider,
    archivedPlaceholder,
    collapsedArchivedContainer,
  }
}

export function buildSearchIndex(viewMode: 'character' | 'timeline', externalEntries?: CommissionSearchEntrySource[], options?: {
  skipDomContext?: boolean
}): SearchIndex {
  if (typeof window === 'undefined')
    return createEmptySearchIndex()

  const shouldSkipDomContext = options?.skipDomContext === true
  const domContext = shouldSkipDomContext
    ? {
        domEntries: [] as Array<{ element: HTMLElement, sectionId?: string, domKey?: string }>,
        sections: [] as Section[],
        archivedDivider: null as HTMLElement | null,
        archivedPlaceholder: null as HTMLElement | null,
        collapsedArchivedContainer: null as HTMLElement | null,
      }
    : getDomSearchContext(viewMode)
  const { domEntries, sections, archivedDivider, archivedPlaceholder, collapsedArchivedContainer } = domContext

  if (externalEntries) {
    const domEntryByKey = new Map(
      domEntries
        .filter(entry => Boolean(entry.domKey))
        .map(entry => [entry.domKey as string, entry] as const),
    )

    const entries = getCachedExternalEntries(externalEntries)
    for (const entry of entries) {
      const domEntry = domEntryByKey.get(entry.domKey ?? '')
      entry.element = domEntry?.element
      entry.sectionId = domEntry?.sectionId
    }

    return finalizeSearchIndex(entries, {
      sections,
      archivedDivider,
      archivedPlaceholder,
      collapsedArchivedContainer,
    })
  }

  const entries = domEntries.map(({ element, sectionId, domKey }, id) => ({
    suggestionRows: parseSuggestionRows(element.dataset.searchSuggest ?? ''),
    id,
    element,
    sectionId,
    domKey,
    searchText: (element.dataset.searchText ?? '').toLowerCase(),
  }))

  return finalizeSearchIndex(entries, {
    sections,
    archivedDivider,
    archivedPlaceholder,
    collapsedArchivedContainer,
  })
}

// @vitest-environment jsdom
import { resolveHomeSearchControls } from '@features/home/i18n/homeSearchControls'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSearchIndex, computeFeaturedKeywordChips } from './commissionSearchIndex'
import { computeSearchModel, getDomSnapshotKeyForMode, markAutoShowArchivedDone, resetModelState } from './commissionSearchModel'

vi.mock('@lib/analytics/track', () => ({
  trackRybbitEvent: vi.fn(),
}))

const controls = resolveHomeSearchControls('en')

describe('commissionSearchModel and index', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    resetModelState()
  })

  it('computes stable DOM snapshot keys across view modes and archived visibility', () => {
    expect(getDomSnapshotKeyForMode({ mode: 'character', archivedVisible: false })).toBe('character:archived-hidden')
    expect(getDomSnapshotKeyForMode({ mode: 'character', archivedVisible: true })).toBe('character:archived-visible')
    expect(getDomSnapshotKeyForMode({ mode: 'timeline', archivedVisible: false })).toBe('timeline')
  })

  it('counts visible vs hidden archived matches and flags auto-show only for complete queries', () => {
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <section data-character-section="true" id="alpha">
          <article data-commission-entry="true" data-character-section-id="alpha" data-commission-search-key="a1" data-search-text="alpha summer" data-search-suggest="Character\tAlpha\nKeyword\tSummer"></article>
        </section>
        <div data-archived-sections-container="true" class="hidden">
          <section data-character-section="true" data-character-status="archived" id="beta">
            <article data-commission-entry="true" data-character-section-id="beta" data-commission-search-key="b1" data-search-text="beta winter" data-search-suggest="Character\tBeta\nKeyword\tWinter"></article>
          </section>
        </div>
      </div>
    `

    const partialArchived = computeSearchModel({
      query: 'wint',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: undefined,
      isIndexReady: true,
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(partialArchived.visibleMatchedCount).toBe(0)
    expect(partialArchived.hiddenArchivedMatchedCount).toBe(1)
    expect(partialArchived.shouldAutoShowArchived).toBe(false)

    const exactArchived = computeSearchModel({
      query: 'Winter',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: undefined,
      isIndexReady: true,
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(exactArchived.hiddenArchivedMatchedCount).toBe(1)
    expect(exactArchived.shouldAutoShowArchived).toBe(true)
    expect(exactArchived.shouldShowHiddenArchivedNotice).toBe(true)

    // Once auto-shown for a query, collapsing archived keeps it collapsed for the same query
    // while still allowing a shared URL or a different complete query to auto-show archived.
    markAutoShowArchivedDone('Winter')
    const afterManualCollapse = computeSearchModel({
      query: 'Winter',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: undefined,
      isIndexReady: true,
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'input',
    })
    expect(afterManualCollapse.shouldAutoShowArchived).toBe(false)

    const urlArchived = computeSearchModel({
      query: 'wint',
      mode: 'character',
      panelState: { archivedVisible: false },
      externalEntries: undefined,
      isIndexReady: true,
      shouldWarmFuse: false,
      isSuggestionPanelDismissed: false,
      controls,
      suggestionAliasGroups: [],
      querySource: 'url_query',
    })
    expect(urlArchived.shouldAutoShowArchived).toBe(true)
  })

  it('rebinds external entries cleanly without copying cached state when DOM panel changes', () => {
    const externalEntries = [
      {
        id: 0,
        domKey: 'first',
        searchText: 'alpha',
        searchSuggest: 'Character\tAlpha',
      },
      {
        id: 1,
        domKey: 'second',
        searchText: 'beta',
        searchSuggest: 'Character\tBeta',
      },
    ]
    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <section data-character-section="true" id="alpha">
          <article data-commission-entry="true" data-character-section-id="alpha" data-commission-search-key="first"></article>
        </section>
      </div>
    `
    const first = buildSearchIndex('character', externalEntries)

    document.body.innerHTML = `
      <div data-commission-view-panel="character" data-commission-view-active="true">
        <section data-character-section="true" id="beta">
          <article data-commission-entry="true" data-character-section-id="beta" data-commission-search-key="second"></article>
        </section>
      </div>
    `
    const second = buildSearchIndex('character', externalEntries)

    expect(second.entries).toBe(first.entries)
    expect(second.entries[0].element).toBeUndefined()
    expect(second.entries[1].sectionId).toBe('beta')
  })

  it('computes featured keyword chips collapsing aliases and capping at 6 items', () => {
    expect(computeFeaturedKeywordChips([], [])).toEqual([])
    expect(
      computeFeaturedKeywordChips(
        [
          'Sailor Uniform',
          'Rooftop',
          '水手服',
          'Orchard',
        ],
        [
          {
            term: 'Sailor Uniform',
            aliases: ['水手服'],
          },
        ],
      ),
    ).toHaveLength(3)
    expect(
      computeFeaturedKeywordChips([
        'k1',
        'k2',
        'k3',
        'k4',
        'k5',
        'k6',
        'k7',
        'k8',
      ], []),
    ).toHaveLength(6)
  })
})

import type { CharacterNavItem, SearchSuggestionAliasGroup } from '@commission-index/domain'
import type { BrowseTermCount } from '@lib/home/keywordBrowseGroups'
import type { HomeUpdateSummary } from '@lib/home/updateSummary'
import type { SitePayload } from '@lib/sitePayload'
import { buildCommissionTimeline } from '@commission-index/domain'
import { cachedOutsideDev } from '@data/cachedOutsideDev'
import {
  getCommissionData,
  getCommissionDataMap,
  getPublicCharacterRecordMap,
  getPublicCharacterRecords,
} from '@data/commissionData'
import { buildCharacterStatus } from '@data/commissionStatus'
import { getCreatorAliases } from '@data/creatorAliases'
import { getGeneratedFactSourceContent } from '@data/generatedFactSource'
import { getKeywordAliases } from '@data/keywordAliases'
import { buildCharacterNavItems } from '@lib/characters/nav'
import { buildTagBrowseTerms } from '@lib/home/keywordBrowseGroups'
import { normalizeOpeningPlatePublicIds } from '@lib/home/listingDisplayModel'
import { buildHomeUpdateSummary } from '@lib/home/updateSummary'
import { listMissingSourceImages } from '@lib/images/sourceImageRegistry'

export interface HomePageSharedData {
  payload: SitePayload
  activeCharacterNavItems: CharacterNavItem[]
  archivedCharacterNavItems: CharacterNavItem[]
  homeUpdateSummary: HomeUpdateSummary
  suggestionAliasGroups: SearchSuggestionAliasGroup[]
  tagBrowseItems: BrowseTermCount[]
  missingSourceImages: string[]
}

function loadSitePayload(): SitePayload {
  const characterRecords = getPublicCharacterRecords()
  const characterRecordMap = getPublicCharacterRecordMap()
  const commissionData = getCommissionData()
  const commissionMap = getCommissionDataMap()
  const characterStatus = buildCharacterStatus(characterRecords)
  const { groups: timelineGroups, navItems: monthNavItems } = buildCommissionTimeline(commissionMap)
  const factSource = getGeneratedFactSourceContent()
  const openingPlatePublicIds = normalizeOpeningPlatePublicIds(
    factSource.openingPlatePublicIds,
    factSource.openingPlatePublicId,
  )
  const openingPlatePublicId = openingPlatePublicIds[0] ?? null

  return {
    characterRecords,
    characterRecordMap,
    commissionData,
    commissionMap,
    characterStatus,
    creatorAliases: getCreatorAliases(),
    timelineGroups,
    monthNavItems,
    activeCharacterIds: characterStatus.active.map(item => item.id),
    activeCharacterNames: characterStatus.active.map(item => item.name),
    openingPlatePublicIds,
    openingPlatePublicId,
  }
}

export const buildSitePayload: () => SitePayload = cachedOutsideDev(loadSitePayload)

function loadHomePageSharedData(): HomePageSharedData {
  const payload = buildSitePayload()
  const homeUpdateSummary = buildHomeUpdateSummary(payload.characterRecords, payload.activeCharacterIds)
  const keywordAliases = getKeywordAliases()
  // Strictly exclude characters from suggestionAliasGroups so Find dropdown character rows
  // never render parenthetical dual-language relatedTerms.
  const suggestionAliasGroups: SearchSuggestionAliasGroup[] = [
    ...payload.creatorAliases.map(row => ({
      term: row.creatorName,
      aliases: row.aliases,
    })),
    ...keywordAliases.map(row => ({
      term: row.baseKeyword,
      aliases: row.aliases,
    })),
  ]

  const orderedCharacters = [
    ...payload.characterStatus.active,
    ...payload.characterStatus.archived,
  ].flatMap((item) => {
    const character = payload.characterRecordMap.get(item.id)
    return character
      ? [character]
      : []
  })
  const tagBrowseItems = buildTagBrowseTerms(
    orderedCharacters,
    keywordAliases,
  )
  const commissions = payload.characterRecords.flatMap(character => character.commissions)
  const missingSourceImages = listMissingSourceImages(commissions)

  return {
    payload,
    activeCharacterNavItems: buildCharacterNavItems(payload.characterStatus.active),
    archivedCharacterNavItems: buildCharacterNavItems(payload.characterStatus.archived),
    homeUpdateSummary,
    suggestionAliasGroups,
    tagBrowseItems,
    missingSourceImages,
  }
}

/** Locale-independent home page data, computed once per build across all locale pages. */
export const getHomePageSharedData: () => HomePageSharedData = cachedOutsideDev(loadHomePageSharedData)

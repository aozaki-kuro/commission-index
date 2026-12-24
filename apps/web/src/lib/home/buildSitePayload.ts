import type { CharacterNavItem, SearchSuggestionAliasGroup } from '@commission-index/domain'
import type { KeywordBrowseGroup } from '@lib/home/keywordBrowseGroups'
import type { HomeUpdateSummary } from '@lib/home/updateSummary'
import type { SitePayload } from '@lib/sitePayload'
import { buildCommissionTimeline } from '@commission-index/domain'
import { cachedOutsideDev } from '@data/cachedOutsideDev'
import { getCharacterAliases } from '@data/characterAliases'
import { getCommissionData, getCommissionDataMap } from '@data/commissionData'
import { getCharacterRecords } from '@data/commissionRecords'
import { buildCharacterStatus } from '@data/commissionStatus'
import { getCreatorAliases } from '@data/creatorAliases'
import { getHomeFeaturedSearchKeywords } from '@data/homeFeaturedSearchKeywords'
import { getKeywordAliases } from '@data/keywordAliases'
import { buildCharacterNavItems } from '@lib/characters/nav'
import { buildCreatorBrowseTerms, buildKeywordBrowseGroups } from '@lib/home/keywordBrowseGroups'
import { buildHomeUpdateSummary } from '@lib/home/updateSummary'
import { listMissingSourceImages, resolveSourceImageByCommissionId } from '@lib/images/sourceImageRegistry'

export interface HomePageSharedData {
  payload: SitePayload
  activeCharacterNavItems: CharacterNavItem[]
  archivedCharacterNavItems: CharacterNavItem[]
  homeUpdateSummary: HomeUpdateSummary
  featuredSearchKeywords: string[]
  suggestionAliasGroups: SearchSuggestionAliasGroup[]
  keywordBrowseGroups: KeywordBrowseGroup[]
  activeCharacterNameSet: Set<string>
  keywordBrowseCreators: string[]
  missingSourceImages: string[]
  firstVisibleActiveIndex: number
  firstSourceImage: ImageMetadata | null
}

function loadSitePayload(): SitePayload {
  const records = getCharacterRecords()
  const commissionData = getCommissionData()
  const commissionMap = getCommissionDataMap()
  const characterStatus = buildCharacterStatus(records)
  const { groups: timelineGroups, navItems: monthNavItems } = buildCommissionTimeline(commissionMap)

  return {
    commissionData,
    commissionMap,
    characterStatus,
    creatorAliases: getCreatorAliases(),
    timelineGroups,
    monthNavItems,
    activeCharacterNames: characterStatus.active.map(item => item.DisplayName),
  }
}

export const buildSitePayload: () => SitePayload = cachedOutsideDev(loadSitePayload)

function loadHomePageSharedData(): HomePageSharedData {
  const payload = buildSitePayload()
  const { commissionMap } = payload
  const homeUpdateSummary = buildHomeUpdateSummary(payload.commissionData, payload.activeCharacterNames)
  const featuredSearchKeywords = getHomeFeaturedSearchKeywords()
  const characterAliases = getCharacterAliases()
  const keywordAliases = getKeywordAliases()
  const suggestionAliasGroups: SearchSuggestionAliasGroup[] = [
    ...characterAliases.map(row => ({
      term: row.characterName,
      aliases: row.aliases,
    })),
    ...payload.creatorAliases.map(row => ({
      term: row.creatorName,
      aliases: row.aliases,
    })),
    ...keywordAliases.map(row => ({
      term: row.baseKeyword,
      aliases: row.aliases,
    })),
  ]

  // Sidebar order and sections: active characters first, then archived. Built in one pass so a co-appearance tag
  // can name a character from either section.
  const keywordBrowseGroups = buildKeywordBrowseGroups(
    [
      ...payload.characterStatus.active,
      ...payload.characterStatus.archived,
    ].flatMap((item) => {
      const character = commissionMap.get(item.DisplayName)
      return character
        ? [character]
        : []
    }),
    keywordAliases,
    characterAliases,
  )
  const activeCharacterNameSet = new Set(payload.activeCharacterNames)
  const keywordBrowseCreators = buildCreatorBrowseTerms(payload.commissionData)
  const commissions = payload.commissionData.flatMap(character => character.Commissions)
  const missingSourceImages = listMissingSourceImages(commissions)

  const firstVisibleActiveIndex = payload.characterStatus.active.findIndex(
    item => (commissionMap.get(item.DisplayName)?.Commissions?.length ?? 0) > 0,
  )
  const firstCharacterName = firstVisibleActiveIndex >= 0
    ? payload.characterStatus.active[firstVisibleActiveIndex]?.DisplayName
    : undefined
  const firstCommission = firstCharacterName
    ? commissionMap.get(firstCharacterName)?.Commissions?.[0]
    : undefined
  const firstSourceImage = firstCommission
    ? resolveSourceImageByCommissionId(firstCommission.id)
    : null

  return {
    payload,
    activeCharacterNavItems: buildCharacterNavItems(payload.characterStatus.active),
    archivedCharacterNavItems: buildCharacterNavItems(payload.characterStatus.archived),
    homeUpdateSummary,
    featuredSearchKeywords,
    suggestionAliasGroups,
    keywordBrowseGroups,
    activeCharacterNameSet,
    keywordBrowseCreators,
    missingSourceImages,
    firstVisibleActiveIndex,
    firstSourceImage,
  }
}

/** Locale-independent home page data, computed once per build across all locale pages. */
export const getHomePageSharedData: () => HomePageSharedData = cachedOutsideDev(loadHomePageSharedData)

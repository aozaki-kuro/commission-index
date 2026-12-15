import type { TimelineYearGroup } from '@commission-index/domain'
import type { Props } from '@data/types'
import type { CharacterNavItem } from '@lib/characters/nav'
import { buildCreatorAliasesMap } from '@commission-index/domain'

export { buildCreatorAliasesMap }

export interface CharacterDisplay {
  DisplayName: string
}

export interface CharacterStatusPayload {
  active: CharacterDisplay[]
  archived: CharacterDisplay[]
}

export interface CreatorAliasPayload {
  creatorName: string
  aliases: string[]
}

export interface SitePayload {
  commissionData: Props
  characterStatus: CharacterStatusPayload
  creatorAliases: CreatorAliasPayload[]
  timelineGroups: TimelineYearGroup[]
  monthNavItems: CharacterNavItem[]
  activeCharacterNames: string[]
}

export function buildCommissionDataMap(commissionData: Props) {
  return new Map(commissionData.map(character => [character.Character, character] as const))
}

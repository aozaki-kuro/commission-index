import type {
  CharacterCommissions,
  CharacterNavItem,
  CreatorAliasEntry,
  Props,
  TimelineYearGroup,
} from '@commission-index/domain'

export interface CharacterDisplay {
  DisplayName: string
}

export interface CharacterStatusPayload {
  active: CharacterDisplay[]
  archived: CharacterDisplay[]
}

export interface SitePayload {
  commissionData: Props
  commissionMap: Map<string, CharacterCommissions>
  characterStatus: CharacterStatusPayload
  creatorAliases: CreatorAliasEntry[]
  timelineGroups: TimelineYearGroup[]
  monthNavItems: CharacterNavItem[]
  activeCharacterNames: string[]
  openingPlatePublicIds?: readonly string[]
  openingPlatePublicId?: string | null
}

export function buildCommissionDataMap(commissionData: Props) {
  return new Map(commissionData.map(character => [character.Character, character] as const))
}

import type {
  CharacterCommissions,
  CharacterNavItem,
  CharacterRecord,
  CreatorAliasEntry,
  Props,
  TimelineYearGroup,
} from '@commission-index/domain'

export interface CharacterDisplay {
  readonly id: number
  readonly name: string
  readonly nameJa: string | null
  readonly nameZhTw: string | null
  readonly searchAliases: readonly string[]
}

export interface CharacterStatusPayload {
  active: CharacterDisplay[]
  archived: CharacterDisplay[]
}

export interface SitePayload {
  characterRecords: CharacterRecord[]
  characterRecordMap: Map<number, CharacterRecord>
  commissionData: Props
  commissionMap: Map<string, CharacterCommissions>
  characterStatus: CharacterStatusPayload
  creatorAliases: CreatorAliasEntry[]
  timelineGroups: TimelineYearGroup[]
  monthNavItems: CharacterNavItem[]
  activeCharacterIds: number[]
  activeCharacterNames: string[]
  openingPlatePublicIds?: readonly string[]
  openingPlatePublicId?: string | null
}

export function buildCharacterRecordMap(records: readonly CharacterRecord[]): Map<number, CharacterRecord> {
  return new Map(records.map(record => [record.id, record] as const))
}

export function buildCommissionDataMap(commissionData: Props) {
  return new Map(commissionData.map(character => [character.Character, character] as const))
}

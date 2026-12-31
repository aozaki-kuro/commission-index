import type { CharacterRecord } from '@commission-index/domain'
import type { CharacterNames } from '@lib/home/listingDisplayModel'
import {
  buildCommissionEntryAnchorIds,
  getCommissionEntryAnchorIdByCharacterId,
} from '@lib/characters/nav'
import {
  collectUniqueCommissions,
  flattenCharacterRecords,
} from '@lib/commissions'
import { formatCommissionDate } from '@lib/date/format'

export interface HomeUpdateEntry {
  key: string
  characterId: number
  character: string
  characterNames: CharacterNames
  href: string
  dateLabel: string
}

export interface HomeUpdateSummary {
  totalCommissions: number
  entries: HomeUpdateEntry[]
}

export const isMilestoneCommissionCount = (num: number): boolean => num > 0 && num % 50 === 0

export function buildHomeUpdateSummary(
  records: readonly CharacterRecord[],
  activeCharacterIds?: readonly number[],
): HomeUpdateSummary {
  const activeCharacterIdSet = activeCharacterIds
    ? new Set(activeCharacterIds)
    : null

  const totalCommissions = collectUniqueCommissions(flattenCharacterRecords(records)).length

  const latestEntries = flattenCharacterRecords(records, record => (
    activeCharacterIdSet
      ? activeCharacterIdSet.has(record.id)
      : record.status === 'active'
  ))
  const uniqueEntries = collectUniqueCommissions(latestEntries)
  const anchorIds = buildCommissionEntryAnchorIds(records)

  const entries = uniqueEntries.slice(0, 3).map(commission => ({
    key: commission.publicId,
    characterId: commission.characterId,
    character: commission.character,
    characterNames: {
      name: commission.character,
      nameJa: commission.characterNameJa,
      nameZhTw: commission.characterNameZhTw,
    },
    href: `#${anchorIds.get(commission.publicId) ?? getCommissionEntryAnchorIdByCharacterId(commission.characterId, commission.publicId, commission.character)}`,
    dateLabel: formatCommissionDate(commission.commissionDate),
  }))

  return {
    totalCommissions,
    entries,
  }
}

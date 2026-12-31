import type { CharacterCommissions, CharacterRecord, Commission, Props } from '@commission-index/domain'
import { sortCommissionsByDate } from '@commission-index/domain'

export { sortCommissionsByDate }

export type CommissionWithCharacter = Commission & {
  characterId?: number
  character: string
  characterNameJa?: string | null
  characterNameZhTw?: string | null
}

export type CommissionWithCharacterRecord = Commission & {
  characterId: number
  character: string
  characterNameJa: string | null
  characterNameZhTw: string | null
}

/**
 * Filter out hidden commissions to speed up builds.
 */
export function filterHiddenCommissions(data: Props): Props {
  return data.map(characterData => ({
    ...characterData,
    Commissions: characterData.Commissions.filter(c => !c.Hidden),
  }))
}

/**
 * Merge legacy series while keeping independent works separate.
 */
function mergePartsAndPreviews<T extends Commission>(commissions: T[]): Map<string, T> {
  const commissionMap = new Map<string, T>()
  const legacySeries = new Map<string, T[]>()

  for (const commission of commissions) {
    if (!commission.seriesKey) {
      commissionMap.set(`commission:${commission.publicId}`, commission)
      continue
    }

    const series = legacySeries.get(commission.seriesKey) ?? []
    series.push(commission)
    legacySeries.set(commission.seriesKey, series)
  }

  for (const [seriesKey, series] of legacySeries) {
    const parts = series.filter(commission => commission.partNumber != null)
    const previews = series.filter(commission => commission.legacySeriesKind === 'preview')

    if (parts.length > 0) {
      for (const commission of series.filter(commission => !isLegacyPreview(commission))) {
        commissionMap.set(`commission:${commission.publicId}`, commission)
      }
      continue
    }

    if (previews.length === 0) {
      for (const commission of series) {
        commissionMap.set(`commission:${commission.publicId}`, commission)
      }
      continue
    }

    commissionMap.set(`legacy:${seriesKey}`, selectLegacySeriesWinner(series))
  }

  return commissionMap
}

function isLegacyPreview(commission: Commission) {
  return commission.legacySeriesKind === 'preview'
}

function selectLegacySeriesWinner<T extends Commission>(series: T[]) {
  return series.reduce((winner, commission) => {
    const commissionIsPreview = isLegacyPreview(commission)
    const winnerIsPreview = isLegacyPreview(winner)
    if (commissionIsPreview !== winnerIsPreview) {
      return commissionIsPreview ? winner : commission
    }
    if (commission.seriesOrder != null && winner.seriesOrder != null) {
      return commission.seriesOrder.localeCompare(winner.seriesOrder) > 0
        ? commission
        : winner
    }
    return sortCommissionsByDate(commission, winner) < 0
      ? commission
      : winner
  })
}

/**
 * Flatten canonical character records (excluding Hidden works) while preserving `characterId`
 * and localized name fields for downstream RSS and update summaries.
 */
export function flattenCharacterRecords(
  records: readonly CharacterRecord[],
  predicate?: (character: CharacterRecord) => boolean,
): CommissionWithCharacterRecord[] {
  return records
    .filter(record => (predicate
      ? predicate(record)
      : true))
    .flatMap(record =>
      record.commissions
        .filter(commission => !commission.Hidden)
        .map(commission => ({
          ...commission,
          characterId: record.id,
          character: record.name,
          characterNameJa: record.nameJa,
          characterNameZhTw: record.nameZhTw,
        })),
    )
}

/**
 * Flatten commission data to include character names for downstream processing.
 */
export function flattenCommissions(data: Props, predicate?: (character: CharacterCommissions) => boolean): CommissionWithCharacter[] {
  return data
    .filter(entry => (predicate
      ? predicate(entry)
      : true))
    .flatMap(({ Character, Commissions }) =>
      Commissions.map(commission => ({ ...commission, character: Character })),
    )
}

/**
 * Deduplicate legacy series and sort by explicit date, then stable identity.
 */
export function collectUniqueCommissions<T extends Commission>(commissions: T[]): T[] {
  return [
    ...mergePartsAndPreviews(commissions).values(),
  ].toSorted(sortCommissionsByDate)
}

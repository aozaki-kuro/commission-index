import type { Props } from '@commission-index/domain'
import type { CharacterRecord } from './commissionRecords'
import { filterHiddenCommissions, sortCommissionsByDate } from '@lib/commissions'
import { buildCharacterRecordMap, buildCommissionDataMap } from '@lib/sitePayload'
import { cachedOutsideDev } from './cachedOutsideDev'
import { getCharacterRecords } from './commissionRecords'

export function buildPublicCharacterRecords(records: CharacterRecord[]): CharacterRecord[] {
  return records.map(record => ({
    ...record,
    searchAliases: [...record.searchAliases],
    commissions: record.commissions
      .filter(commission => !commission.Hidden)
      .toSorted(sortCommissionsByDate),
  }))
}

// Convert character records to legacy Props shape sorted newest-first.
export function buildCommissionData(records: CharacterRecord[]): Props {
  return filterHiddenCommissions(
    records.map(record => ({
      Character: record.name,
      Commissions: record.commissions.toSorted(sortCommissionsByDate),
    })),
  )
}

export const getPublicCharacterRecords: () => CharacterRecord[] = cachedOutsideDev(() =>
  buildPublicCharacterRecords(getCharacterRecords()),
)

export const getPublicCharacterRecordMap = cachedOutsideDev(() =>
  buildCharacterRecordMap(getPublicCharacterRecords()),
)

export const getCommissionData: () => Props = cachedOutsideDev(() => buildCommissionData(getCharacterRecords()))

export const getCommissionDataMap = cachedOutsideDev(() => buildCommissionDataMap(getCommissionData()))

import type { CharacterRecord } from '@commission-index/domain'
import { cachedOutsideDev } from './cachedOutsideDev'
import { getGeneratedFactSourceContent } from './generatedFactSource'

function cloneCharacterRecords(records: CharacterRecord[]): CharacterRecord[] {
  return records
    .map(record => ({
      ...record,
      searchAliases: [...record.searchAliases],
      commissions: record.commissions.map(commission => ({
        ...commission,
        Links: [...commission.Links],
      })),
    }))
    .toSorted((a, b) => a.sortOrder - b.sortOrder)
}

export const getCharacterRecords: () => CharacterRecord[] = cachedOutsideDev(() =>
  cloneCharacterRecords(getGeneratedFactSourceContent().characters),
)

export type { CharacterRecord, CharacterStatus } from '@commission-index/domain'

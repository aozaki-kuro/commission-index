import type { CharacterDisplay, CharacterStatusPayload } from '@lib/sitePayload'
import type { CharacterRecord } from './commissionRecords'

// Partition character records into active/archived groups keyed by canonical character id.
export function buildCharacterStatus(records: CharacterRecord[]): CharacterStatusPayload {
  const active: CharacterDisplay[] = []
  const archived: CharacterDisplay[] = []

  records.forEach((record) => {
    const entry: CharacterDisplay = {
      id: record.id,
      name: record.name,
      nameJa: record.nameJa,
      nameZhTw: record.nameZhTw,
      searchAliases: record.searchAliases,
    }
    if (record.status === 'active')
      active.push(entry)
    else archived.push(entry)
  })

  return { active, archived }
}

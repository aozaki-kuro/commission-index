import type { CharacterDisplay, CharacterStatusPayload } from '@lib/sitePayload'
import type { CharacterRecord } from './commissionRecords'

// 将角色记录划分为 active/archived 状态供前端消费
export function buildCharacterStatus(records: CharacterRecord[]): CharacterStatusPayload {
  const active: CharacterDisplay[] = []
  const archived: CharacterDisplay[] = []

  records.forEach((record) => {
    const entry = { DisplayName: record.name }
    if (record.status === 'active')
      active.push(entry)
    else archived.push(entry)
  })

  return { active, archived }
}

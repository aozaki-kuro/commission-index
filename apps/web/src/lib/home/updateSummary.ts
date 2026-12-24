import type { Props } from '@commission-index/domain'
import { getCommissionEntryAnchorId } from '@lib/characters/nav'
import {
  collectUniqueCommissions,
  flattenCommissions,
} from '@lib/commissions'
import { formatCommissionDate } from '@lib/date/format'

interface HomeUpdateEntry {
  key: string
  character: string
  href: string
  dateLabel: string
}

export interface HomeUpdateSummary {
  totalCommissions: number
  entries: HomeUpdateEntry[]
}

export const isMilestoneCommissionCount = (num: number): boolean => num > 0 && num % 50 === 0

export function buildHomeUpdateSummary(commissionData: Props, activeCharacters: string[]): HomeUpdateSummary {
  const activeCharacterSet = new Set(activeCharacters)

  const totalCommissions = collectUniqueCommissions(flattenCommissions(commissionData)).length

  const latestEntries = flattenCommissions(commissionData, ({ Character }) =>
    activeCharacterSet.has(Character))
  const uniqueEntries = collectUniqueCommissions(latestEntries)

  const entries = uniqueEntries.slice(0, 3).map(commission => ({
    key: commission.publicId,
    character: commission.character,
    href: `#${getCommissionEntryAnchorId(commission.character, commission.publicId)}`,
    dateLabel: formatCommissionDate(commission.commissionDate),
  }))

  return {
    totalCommissions,
    entries,
  }
}

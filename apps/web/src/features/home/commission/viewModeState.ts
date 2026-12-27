import type { CommissionViewMode } from '@lib/navigation/homeLocation'
import { parseHomeLocation } from '@lib/navigation/homeLocation'

export type { CommissionViewMode }

export function readCommissionViewMode(win: Window = window): CommissionViewMode {
  return parseHomeLocation(win.location.href).viewMode
}

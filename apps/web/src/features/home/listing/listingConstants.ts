export const COMMISSION_LIST_ROOT_ID = '--------Commissions--------'
export const COMMISSION_LIST_ROOT_SELECTOR = `#${COMMISSION_LIST_ROOT_ID}`
export const OPENING_PLATE_ROOT_ID = 'opening-plate'
export const OPENING_PLATE_ROOT_SELECTOR = `#${OPENING_PLATE_ROOT_ID}`
export const OPENING_PLATE_SLOT_CLASS = 'opening-plate-slot'
export const OPENING_PLATE_SLOT_ATTR = 'data-lead-slot'
export const OPENING_PLATE_LAST_SLOT_STORAGE_KEY = 'home:opening-plate-last-slot'
export const OPENING_PLATE_PRESERVE_SLOT_STORAGE_KEY = 'home:opening-plate-preserve-slot'
export const COMMISSION_LIST_HYDRATED_ATTR = 'data-commission-list-hydrated'
export const COMMISSION_LIST_COMMITTED_EVENT = 'home:commission-list-committed'
export const COMMISSION_LIST_RETRY_EVENT = 'home:commission-list-retry-request'
export const HOME_PENDING_INTEREST_MEMORY_KEY = '__homePendingInterestMemory'

export type ListHydrationStatus = 'idle' | 'loading' | 'ready' | 'failed'
